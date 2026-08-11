// Reschedule an already-approved post without publishing it (defect 2, 2026-08-10).
//
// Why a dedicated endpoint rather than the two alternatives:
//
//  - NOT the Save handler (`/api/content/[id]` POST). That is a formData submit
//    that writes eleven *content* fields and redirects. publish_at is scheduler
//    state, not content, and folding it in means an absent or empty form field
//    can silently blank a live schedule.
//  - NOT an `approved → approved` self-transition. canTransition() would need a
//    self-loop, and the Kanban board derives its legal drop targets from exactly
//    that function — so the board would start accepting a drop onto the column a
//    card already sits in, firing transition side effects for a non-change.
//
// This endpoint does one thing, so it can be strict about it.
import { NextRequest, NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/auth'
import { getDb } from '@/lib/db'
import { parseLocalSlot, slotClash } from '@/lib/scheduler'
import type { Content } from '@/types'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const unauth = await requireAdminApi()
  if (unauth) return unauth

  const id = parseInt((await params).id)
  if (isNaN(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  let body: { publish_at_local?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const raw = typeof body.publish_at_local === 'string' ? body.publish_at_local : ''
  const parsed = parseLocalSlot(raw)
  if ('error' in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }
  const iso = parsed.iso

  if (new Date(iso).getTime() <= Date.now()) {
    return NextResponse.json(
      { error: 'That time has already passed. Use "Publish now" to release immediately.' },
      { status: 400 }
    )
  }

  const db = getDb()
  const row = db.prepare('SELECT id, status FROM content WHERE id=?').get(id) as
    | { id: number; status: string }
    | undefined

  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Only a scheduled-but-unreleased post has a date worth moving. A published
  // post's date is history, and an unapproved one has no slot yet.
  if (row.status !== 'approved') {
    return NextResponse.json(
      { error: `Only approved posts can be rescheduled (this one is ${row.status})` },
      { status: 400 }
    )
  }

  // Preserve the one-post-per-slot invariant that nextPublishSlot() maintains —
  // it skips taken slots when auto-assigning, so a manual move must not be able
  // to double-book what the automatic path would have avoided.
  const clash = slotClash(iso, id)
  if (clash) {
    return NextResponse.json(
      { error: `That slot is already taken by "${clash.title}" (#${clash.id})`, code: 'slot_taken' },
      { status: 409 }
    )
  }

  db.prepare(`UPDATE content SET publish_at = ?, updated_at = datetime('now') WHERE id = ?`).run(
    iso,
    id
  )

  const updated = db.prepare('SELECT * FROM content WHERE id=?').get(id) as Content
  return NextResponse.json(updated, { status: 200 })
}
