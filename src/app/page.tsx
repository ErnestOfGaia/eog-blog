import Link from 'next/link'
import { getDb } from '@/lib/db'
import type { ContentSummary } from '@/types'
import { formatDate, parseTags, readingTimeMinutes, deriveExcerpt } from '@/lib/utils'
import { withBase } from '@/lib/paths'

export const dynamic = 'force-dynamic'

type IndexRow = Pick<
  ContentSummary,
  'slug' | 'title' | 'excerpt' | 'tags' | 'published_at' | 'cover_image' | 'cover_image_alt' | 'cover_video_url'
> & { body_preview: string }

export default function BlogIndex() {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT slug, title, excerpt, tags, published_at,
              cover_image, cover_image_alt, cover_video_url,
              substr(body, 1, 400) AS body_preview
       FROM content
       WHERE status = 'published'
       ORDER BY published_at DESC
       LIMIT 100`
    )
    .all() as IndexRow[]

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

      {rows.length === 0 ? (
        <p className="text-stone-500">No posts yet — check back soon.</p>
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
                        {tags.map((t) => (
                          <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-eog-cream text-eog-navy">
                            {t}
                          </span>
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
    </main>
  )
}
