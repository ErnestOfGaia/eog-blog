import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getDb } from '@/lib/db'
import type { Content } from '@/types'
import { siteConfig } from '@/lib/config'
import { BASE_PATH } from '@/lib/paths'
import { formatDate, parseTags, readingTimeMinutes, deriveExcerpt } from '@/lib/utils'
import MarkdownRenderer from '@/components/ui/MarkdownRenderer'
import CoverVideo from '@/components/ui/CoverVideo'
import { youtubeId } from '@/lib/youtube'

export const dynamic = 'force-dynamic'

// Shared by every button under the post so the nav matches "Discuss on LinkedIn".
const BUTTON_CLASS =
  'inline-flex items-center justify-center gap-2 rounded-md bg-eog-teal px-4 py-2 text-sm font-medium text-white hover:opacity-90 transition-opacity'

function getPost(slug: string): Content | undefined {
  const db = getDb()
  return db
    .prepare(`SELECT * FROM content WHERE slug = ? AND status = 'published'`)
    .get(slug) as Content | undefined
}

function postUrl(slug: string): string {
  return `${siteConfig.url}${BASE_PATH}/${slug}`
}

type NeighborPost = Pick<Content, 'slug' | 'title'>

// Neighbours in the index's own order (published_at DESC): "previous" is the
// older post, "next" is the newer one. id breaks ties so two posts published in
// the same second still order deterministically and neither is skipped.
// A published post with a NULL published_at compares to nothing and simply gets
// no neighbours — it keeps the Home button rather than 500ing.
function getNeighbors(post: Content): { previous?: NeighborPost; next?: NeighborPost } {
  const db = getDb()
  const params = { at: post.published_at, id: post.id }

  const previous = db
    .prepare(
      `SELECT slug, title FROM content
        WHERE status = 'published' AND published_at IS NOT NULL
          AND (published_at < @at OR (published_at = @at AND id < @id))
        ORDER BY published_at DESC, id DESC
        LIMIT 1`
    )
    .get(params) as NeighborPost | undefined

  const next = db
    .prepare(
      `SELECT slug, title FROM content
        WHERE status = 'published' AND published_at IS NOT NULL
          AND (published_at > @at OR (published_at = @at AND id > @id))
        ORDER BY published_at ASC, id ASC
        LIMIT 1`
    )
    .get(params) as NeighborPost | undefined

  return { previous, next }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const post = getPost(slug)
  if (!post) return { title: 'Not found' }

  const title = post.seo_title ?? post.title
  const description = post.seo_description ?? post.excerpt ?? deriveExcerpt(post.body)
  const canonical = post.canonical_url ?? postUrl(slug)

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      title,
      description,
      url: postUrl(slug),
      publishedTime: post.published_at ?? undefined,
      images: post.cover_image ? [{ url: post.cover_image, alt: post.cover_image_alt ?? title }] : undefined,
    },
    twitter: {
      card: post.cover_image ? 'summary_large_image' : 'summary',
      title,
      description,
    },
  }
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = getPost(slug)
  if (!post) notFound()

  const tags = parseTags(post.tags)
  const { previous, next } = getNeighbors(post)
  const description = post.seo_description ?? post.excerpt ?? deriveExcerpt(post.body)
  // Parsed once here; null for every post without a (valid) cover video, which
  // is what falls the render back to the plain <img>.
  const coverVideoId = youtubeId(post.cover_video_url)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description,
    datePublished: post.published_at ?? undefined,
    dateModified: post.updated_at,
    author: { '@type': 'Person', name: siteConfig.name },
    mainEntityOfPage: { '@type': 'WebPage', '@id': postUrl(slug) },
    ...(post.cover_image ? { image: [post.cover_image] } : {}),
    keywords: tags.join(', ') || undefined,
  }

  return (
    <main className="max-w-prose mx-auto px-4 sm:px-6 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <article>
        <header className="mb-8">
          <h1 className="text-4xl font-bold leading-tight text-eog-navy">{post.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-500">
            {post.published_at && <time dateTime={post.published_at}>{formatDate(post.published_at)}</time>}
            <span aria-hidden="true">·</span>
            <span>{readingTimeMinutes(post.body)} min read</span>
          </div>
        </header>

        {/* Cover: a click-to-play video when one is set (poster = the cover image,
            served locally), otherwise the plain image exactly as before. Posts
            without a video are completely unaffected. */}
        {coverVideoId ? (
          <CoverVideo
            videoId={coverVideoId}
            poster={post.cover_image}
            posterAlt={post.cover_image_alt}
            title={post.title}
          />
        ) : (
          post.cover_image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.cover_image}
              alt={post.cover_image_alt ?? post.title}
              className="w-full rounded-lg mb-8"
            />
          )
        )}

        <MarkdownRenderer content={post.body} />

        {tags.length > 0 && (
          <div className="mt-8 flex flex-wrap gap-2">
            {tags.map((t) => (
              <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-eog-cream text-eog-navy">
                {t}
              </span>
            ))}
          </div>
        )}
      </article>

      <div className="mt-10 pt-6 border-t border-eog-navy/10">
        <a
          href={post.discuss_linkedin_url ?? siteConfig.social.linkedin}
          target="_blank"
          rel="noopener noreferrer"
          className={BUTTON_CLASS}
        >
          Discuss on LinkedIn →
        </a>
      </div>

      {/* Previous / Home / Next. Explicit sm:col-start keeps Home centred even
          when the newest or oldest post has only one neighbour, and lets the
          missing button be omitted outright instead of left as an empty cell
          (which would show up as a stray gap in the mobile stack). */}
      <nav
        aria-label="More posts"
        className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-center"
      >
        {previous && (
          <div className="sm:col-start-1 sm:justify-self-start">
            <Link
              href={`/${previous.slug}`}
              aria-label={`Previous post: ${previous.title}`}
              className={`${BUTTON_CLASS} w-full sm:w-auto`}
            >
              ← Previous
            </Link>
          </div>
        )}

        <div className="sm:col-start-2 sm:justify-self-center">
          <Link href="/" className={`${BUTTON_CLASS} w-full sm:w-auto`}>
            Home
          </Link>
        </div>

        {next && (
          <div className="sm:col-start-3 sm:justify-self-end">
            <Link
              href={`/${next.slug}`}
              aria-label={`Next post: ${next.title}`}
              className={`${BUTTON_CLASS} w-full sm:w-auto`}
            >
              Next →
            </Link>
          </div>
        )}
      </nav>
    </main>
  )
}
