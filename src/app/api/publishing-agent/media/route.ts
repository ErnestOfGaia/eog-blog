// Publishing-agent image upload. The agent's second capability, alongside
// creating a pending_review draft: put a cover file on the volume and get back
// the /blog/media/<file> URL to send as `cover_image`.
//
// WHY THIS EXISTS
// Every other field on a post already travels with the draft POST — title, body,
// excerpt, tags, seo_title, seo_description, cover_image_alt, canonical_url. The
// cover IMAGE was the only piece that could not, because /api/media/upload requires
// an admin session. So the flow had a manual step in the middle of an otherwise
// automated path: the agent submits a post, then a human opens /admin, uploads a
// file, and pastes things in. Every field that depends on somebody remembering is
// a field that eventually ships empty — posts 4 and 5 both went live with a null
// cover_image_alt for exactly that reason.
//
// SCOPE — deliberately identical to the admin route except for the auth check.
// It calls the same saveUpload(), so it inherits the same guards:
//   - mime allowlist: PNG / JPEG / GIF / WebP. SVG stays excluded (script-carrying
//     XSS surface) — do not add it here "just for the agent".
//   - 6 MB cap
//   - server-generated random filename, so the caller never controls the path:
//     no traversal, no overwriting an existing file, no guessable names
//
// WHAT THIS KEY STILL CANNOT DO: publish, schedule, edit, read, or delete anything.
// Auth: Bearer PUBLISHING_AGENT_API_KEY — the same key as the draft and
// discuss-link routes, and the same verifyBearer() timing-safe comparison.

import { NextRequest, NextResponse } from 'next/server'
import { verifyBearer } from '@/lib/auth'
import { saveUpload } from '@/lib/uploads'
import { withBase } from '@/lib/paths'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  if (!verifyBearer(req, process.env.PUBLISHING_AGENT_API_KEY)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Expected multipart form-data' }, { status: 400 })
  }

  const file = form.get('file')
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  }

  const result = await saveUpload(file)
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }

  return NextResponse.json(
    { url: withBase(`/media/${result.filename}`), filename: result.filename },
    { status: 201 },
  )
}
