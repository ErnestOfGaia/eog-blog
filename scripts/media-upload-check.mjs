#!/usr/bin/env node
/**
 * media-upload-check.mjs — fail-capable check for the publishing-agent media route.
 *
 * This route widens what PUBLISHING_AGENT_API_KEY can do: it can now write files
 * to the volume, not just insert a draft row. That is worth a check that proves
 * the guards are real rather than assumed, and one that can FAIL — a check nobody
 * has watched fail is not a check.
 *
 * Usage:
 *   node scripts/media-upload-check.mjs                 # against http://localhost:3000
 *   node scripts/media-upload-check.mjs --base https://ernestofgaia.xyz
 *   node scripts/media-upload-check.mjs --control       # prove the assertions can fail
 *
 * Reads PUBLISHING_AGENT_API_KEY from the environment or ./.env.
 * Exit 0 = every assertion held. Exit 1 = something is wrong. Exit 2 = could not run.
 */

import fs from 'fs'
import path from 'path'

const argv = process.argv.slice(2)
const control = argv.includes('--control')
const baseIdx = argv.indexOf('--base')
const BASE = (baseIdx !== -1 ? argv[baseIdx + 1] : 'http://localhost:3000').replace(/\/$/, '')

// ─── env ─────────────────────────────────────────────────────────────────────
if (!process.env.PUBLISHING_AGENT_API_KEY) {
  const p = path.resolve(process.cwd(), '.env')
  if (fs.existsSync(p)) {
    for (const raw of fs.readFileSync(p, 'utf-8').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq === -1) continue
      const k = line.slice(0, eq).trim()
      let v = line.slice(eq + 1).trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
      if (!(k in process.env)) process.env[k] = v
    }
  }
}
const KEY = process.env.PUBLISHING_AGENT_API_KEY
if (!KEY) {
  console.error('FATAL: PUBLISHING_AGENT_API_KEY not set (env or ./.env).')
  process.exit(2)
}

const ENDPOINT = `${BASE}/blog/api/publishing-agent/media`

// A real 1x1 PNG. Small, valid, and its mime is what the allowlist checks.
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function form(bytes, filename, type) {
  const fd = new FormData()
  fd.append('file', new File([bytes], filename, { type }))
  return fd
}

async function call({ auth, body }) {
  const headers = {}
  if (auth) headers.Authorization = `Bearer ${auth}`
  const res = await fetch(ENDPOINT, { method: 'POST', headers, body })
  let json = null
  try { json = await res.json() } catch { /* non-JSON is itself informative */ }
  return { status: res.status, json }
}

// ─── assertions ──────────────────────────────────────────────────────────────
// Each returns [passed, detail]. --control inverts what we send so each one must
// fail; if an assertion still "passes" under control, it is not really testing.
const CHECKS = [
  {
    name: 'no-auth is rejected',
    why: 'an unauthenticated caller must never be able to write to the volume',
    run: async () => {
      const r = await call({ auth: control ? KEY : null, body: form(PNG_1PX, 'a.png', 'image/png') })
      return [r.status === 401, `expected 401, got ${r.status}`]
    },
  },
  {
    name: 'wrong key is rejected',
    why: 'verifyBearer must compare the whole key, not a prefix',
    run: async () => {
      const bad = control ? KEY : `${KEY}x`
      const r = await call({ auth: bad, body: form(PNG_1PX, 'a.png', 'image/png') })
      return [r.status === 401, `expected 401, got ${r.status}`]
    },
  },
  {
    name: 'SVG is rejected',
    why: 'SVG carries script — deliberately excluded from the allowlist. This is the guard most likely to be "helpfully" relaxed later.',
    run: async () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      const body = control
        ? form(PNG_1PX, 'ok.png', 'image/png')
        : form(svg, 'x.svg', 'image/svg+xml')
      const r = await call({ auth: KEY, body })
      return [r.status === 400, `expected 400, got ${r.status}`]
    },
  },
  {
    name: 'oversize is rejected',
    why: '6 MB cap',
    run: async () => {
      const big = Buffer.alloc(control ? 1024 : 7 * 1024 * 1024, 0)
      const r = await call({ auth: KEY, body: form(big, 'big.png', 'image/png') })
      return [r.status === 400, `expected 400, got ${r.status}`]
    },
  },
  {
    name: 'valid PNG is accepted and returns a usable URL',
    why: 'the whole point — the agent gets back something it can send as cover_image',
    run: async () => {
      const body = control
        ? form(Buffer.from('not an image'), 'x.txt', 'text/plain')
        : form(PNG_1PX, 'cover.png', 'image/png')
      const r = await call({ auth: KEY, body })
      const url = r.json?.url ?? ''
      const ok = r.status === 201 && /^\/blog\/media\/[0-9a-f]{16}\.png$/.test(url)
      return [ok, `status ${r.status}, url ${JSON.stringify(url)}`]
    },
  },
  {
    name: 'filename is server-generated, not caller-controlled',
    why: 'no traversal, no overwrite, no guessable paths — the caller never names the file',
    // ⚠️ EXEMPT FROM THE CONTROL RUN, and the reason is worth keeping.
    // The first version inverted this by sending a HARMLESS filename under
    // --control, which made the assertion vacuously true — it "passed" while
    // testing nothing, and the control run caught exactly that. There is no
    // input that makes this guard fail: saveUpload() ignores the caller's name
    // entirely, so the only thing that can break it is a CODE change. Faking an
    // inversion here would have produced a green control run and a check with a
    // hole in it. An honest exemption beats a dishonest pass.
    noControl: true,
    run: async () => {
      const r = await call({ auth: KEY, body: form(PNG_1PX, '../../evil.png', 'image/png') })
      const url = r.json?.url ?? ''
      const ok = r.status === 201 && !url.includes('..') && !url.includes('evil')
      return [ok, `url ${JSON.stringify(url)}`]
    },
  },
]

// ─── run ─────────────────────────────────────────────────────────────────────
console.log(`${control ? 'CONTROL RUN — every assertion must FAIL' : 'CHECK'}  ${ENDPOINT}\n`)

let failed = 0
for (const c of CHECKS) {
  if (control && c.noControl) {
    console.log(`  ⊘ ${c.name}   (exempt: no input can invert this — code-change-only guard)`)
    continue
  }
  let passed, detail
  try {
    ;[passed, detail] = await c.run()
  } catch (e) {
    passed = false
    detail = `threw: ${e.message ?? e}`
  }
  const good = control ? !passed : passed
  if (!good) failed++
  console.log(`  ${good ? '✔' : '✗'} ${c.name}${good ? '' : `   ← ${detail}`}`)
  if (!good && !control) console.log(`       ${c.why}`)
}

console.log()
if (control) {
  console.log(
    failed === 0
      ? '✅ CONTROL PASS — every assertion failed when it should have. The checks are real.'
      : `❌ CONTROL FAIL — ${failed} assertion(s) still passed on inverted input; those are not testing anything.`,
  )
} else {
  console.log(failed === 0 ? '✅ PASS — all guards hold.' : `❌ FAIL — ${failed} guard(s) broken.`)
}
process.exitCode = failed === 0 ? 0 : 1
