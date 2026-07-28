/**
 * Verification harness for db.ts migrate(). Run it before shipping any schema
 * change; extend the assertions when you add a migration.
 *
 *   npx tsx scripts/migration-check.ts             # must exit 0
 *   npx tsx scripts/migration-check.ts --control   # must exit 1
 *
 * The --control run skips the migration so the assertions have to reject it.
 * A check that cannot fail proves nothing (standing rule, earned 2026-07-20).
 *
 * Driver note: this runs migrate() against Node's built-in `node:sqlite` rather
 * than better-sqlite3, because better-sqlite3's native binding is compiled for
 * the Docker image's Node, not this machine's (no MSVC here to rebuild it).
 * Both embed the same SQLite engine and migrate() only uses prepare/all/get/exec,
 * which both drivers expose identically — so the SQL, the guards, the backfill
 * and the idempotency are all genuinely exercised. What this does NOT prove is
 * the better-sqlite3 binding itself, which the container proves at boot.
 */
import { DatabaseSync } from 'node:sqlite'
import { migrate } from '../src/lib/db'

const OLD_UPDATED_AT = '2020-01-01 00:00:00'
const PROMO_URL = 'https://www.linkedin.com/feed/update/urn:li:activity:123/'

// --- seed a database with the ORIGINAL, pre-07-G schema ---------------------
const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE content (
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
  CREATE TRIGGER trg_content_updated_at
  AFTER UPDATE ON content FOR EACH ROW
  WHEN NEW.updated_at = OLD.updated_at
  BEGIN
    UPDATE content SET updated_at = datetime('now') WHERE id = NEW.id;
  END;
`)

const ins = db.prepare(
  `INSERT INTO content (slug,title,body,status,discuss_linkedin_url,cover_image,created_at,updated_at)
   VALUES (?,?,?,?,?,?,?,?)`
)
ins.run('with-promo', 'Has a LinkedIn promo', 'body one', 'published', PROMO_URL,
  '/blog/media/a.webp', OLD_UPDATED_AT, OLD_UPDATED_AT)
ins.run('no-promo', 'No promo yet', 'body two', 'published', null, null,
  OLD_UPDATED_AT, OLD_UPDATED_AT)

const before = db.prepare('SELECT COUNT(*) AS n FROM content').get() as { n: number }
console.log(`seeded pre-migration DB: ${before.n} rows, columns =`,
  (db.prepare('PRAGMA table_info(content)').all() as { name: string }[]).length)

// --- run the REAL migrate(), twice ------------------------------------------
/* eslint-disable @typescript-eslint/no-explicit-any */
// --control proves this harness can fail: skip the migration entirely and the
// assertions below must reject it. A check that cannot fail proves nothing.
if (process.argv.includes('--control')) {
  console.log('\n=== CONTROL: migration deliberately NOT run ===')
} else {
  console.log('\n=== RUN 1 (should migrate) ===')
  migrate(db as any)
  console.log('=== RUN 2 (must be a no-op) ===')
  migrate(db as any)
  console.log('both runs completed without error')
}

// --- assert ------------------------------------------------------------------
const cols = (db.prepare('PRAGMA table_info(content)').all() as { name: string }[]).map((c) => c.name)
const rows = db
  .prepare('SELECT slug, discuss_linkedin_url, discuss_links, cover_video_url, updated_at FROM content ORDER BY id')
  .all() as Record<string, unknown>[]

console.log('\ncolumns:', cols.includes('cover_video_url') ? 'cover_video_url ✓' : 'cover_video_url ✗',
  '|', cols.includes('discuss_links') ? 'discuss_links ✓' : 'discuss_links ✗')
console.log('rows:', JSON.stringify(rows, null, 2))

const failures: string[] = []
if (!cols.includes('cover_video_url')) failures.push('cover_video_url column missing')
if (!cols.includes('discuss_links')) failures.push('discuss_links column missing')
if (!cols.includes('discuss_linkedin_url')) failures.push('legacy discuss_linkedin_url was dropped — rollback would break')
if (rows.length !== 2) failures.push(`expected 2 rows, found ${rows.length} — DATA LOSS`)

const withPromo = rows.find((r) => r.slug === 'with-promo')
const noPromo = rows.find((r) => r.slug === 'no-promo')

if (withPromo?.discuss_links !== JSON.stringify({ linkedin: PROMO_URL })) {
  failures.push(`discuss_links not carried over, got: ${String(withPromo?.discuss_links)}`)
}
if (withPromo?.discuss_linkedin_url !== PROMO_URL) {
  failures.push('legacy discuss_linkedin_url value was altered — the proven backfill path depends on it')
}
if (noPromo?.discuss_links !== '{}') {
  failures.push(`row without a promo should stay '{}', got ${String(noPromo?.discuss_links)}`)
}
for (const r of rows) {
  if (r.updated_at !== OLD_UPDATED_AT) {
    failures.push(`updated_at stamped on ${String(r.slug)}: ${String(r.updated_at)} — trigger fired during migration`)
  }
  if (r.cover_video_url !== null) failures.push(`cover_video_url should default NULL on ${String(r.slug)}`)
}

// the trigger must still exist afterwards, or normal edits stop tracking time
const trig = db.prepare(`SELECT name FROM sqlite_master WHERE type='trigger' AND name='trg_content_updated_at'`).all()
if (trig.length !== 1) failures.push('trg_content_updated_at was not restored after the backfill')

if (failures.length) {
  console.error('\nFAILED:\n - ' + failures.join('\n - '))
  process.exit(1)
}
console.log('\nPASS: columns added, discuss_links carried over, legacy column intact,')
console.log('      updated_at preserved, trigger restored, no data loss, re-run is a no-op')
