// YouTube URL → video id, with strict validation.
//
// Why strict: the extracted id is interpolated into an <iframe src>, and the
// publishing agent writes to this DB over an API. Parsing to a hard
// [A-Za-z0-9_-]{11} id (never passing a caller-supplied string through) means a
// malformed or hostile value yields null and renders nothing, rather than
// becoming part of a URL.

/** A YouTube video id: exactly 11 chars of the URL-safe base64 alphabet. */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
])

/**
 * Extract the video id from any common YouTube URL form, or null if the input
 * is not a YouTube link we recognise.
 *
 * Handles: /watch?v=ID · youtu.be/ID · /embed/ID · /shorts/ID · /live/ID · /v/ID
 * A bare 11-char id is also accepted so an admin can paste just the id.
 */
export function youtubeId(input: string | null | undefined): string | null {
  if (!input) return null
  const raw = input.trim()
  if (!raw) return null

  // A bare id, pasted directly.
  if (VIDEO_ID.test(raw)) return raw

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null

  // youtu.be/<id>
  if (url.hostname.toLowerCase().endsWith('youtu.be')) {
    return validate(url.pathname.split('/')[1])
  }

  // /watch?v=<id>
  const v = url.searchParams.get('v')
  if (v) return validate(v)

  // /embed/<id>, /shorts/<id>, /live/<id>, /v/<id>
  const [, first, second] = url.pathname.split('/')
  if (first === 'embed' || first === 'shorts' || first === 'live' || first === 'v') {
    return validate(second)
  }

  return null
}

function validate(candidate: string | undefined): string | null {
  if (!candidate) return null
  return VIDEO_ID.test(candidate) ? candidate : null
}

/**
 * Privacy-preserving embed URL. youtube-nocookie.com does not set tracking
 * cookies, which keeps the blog's cookieless / no-cookie-banner position intact
 * ([[AGENTS.md]] standing rule). Paired with the click-to-load facade in
 * CoverVideo, nothing is requested from Google until the visitor asks for it.
 */
export function youtubeEmbedUrl(id: string, autoplay = true): string {
  const params = new URLSearchParams({
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
  })
  if (autoplay) params.set('autoplay', '1')
  return `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`
}

/** Canonical watch URL, for a plain text link fallback. */
export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`
}
