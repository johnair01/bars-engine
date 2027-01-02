/**
 * Upload slips: how a chat gets a model, a picture or a long file to the board when its tool call cannot carry the bytes
 * (ticket cmydd94cp06pb34gptzuircok; Wendell, 2027-01-01: "We need a remediation path").
 *
 * 1. The signed-in chat calls `open_upload` with each file's sha256 and size, and gets one slip per file.
 * 2. Its shell PUTs the bytes to /api/live/upload with that slip. No key is in the chat, the shell or the environment.
 * 3. The chat publishes with put_live_files or put_kit_files, giving `{path, sha}` in place of text or base64.
 *
 * Step 1 also happens inside step 3. A chat keeps the tool list it read when it connected, so a chat opened before
 * `open_upload` shipped never sees it, but extra fields on a tool it holds do arrive. A put that gives `{path, sha, size}`
 * for bytes nobody has sent is answered with the slip for them (record weed-chats-act-on-an-old-picture-20270102-001).
 *
 * A slip can do one thing: park the exact bytes it names, for fifteen minutes. Parked bytes sit under `staged/`, which
 * nothing serves and nothing lists. Publishing still goes through the put tools, so the ticket lock, the inheritance
 * gate and the voice gate read an uploaded file as they read a typed one.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { backend } from '@/lib/board/content-store'
import { MAX_FILE_BYTES, sha256 } from './store'

export const SLIP_HEADER = 'x-upload-slip'
export const SLIP_MINUTES = 15
export type Slip = { sha: string; size: number; exp: number }

const SHA = /^[0-9a-f]{64}$/
const stagedKey = (sha: string) => `staged/${sha}`

function key(): Buffer {
  const base = process.env.COUNCIL_MENU_TOKEN
  if (!base) throw new Error('uploads are off: the council key is not set on the server')
  return createHmac('sha256', base).update('bars-engine live-upload v1').digest()
}
const mac = (payload: string) => createHmac('sha256', key()).update(payload).digest('base64url')

/** Why a file cannot have a slip, or null. */
export function slipRefusal(sha: unknown, size: unknown): string | null {
  if (typeof sha !== 'string' || !SHA.test(sha)) return 'sha is the file\'s sha256, 64 lower-case hex digits'
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1) return 'size is the file\'s length in bytes'
  if (size > MAX_FILE_BYTES) return `${size} bytes is over the ${MAX_FILE_BYTES}-byte limit`
  return null
}

export function signSlip(sha: string, size: number, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ sha, size, exp: now + SLIP_MINUTES * 60_000 } satisfies Slip)).toString('base64url')
  return `${payload}.${mac(payload)}`
}

/** The slip's terms, or null when it was not signed here, was altered, or has run out. */
export function readSlip(slip: string | null, now = Date.now()): Slip | null {
  const [payload, sig, more] = (slip ?? '').split('.')
  if (!payload || !sig || more !== undefined) return null
  const want = Buffer.from(mac(payload)), got = Buffer.from(sig)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Slip
    return slipRefusal(s.sha, s.size) === null && typeof s.exp === 'number' && s.exp > now ? s : null
  } catch { return null }
}

/** Parks the bytes if they are exactly what the slip names. Answers why not, or null. */
export async function stage(slip: Slip, bytes: Uint8Array): Promise<string | null> {
  if (bytes.length !== slip.size) return `the slip is for ${slip.size} bytes and ${bytes.length} came`
  if (sha256(bytes) !== slip.sha) return 'these bytes do not have the sha256 the slip names'
  const b = backend()
  if (!b) return 'no content store is configured'
  await b.write(stagedKey(slip.sha), bytes, 'application/octet-stream')
  return null
}

/** Parked bytes by sha, checked again on the way out, or null. */
export async function readStaged(sha: string): Promise<Uint8Array | null> {
  if (!SHA.test(sha)) return null
  const got = await backend()?.read(stagedKey(sha)).catch(() => null)
  if (!got) return null
  const bytes = new Uint8Array(await new Response(got.body).arrayBuffer())
  return sha256(bytes) === sha ? bytes : null
}

/** What a chat does with its slips. One wording, for open_upload and for a put that came before its bytes. */
export function slipsFor(files: { sha: unknown; size: unknown }[]) {
  const url = `${process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || 'https://bars-engine.vercel.app'}/api/live/upload`
  const slips = files.map(({ sha, size }) => {
    const why = slipRefusal(sha, size)
    if (why) throw new Error(why)
    return { sha: sha as string, slip: signSlip(sha as string, size as number) }
  })
  return { url, header: SLIP_HEADER, minutes: SLIP_MINUTES, slips, send: `curl -fsS -T FILE -H "${SLIP_HEADER}: SLIP" ${url}` }
}

export type NeedsUpload = ReturnType<typeof slipsFor> & { needsUpload: string[]; then: string }

/**
 * Turns each `{path, sha}` into the text or base64 the put tools already take, before any gate reads the files. Text
 * files become text, so the voice gate reads them. When bytes were never sent, nothing is published: files that gave
 * their size get their slips in `upload`, and one that did not is named with what to add.
 */
export async function fillStaged(files: unknown[], isText: (path: string) => boolean): Promise<{ ok: true; files: unknown[] } | { ok: false; error: string; upload?: NeedsUpload }> {
  const out: unknown[] = [], unsent: { path: string; sha: unknown; size: unknown }[] = []
  for (const raw of files) {
    const f = (raw ?? {}) as Record<string, unknown>
    if (f.sha === undefined) { out.push(raw); continue }
    const path = typeof f.path === 'string' ? f.path.trim() : ''
    if (f.text !== undefined || f.base64 !== undefined) return { ok: false, error: `${path}: send sha, text or base64, one of them` }
    const bytes = typeof f.sha === 'string' ? await readStaged(f.sha) : null
    if (!bytes) { unsent.push({ path, sha: f.sha, size: f.size }); continue }
    if (!isText(path)) { out.push({ path, base64: Buffer.from(bytes).toString('base64') }); continue }
    try { out.push({ path, text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }) }
    catch { return { ok: false, error: `${path}: a text file must be UTF-8` } }
  }
  if (!unsent.length) return { ok: true, files: out }
  const bare = unsent.find((f) => f.size === undefined)
  if (bare) return { ok: false, error: `${bare.path}: nothing was uploaded with that sha. Send this call again with size, the file's length in bytes, `
    + 'beside path and sha, and the answer holds an upload slip for it. No other tool is needed' }
  const wrong = unsent.map((f) => ({ f, why: slipRefusal(f.sha, f.size) })).find((x) => x.why)
  if (wrong) return { ok: false, error: `${wrong.f.path}: ${wrong.why}` }
  const needsUpload = unsent.map((f) => f.path)
  return { ok: false, error: `Nothing was published yet: ${needsUpload.length} of ${files.length} files have not been sent.`,
    upload: { needsUpload, ...slipsFor([...new Map(unsent.map((f) => [f.sha, f])).values()]), then: 'Send each file with its slip, then make this same call again.' } }
}
