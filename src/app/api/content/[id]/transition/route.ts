import { NextRequest, NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/auth'
import { applyTransition, TransitionError } from '@/lib/content-status'
import { nextPublishSlot, parseLocalSlot, slotClash } from '@/lib/scheduler'
import type { ContentStatus } from '@/types'

const VALID_STATUSES: ContentStatus[] = [
  'draft',
  'pending_review',
  'changes_requested',
  'approved',
  'published',
]

function isContentStatus(v: unknown): v is ContentStatus {
  return typeof v === 'string' && (VALID_STATUSES as string[]).includes(v)
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const unauth = await requireAdminApi()
  if (unauth) return unauth

  const id = parseInt((await params).id)
  if (isNaN(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  let body: {
    status?: unknown
    review_notes?: unknown
    publish_at?: unknown
    publish_at_local?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (!isContentStatus(body.status)) {
    return NextResponse.json({ error: 'Invalid or missing status' }, { status: 400 })
  }

  const reviewNotes = typeof body.review_notes === 'string' ? body.review_notes : undefined

  // On approve: use an explicit date if supplied, else auto-assign the next open
  // cadence slot (daily 9am Pacific). This is what makes "posts release on a
  // schedule" work — the cron endpoint later promotes approved→published when due.
  //
  // Two input shapes, deliberately:
  //  - publish_at_local ("2026-08-12T09:00") from the admin UI's datetime-local
  //    input, read in the SITE timezone via the shared parser.
  //  - publish_at (full ISO) for API callers that already know the exact instant.
  // Before 2026-08-10 the UI sent neither, so every approval auto-assigned and
  // the date could not be chosen at all — that was the defect.
  let publishAt: string | undefined
  if (body.status === 'approved') {
    if (typeof body.publish_at_local === 'string' && body.publish_at_local.trim()) {
      const parsed = parseLocalSlot(body.publish_at_local)
      if ('error' in parsed) {
        return NextResponse.json({ error: parsed.error }, { status: 400 })
      }
      const clash = slotClash(parsed.iso, id)
      if (clash) {
        return NextResponse.json(
          { error: `That slot is already taken by "${clash.title}" (#${clash.id})`, code: 'slot_taken' },
          { status: 409 }
        )
      }
      publishAt = parsed.iso
    } else if (typeof body.publish_at === 'string' && body.publish_at.trim()) {
      const d = new Date(body.publish_at)
      if (isNaN(d.getTime())) {
        return NextResponse.json({ error: 'publish_at is not a valid date' }, { status: 400 })
      }
      publishAt = d.toISOString()
    } else {
      publishAt = nextPublishSlot()
    }
  }

  try {
    const row = applyTransition(id, body.status, { reviewNotes, publishAt })
    return NextResponse.json(row, { status: 200 })
  } catch (err) {
    if (err instanceof TransitionError) {
      const status = err.code === 'not_found' ? 404 : 400
      return NextResponse.json({ error: err.message, code: err.code }, { status })
    }
    throw err
  }
}
