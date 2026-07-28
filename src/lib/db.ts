import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'

const DB_PATH = process.env.DATABASE_URL ?? path.join(process.cwd(), 'data', 'blog.db')

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (db) return db

  const dir = path.dirname(DB_PATH)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }

  db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  initSchema(db)
  migrate(db)
  return db
}

// Keeps updated_at honest on any write path; the WHEN guard prevents recursion.
// Extracted so migrate() can drop and restore it around a backfill (see below).
const UPDATED_AT_TRIGGER = `
  CREATE TRIGGER IF NOT EXISTS trg_content_updated_at
  AFTER UPDATE ON content FOR EACH ROW
  WHEN NEW.updated_at = OLD.updated_at
  BEGIN
    UPDATE content SET updated_at = datetime('now') WHERE id = NEW.id;
  END;
`

// Schema for a fresh DB (design plan 04 §3.3). All timestamps are ISO8601 UTC
// (datetime('now')); convert to the display timezone only at the edges (guard
// against the main site's TZ bug).
//
// ⚠️ This runs CREATE TABLE IF NOT EXISTS, so on an existing database it is a
// NO-OP. Adding a column here does nothing to a live DB — new columns MUST go
// through migrate() below or the deploy ships code querying a column that isn't
// there.
function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS content (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      slug                 TEXT NOT NULL UNIQUE,
      title                TEXT NOT NULL,
      body                 TEXT NOT NULL,
      excerpt              TEXT,
      tags                 TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
      cover_image          TEXT,
      cover_image_alt      TEXT,
      status               TEXT NOT NULL DEFAULT 'draft'
                             CHECK (status IN
                               ('draft','pending_review','changes_requested','approved','published')),
      author               TEXT NOT NULL DEFAULT 'ernest',
      review_notes         TEXT,
      seo_title            TEXT,
      seo_description      TEXT,
      canonical_url        TEXT,
      discuss_linkedin_url TEXT,
      publish_at           TEXT,
      published_at         TEXT,
      created_at           TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at           TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_content_status            ON content(status);
    CREATE INDEX IF NOT EXISTS idx_content_published_at      ON content(published_at);
    CREATE INDEX IF NOT EXISTS idx_content_status_publish_at ON content(status, publish_at);

    ${UPDATED_AT_TRIGGER}
  `)
}

/**
 * Additive, idempotent schema migrations. Runs on every boot, after initSchema.
 *
 * Rules for anything added here:
 *  - Guard on the CURRENT shape (PRAGMA table_info), never on a version number.
 *  - Additive only: ADD COLUMN, never DROP or rename. Old columns stay (harmless
 *    in SQLite) so a rollback to the previous image still boots and still reads.
 *  - Backfills guard on the DATA, not on the schema, so a crash between the
 *    ALTER and the UPDATE self-heals on the next boot instead of silently
 *    leaving rows unmigrated.
 *
 * Exported so it can be run against a throwaway database in a check harness —
 * a migration nobody can test is a migration you find out about on deploy.
 */
export function migrate(db: Database.Database): void {
  const cols = new Set(
    (db.prepare(`PRAGMA table_info(content)`).all() as { name: string }[]).map((c) => c.name)
  )

  // --- 2026-07: cover_video_url (07-G option B) -----------------------------
  // Deliberately a SEPARATE column from cover_image rather than type-sniffing
  // one field: cover_image still feeds og:image, twitter:card and JSON-LD, and
  // a YouTube watch URL is not an image. Keeping them apart means the social
  // cards keep working untouched, and the cover image doubles as the video's
  // poster frame (served locally — no request to Google until the visitor
  // clicks play).
  if (!cols.has('cover_video_url')) {
    db.exec(`ALTER TABLE content ADD COLUMN cover_video_url TEXT`)
  }

  // --- 2026-07: discuss_links (07-G(b)) ------------------------------------
  // Generalises the hardcoded, channel-named discuss_linkedin_url into a JSON
  // object ({"linkedin": "https://..."}) so a second channel is a key, not a
  // migration touching nine files. The legacy column is intentionally LEFT IN
  // PLACE and still authoritative for rendering today: the blog-to-linkedin
  // skill is rung-2 proven against it, and a rename would silently break the
  // backfill step. This column is populated and waiting, unread until a second
  // channel actually exists.
  if (!cols.has('discuss_links')) {
    db.exec(`ALTER TABLE content ADD COLUMN discuss_links TEXT NOT NULL DEFAULT '{}'`)
  }

  // Backfill guards on the data, so it is safe to re-run and self-heals a crash
  // between the ALTER above and this UPDATE. The trigger is dropped around it so
  // a schema migration does not stamp every existing post as modified today
  // (updated_at feeds JSON-LD dateModified).
  const needsBackfill = db
    .prepare(
      `SELECT COUNT(*) AS n FROM content
        WHERE discuss_linkedin_url IS NOT NULL
          AND (discuss_links IS NULL OR discuss_links = '{}')`
    )
    .get() as { n: number }

  if (needsBackfill.n > 0) {
    db.exec(`DROP TRIGGER IF EXISTS trg_content_updated_at`)
    db.exec(`
      UPDATE content
         SET discuss_links = json_object('linkedin', discuss_linkedin_url)
       WHERE discuss_linkedin_url IS NOT NULL
         AND (discuss_links IS NULL OR discuss_links = '{}');
    `)
    db.exec(UPDATED_AT_TRIGGER)
  }
}
