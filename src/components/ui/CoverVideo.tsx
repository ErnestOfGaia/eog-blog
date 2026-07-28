'use client'

// Click-to-load video cover (07-G, option B).
//
// The blog is deliberately cookieless with no cookie banner. A standard
// youtube.com/embed iframe sets third-party cookies on PAGE LOAD, which would
// quietly undercut that position. So this renders a facade: the post's own
// cover image, served from /blog/media/, with a play button over it. Nothing is
// requested from Google until the visitor actually clicks — and then it goes to
// youtube-nocookie.com.
//
// Side benefit: the page stays fast, because an unplayed video costs one local
// image instead of ~1MB of player.

import { useState } from 'react'
import { youtubeEmbedUrl, youtubeWatchUrl } from '@/lib/youtube'

interface Props {
  videoId: string
  /** The post's cover image, reused as the poster frame. */
  poster?: string | null
  posterAlt?: string | null
  title: string
}

export default function CoverVideo({ videoId, poster, posterAlt, title }: Props) {
  const [playing, setPlaying] = useState(false)

  if (playing) {
    return (
      <div className="relative w-full aspect-video mb-8 overflow-hidden rounded-lg bg-black">
        <iframe
          src={youtubeEmbedUrl(videoId)}
          title={title}
          className="absolute inset-0 h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    )
  }

  return (
    <div className="mb-8">
      <button
        type="button"
        onClick={() => setPlaying(true)}
        aria-label={`Play video: ${title}`}
        className="group relative block w-full aspect-video overflow-hidden rounded-lg bg-eog-navy focus:outline-none focus:ring-2 focus:ring-eog-teal focus:ring-offset-2"
      >
        {poster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={poster}
            alt={posterAlt ?? title}
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          // No local poster: a plain panel. Deliberately NOT img.youtube.com —
          // that would be the exact Google request this component avoids.
          <span className="absolute inset-0 flex items-center justify-center bg-eog-navy text-sm text-eog-cream/70">
            Watch the video
          </span>
        )}

        <span className="absolute inset-0 bg-black/25 transition-colors group-hover:bg-black/35" />

        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/95 shadow-lg transition-transform duration-200 group-hover:scale-110">
            {/* Play triangle, nudged right so it reads as centred */}
            <svg viewBox="0 0 24 24" aria-hidden="true" className="ml-1 h-7 w-7 fill-eog-navy">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        </span>
      </button>

      <p className="mt-2 text-xs text-stone-500">
        Loads from YouTube only when you press play.{' '}
        <a
          href={youtubeWatchUrl(videoId)}
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-eog-teal"
        >
          Watch on YouTube
        </a>
      </p>
    </div>
  )
}
