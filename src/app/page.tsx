import Link from 'next/link'
import type { Metadata } from 'next'
import { getDb } from '@/lib/db'
import type { ContentSummary } from '@/types'
import { formatDate, parseTags, readingTimeMinutes, deriveExcerpt } from '@/lib/utils'
import { withBase } from '@/lib/paths'
import { TagCloud, type TagCount } from '@/components/blog/TagCloud'

export const dynamic = 'force-dynamic'

type IndexRow = Pick<
  ContentSummary,
  'slug' | 'title' | 'excerpt' | 'tags' | 'published_at' | 'cover_image' | 'cover_image_alt' | 'cover_video_url'
> & { body_preview: string }

type SearchParams = Promise<{ tag?: string | string[] }>

function readTag(sp: { tag?: string | string[] }): string | null {
  const raw = Array.isArray(sp.tag) ? sp.tag[0] : sp.tag
  const t = (raw ?? '').trim()
  return t ? t : null
}

// A filtered view is the same posts under a different URL. Left indexable it
// would compete with the index itself for the same content, so filtered views
// are noindex while the unfiltered index stays exactly as it was.
export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams
}): Promise<Metadata> {
  const tag = readTag(await searchParams)
  if (!tag) return {}
  return {
    title: `Posts tagged “${tag}”`,
    robots: { index: false, follow: true },
  }
}

export default async function BlogIndex({ searchParams }: { searchParams: SearchParams }) {
  const db = getDb()
  const activeTag = readTag(await searchParams)

  // json_each over the tags column — the schema already guarantees json_valid,
  // so this is a safe join rather than a LIKE over the raw JSON text (which would
  // match "ai-tools" inside "ai-tools-advanced").
  const rows = (
    activeTag
      ? db
          .prepare(
            `SELECT slug, title, excerpt, tags, published_at,
                    cover_image, cover_image_alt, cover_video_url,
                    substr(body, 1, 400) AS body_preview
             FROM content
             WHERE status = 'published'
               AND EXISTS (SELECT 1 FROM json_each(content.tags) WHERE value = ?)
             ORDER BY published_at DESC
             LIMIT 100`
          )
          .all(activeTag)
      : db
          .prepare(
            `SELECT slug, title, excerpt, tags, published_at,
                    cover_image, cover_image_alt, cover_video_url,
                    substr(body, 1, 400) AS body_preview
             FROM content
             WHERE status = 'published'
             ORDER BY published_at DESC
             LIMIT 100`
          )
          .all()
  ) as IndexRow[]

  // Counts come from ALL published posts, never the filtered set — a cloud that
  // reshaped itself on every click would make the navigation move under the
  // cursor and hide the way back to everything else.
  const tagCounts = db
    .prepare(
      `SELECT value AS tag, COUNT(*) AS n
         FROM content, json_each(content.tags)
        WHERE status = 'published'
        GROUP BY value
        ORDER BY n DESC, value ASC`
    )
    .all() as TagCount[]

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <header className="mb-10">
        {/* Image-as-heading: the alt text IS the real <h1> for SEO + screen readers,
            so search reads "The Blog — Ernest Goes to AI" even though it renders as art.
            width/height set to avoid layout shift (CLS). */}
        <h1 className="m-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={withBase('/hero-the-blog.webp')}
            alt="The Blog — Ernest Goes to AI"
            width={1600}
            height={533}
            className="w-full h-auto rounded-lg"
          />
        </h1>
        <p className="mt-4 text-stone-600">
          Notes on building, learning, and helping people put AI to work.
        </p>
      </header>

      {activeTag && (
        <div className="mb-8 flex flex-wrap items-center gap-3 border-l-2 border-eog-teal pl-4">
          <p className="text-stone-700">
            Showing posts tagged <span className="font-semibold text-eog-navy">{activeTag}</span>
            <span className="text-stone-500"> ({rows.length})</span>
          </p>
          <Link href="/" className="text-sm font-medium text-eog-teal hover:underline">
            Show all
          </Link>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-stone-500">
          {activeTag ? (
            <>
              No posts tagged “{activeTag}”.{' '}
              <Link href="/" className="font-medium text-eog-teal hover:underline">
                Show all posts
              </Link>
            </>
          ) : (
            'No posts yet — check back soon.'
          )}
        </p>
      ) : (
        <ul className="space-y-10">
          {rows.map((post) => {
            const tags = parseTags(post.tags)
            const excerpt = post.excerpt ?? deriveExcerpt(post.body_preview)
            return (
              <li key={post.slug}>
                {/* Thumb left / text right at sm+, stacked on mobile. A post with no
                    cover_image simply renders the text column full width — the index
                    stays correct for every post published before covers existed. */}
                <article className="flex flex-col gap-4 sm:flex-row">
                  {post.cover_image && (
                    <Link
                      href={`/${post.slug}`}
                      className="relative block shrink-0 overflow-hidden rounded-lg sm:w-48"
                      tabIndex={-1}
                      aria-hidden="true"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={post.cover_image}
                        alt=""
                        loading="lazy"
                        className="aspect-video w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                      />
                      {post.cover_video_url && (
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow">
                            <svg viewBox="0 0 24 24" aria-hidden="true" className="ml-0.5 h-4 w-4 fill-eog-navy">
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          </span>
                        </span>
                      )}
                    </Link>
                  )}

                  <div className="min-w-0 flex-1">
                    <h2 className="text-xl font-semibold text-eog-navy">
                      <Link href={`/${post.slug}`} className="hover:text-eog-teal transition-colors">
                        {post.title}
                      </Link>
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-500">
                      {post.published_at && <time dateTime={post.published_at}>{formatDate(post.published_at)}</time>}
                      <span aria-hidden="true">·</span>
                      <span>{readingTimeMinutes(post.body_preview)} min read</span>
                      {post.cover_video_url && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-eog-teal">Video</span>
                        </>
                      )}
                    </div>
                    {excerpt && <p className="mt-2 text-stone-700">{excerpt}</p>}
                    {tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {/* The pills were already here and already looked clickable.
                            Making them filter links is the cheapest half of "the
                            cloud is the navigation, the filter is what it drives". */}
                        {tags.map((t) => (
                          <Link
                            key={t}
                            href={t === activeTag ? '/' : `/?tag=${encodeURIComponent(t)}`}
                            className={`text-xs px-2 py-0.5 rounded-full transition-colors ${
                              t === activeTag
                                ? 'bg-eog-teal text-white'
                                : 'bg-eog-cream text-eog-navy hover:bg-eog-gold hover:text-white'
                            }`}
                          >
                            {t}
                          </Link>
                        ))}
                      </div>
                    )}
                    <Link href={`/${post.slug}`} className="mt-2 inline-block text-sm font-medium text-eog-teal hover:underline">
                      Read →
                    </Link>
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      )}

      <TagCloud tags={tagCounts} activeTag={activeTag} />
    </main>
  )
}
