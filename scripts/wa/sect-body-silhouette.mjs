/**
 * Separate the Heaven-sect female/male body silhouettes.
 *
 * The sect body sheets ship a shared chibi silhouette: one big head with the
 * face baked in and two feet dots. Female and male sheets are near identical,
 * so both presentations read as the same body in the picker.
 *
 * This tool reshapes the lower-face silhouette only, below the eye band:
 *  - female: outline pulled 1px inward on the jaw rows, chin corners rounded
 *  - male:   outline extended 1px outward on the jaw rows (chin kept)
 * The outline COLOR moves with the edge, so the silhouette keeps its dark
 * rim. Every row at or above the eye band is untouched, so the hair layers
 * keep their registration, and the feet blobs are never touched.
 *
 * Eye-band detection is structural: a dark pixel counts as a face feature
 * when its horizontal dark run ends in opaque skin on both sides (the head
 * outline always ends in transparent pixels instead).
 *
 * Usage:
 *   node scripts/wa/sect-body-silhouette.mjs --check            # report only
 *   node scripts/wa/sect-body-silhouette.mjs --apply            # edit in place
 *   node scripts/wa/sect-body-silhouette.mjs --apply --out DIR  # write copies
 *
 * Deterministic: same input always produces the same output.
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// sharp lives in the repo's node_modules; when this script runs from a
// worktree without its own install, fall back to the main checkout.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
function loadSharp() {
  try {
    return createRequire(repoRoot + '/package.json')('sharp')
  } catch {
    return createRequire('/Users/wendellbritt/bars-engine/package.json')('sharp')
  }
}
const sharp = loadSharp()

const CELL = 32
const ROWS = 4
const COLS = 3

const argv = process.argv.slice(2)
const apply = argv.includes('--apply')
const outIdx = argv.indexOf('--out')
const outDir = outIdx >= 0 ? path.resolve(repoRoot, argv[outIdx + 1]) : null

const BODY_DIR = path.join(repoRoot, 'public/wa/woka/sect-parts/body')

async function loadSheet(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  if (info.width !== 96 || info.height !== 256) throw new Error(`${file}: expected 96x256, got ${info.width}x${info.height}`)
  return { data, w: info.width, h: info.height }
}

function px(buf, x, y) {
  const i = (y * buf.w + x) * 4
  return [buf.data[i], buf.data[i + 1], buf.data[i + 2], buf.data[i + 3]]
}
function setPx(buf, x, y, rgba) {
  const i = (y * buf.w + x) * 4
  buf.data[i] = rgba[0]; buf.data[i + 1] = rgba[1]; buf.data[i + 2] = rgba[2]; buf.data[i + 3] = rgba[3]
}
const isDark = ([r, g, b]) => r < 90 && g < 90 && b < 90

/** Head blob = largest 4-connected opaque component strictly inside the cell. */
function headBlob(buf, cx, cy) {
  const inCell = (x, y) => x >= cx && x < cx + CELL && y >= cy && y < cy + 64
  const opaque = (x, y) => inCell(x, y) && px(buf, x, y)[3] >= 40
  const seen = new Set()
  let best = null
  for (let y = cy; y < cy + 64; y++) {
    for (let x = cx; x < cx + CELL; x++) {
      if (seen.has(x + ',' + y) || !opaque(x, y)) continue
      const stack = [[x, y]]
      const blob = []
      seen.add(x + ',' + y)
      while (stack.length) {
        const [pxx, pyy] = stack.pop()
        blob.push([pxx, pyy])
        for (const [nx, ny] of [[pxx + 1, pyy], [pxx - 1, pyy], [pxx, pyy + 1], [pxx, pyy - 1]]) {
          if (!seen.has(nx + ',' + ny) && opaque(nx, ny)) { seen.add(nx + ',' + ny); stack.push([nx, ny]) }
        }
      }
      if (!best || blob.length > best.length) best = blob
    }
  }
  return best
}

/** Rows whose dark runs are bounded by skin on both sides = face features (eyes, mouth). */
function featureRows(buf, blob) {
  const blobSet = new Set(blob.map(([x, y]) => x + ',' + y))
  const byRow = new Map()
  for (const [x, y] of blob) {
    if (!isDark(px(buf, x, y))) continue
    // walk the horizontal dark run
    let s = x, e = x
    while (blobSet.has(s - 1 + ',' + y) && isDark(px(buf, s - 1, y))) s--
    while (blobSet.has(e + 1 + ',' + y) && isDark(px(buf, e + 1, y))) e++
    const leftOutside = blobSet.has(s - 1 + ',' + y) ? px(buf, s - 1, y) : null
    const rightOutside = blobSet.has(e + 1 + ',' + y) ? px(buf, e + 1, y) : null
    const skinEnd = c => c && c[3] >= 40 && !isDark(c)
    if (skinEnd(leftOutside) && skinEnd(rightOutside)) {
      if (!byRow.has(y)) byRow.set(y, true)
    }
  }
  return [...byRow.keys()].sort((a, b) => a - b)
}

function rowExtent(buf, blob, y) {
  let min = Infinity, max = -Infinity
  for (const [x, yy] of blob) {
    if (yy === y) { if (x < min) min = x; if (x > max) max = x }
  }
  return min === Infinity ? null : { min, max }
}

/** Reshape one cell's head. mode: 'female' | 'male'. Returns px moved. */
function reshapeCell(buf, cx, cy, mode) {
  const blob = headBlob(buf, cx, cy)
  if (!blob || blob.length < 60) return { moved: 0, note: 'no head blob' }
  const feats = featureRows(buf, blob)
  if (!feats.length) return { moved: 0, note: 'no face features' }
  const eyeBottom = Math.max(...feats)

  const ys = [...new Set(blob.map(([, y]) => y))].sort((a, b) => a - b)
  const headBottom = ys[ys.length - 1]
  const jawStart = eyeBottom + 1
  if (headBottom - jawStart < 2) return { moved: 0, note: 'jaw range too small' }

  // Width profile from the ORIGINAL blob so every row decides on the same data.
  const rows = []
  for (let y = jawStart; y <= headBottom; y++) rows.push({ y, ...(rowExtent(buf, blob, y) ?? { min: null, max: null }) })
  const real = rows.filter(r => r.min !== null)
  const maxWidth = Math.max(...real.map(r => r.max - r.min + 1))

  let moved = 0
  for (const r of real) {
    const width = r.max - r.min + 1
    // Reshape every substantial jaw row (>=70% of the widest row); the thin
    // chin-tip rows below are left alone (female chin rounding handles them).
    if (width < Math.max(6, Math.round(maxWidth * 0.7))) continue
    const [lr, lg, lb, la] = px(buf, r.min, r.y)
    const [rr, rg, rb, ra] = px(buf, r.max, r.y)
    if (mode === 'female') {
      // Outline moves inward: clear the edge, recolor the new edge with it.
      if (r.min > cx && r.min + 1 <= r.max) {
        const inner = px(buf, r.min + 1, r.y)
        if (la >= 40) { setPx(buf, r.min, r.y, [0, 0, 0, 0]); setPx(buf, r.min + 1, r.y, [lr, lg, lb, la]); moved++ }
        void inner
      }
      if (r.max < cx + CELL - 1 && r.max - 1 >= r.min) {
        if (ra >= 40) { setPx(buf, r.max, r.y, [0, 0, 0, 0]); setPx(buf, r.max - 1, r.y, [rr, rg, rb, ra]); moved++ }
      }
    } else {
      // Outline extends outward: copy the edge (outline) pixel out by 1px.
      if (r.min - 1 >= cx && px(buf, r.min - 1, r.y)[3] < 40 && la >= 40) {
        setPx(buf, r.min - 1, r.y, [lr, lg, lb, la]); moved++
      }
      if (r.max + 1 <= cx + CELL - 1 && px(buf, r.max + 1, r.y)[3] < 40 && ra >= 40) {
        setPx(buf, r.max + 1, r.y, [rr, rg, rb, ra]); moved++
      }
    }
  }

  if (mode === 'female') {
    // Round the chin: clear the outermost pixel of the two bottom-most rows.
    const bottomRows = real.slice(-2)
    for (const r of bottomRows) {
      for (const edgeX of [r.max, r.min]) {
        if (edgeX <= cx || edgeX >= cx + CELL) continue
        if (px(buf, edgeX, r.y)[3] >= 40) { setPx(buf, edgeX, r.y, [0, 0, 0, 0]); moved++ }
      }
    }
  }

  return { moved }
}

/** Validation: protected zone (head top through eye band) + feet unchanged. */
function compareCells(before, after, file) {
  const problems = []
  for (let cy = 0; cy < ROWS * 64; cy += 64) {
    for (let cx = 0; cx < COLS * CELL; cx += CELL) {
      const a = headBlob(before, cx, cy), b = headBlob(after, cx, cy)
      if (!a || !b) { problems.push(`${file} cell(${cx},${cy}): blob missing after edit`); continue }
      const featsA = featureRows(before, a), featsB = featureRows(after, b)
      if (JSON.stringify(featsA) !== JSON.stringify(featsB)) {
        problems.push(`${file} cell(${cx},${cy}): face feature rows changed ${featsA}->${featsB}`)
      }
      const protectThrough = featsA.length ? Math.max(...featsA) : Math.min(...a.map(([, y]) => y))
      const headBottomA = Math.max(...a.map(([, y]) => y))
      for (let y = cy; y < cy + 64; y++) {
        const inProtected = y <= protectThrough
        const inFeet = y > headBottomA + 6
        if (!inProtected && !inFeet) continue
        for (let x = cx; x < cx + CELL; x++) {
          const pa = px(before, x, y), pb = px(after, x, y)
          const oa = pa[3] >= 40, ob = pb[3] >= 40
          if (oa !== ob || (oa && (pa[0] !== pb[0] || pa[1] !== pb[1] || pa[2] !== pb[2]))) {
            problems.push(`${file} cell(${cx},${cy}): ${inProtected ? 'protected' : 'feet'} pixel changed at ${x},${y}`)
          }
        }
      }
    }
  }
  return problems
}

const files = fs.readdirSync(BODY_DIR).filter(f => /^((fe)?male)-skin\d\.png$/.test(f)).sort()
if (!files.length) { console.error('no body sheets found in', BODY_DIR); process.exit(1) }

const report = []
let failures = 0
for (const f of files) {
  const mode = f.startsWith('female') ? 'female' : 'male'
  const file = path.join(BODY_DIR, f)
  const before = await loadSheet(file)
  const after = await loadSheet(file)
  let total = 0
  const cells = []
  for (let cy = 0; cy < ROWS * 64; cy += 64) {
    for (let cx = 0; cx < COLS * CELL; cx += CELL) {
      const r = reshapeCell(after, cx, cy, mode)
      total += r.moved
      cells.push(`${cx / CELL},${cy / 64}:${r.moved}${r.note ? ' (' + r.note + ')' : ''}`)
    }
  }
  const problems = compareCells(before, after, f)
  failures += problems.length
  report.push({ file: f, mode, moved: total, problems, cells })

  if (apply) {
    const dest = outDir ? path.join(outDir, f) : file
    if (outDir) fs.mkdirSync(outDir, { recursive: true })
    await sharp(Buffer.from(after.data), { raw: { width: after.w, height: after.h, channels: 4 } })
      .png({ compressionLevel: 9 })
      .toFile(dest)
  }
}

for (const r of report) {
  console.log(`${r.file}  mode=${r.mode}  moved=${r.moved}px  ${r.problems.length ? 'PROBLEMS:' : 'ok'}`)
  for (const p of r.problems) console.log('  !', p)
  if (process.env.VERBOSE) console.log('   cells:', r.cells.join('  '))
}
console.log(`\n${files.length} sheet(s); ${failures} validation problem(s)`)
if (!apply) console.log('dry run — pass --apply (and optionally --out DIR) to write')
process.exit(failures ? 1 : 0)
