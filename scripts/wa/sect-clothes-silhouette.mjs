/**
 * Per-presentation clothes variants for the Heaven sect parts.
 *
 * The 20 sect clothes sheets are shared by both presentations, so a female
 * and a male disciple wear the identical robe cone. This tool derives a
 * female and a male variant of every sheet from the shared original:
 *
 *   female: shoulders 1px inward on the shoulder band, hem 1px outward (A-line)
 *   male:   shoulders 1px outward, hem 1px inward (column drop)
 *
 * The outline COLOR moves with the edge, so the dark rim stays attached.
 * The collar rows (the blob's top two rows, where the garment meets the
 * neck) and the sleeve/hand pixels are never touched. Trousers stay alone:
 * cuff rows are too narrow to qualify, so tunic variants differ at the
 * shoulders only.
 *
 * The shared sheets keep their filenames and stay in the picker; the
 * variants are extra files wired through the catalog's `variants` metadata
 * and resolved at compose time from the body presentation.
 *
 * Usage:
 *   node scripts/wa/sect-clothes-silhouette.mjs --check           # report only
 *   node scripts/wa/sect-clothes-silhouette.mjs --apply           # write *-f.png / *-m.png next to the originals
 *   node scripts/wa/sect-clothes-silhouette.mjs --apply --out DIR # write copies elsewhere
 *
 * Deterministic: same input always produces the same output.
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

const CLOTHES_DIR = path.join(repoRoot, 'public/wa/woka/sect-parts/clothes')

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

/** Garment blob = largest 4-connected opaque component strictly inside the cell. */
function garmentBlob(buf, cx, cy) {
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
        const [ax, ay] = stack.pop()
        blob.push([ax, ay])
        for (const [nx, ny] of [[ax + 1, ay], [ax - 1, ay], [ax, ay + 1], [ax, ay - 1]]) {
          if (!seen.has(nx + ',' + ny) && opaque(nx, ny)) { seen.add(nx + ',' + ny); stack.push([nx, ny]) }
        }
      }
      if (!best || blob.length > best.length) best = blob
    }
  }
  return best
}

function rowExtent(buf, blob, y) {
  let min = Infinity, max = -Infinity
  for (const [x, yy] of blob) {
    if (yy === y) { if (x < min) min = x; if (x > max) max = x }
  }
  return min === Infinity ? null : { min, max }
}

/**
 * One edge move across a band of rows.
 * dir: -1 pulls the outline inward, +1 extends it outward.
 */
function bandMove(buf, cx, cy, dir, rows, minWidthFrac, minWidthAbs) {
  let moved = 0
  for (const r of rows) {
    const width = r.max - r.min + 1
    if (width < Math.max(minWidthAbs, Math.round(r.maxWidth * minWidthFrac))) continue
    const [lr, lg, lb, la] = px(buf, r.min, r.y)
    const [rr, rg, rb, ra] = px(buf, r.max, r.y)
    if (dir < 0) {
      if (r.min > cx && la >= 40) { setPx(buf, r.min, r.y, [0, 0, 0, 0]); setPx(buf, r.min + 1, r.y, [lr, lg, lb, la]); moved++ }
      if (r.max < cx + CELL - 1 && ra >= 40) { setPx(buf, r.max, r.y, [0, 0, 0, 0]); setPx(buf, r.max - 1, r.y, [rr, rg, rb, ra]); moved++ }
    } else {
      if (r.min - 1 >= cx && la >= 40 && px(buf, r.min - 1, r.y)[3] < 40) { setPx(buf, r.min - 1, r.y, [lr, lg, lb, la]); moved++ }
      if (r.max + 1 <= cx + CELL - 1 && ra >= 40 && px(buf, r.max + 1, r.y)[3] < 40) { setPx(buf, r.max + 1, r.y, [rr, rg, rb, ra]); moved++ }
    }
  }
  return moved
}

/** Reshape one cell's garment for a presentation. */
function reshapeCell(buf, cx, cy, presentation) {
  const blob = garmentBlob(buf, cx, cy)
  if (!blob || blob.length < 80) return { moved: 0, note: 'no garment blob' }
  const ys = [...new Set(blob.map(([, y]) => y))].sort((a, b) => a - b)
  const top = ys[0], bottom = ys[ys.length - 1]
  if (bottom - top < 8) return { moved: 0, note: 'garment too small' }

  const maxWidth = Math.max(...(function () {
    let m = 0
    for (let y = top; y <= bottom; y++) {
      const e = rowExtent(buf, blob, y)
      if (e) m = Math.max(m, e.max - e.min + 1)
    }
    return [m]
  })())

  const rowsOf = (from, to) => {
    const rows = []
    for (let y = Math.max(top, from); y <= Math.min(bottom, to); y++) {
      const e = rowExtent(buf, blob, y)
      if (e) rows.push({ y, maxWidth, ...e })
    }
    return rows
  }

  // Shoulder band: skip the collar rows (blob top 2 rows, where the garment
  // meets the neck) so the neck seam stays put.
  const shoulders = rowsOf(top + 2, Math.min(bottom, top + 5))
  // Hem band: the bottom-most rows of the garment; wide rows only, so
  // trouser cuffs and thin hems stay alone.
  const hem = rowsOf(bottom - 3, bottom)

  let moved = 0
  if (presentation === 'female') {
    moved += bandMove(buf, cx, cy, -1, shoulders, 0.6, 8)
    moved += bandMove(buf, cx, cy, +1, hem, 0.85, 12)
  } else {
    moved += bandMove(buf, cx, cy, +1, shoulders, 0.6, 8)
    moved += bandMove(buf, cx, cy, -1, hem, 0.85, 12)
  }
  return { moved }
}

/** Validation: collar rows (blob top 2) and everything outside the shoulder+hem bands byte-identical. */
function compareCells(before, after, file) {
  const problems = []
  for (let cy = 0; cy < ROWS * 64; cy += 64) {
    for (let cx = 0; cx < COLS * CELL; cx += CELL) {
      const a = garmentBlob(before, cx, cy)
      if (!a) continue
      const ys = [...new Set(a.map(([, y]) => y))].sort((p, q) => p - q)
      const top = ys[0], bottom = ys[ys.length - 1]
      const collar = new Set([top, top + 1])
      for (let y = cy; y < cy + 64; y++) {
        if (collar.has(y)) continue
        const inShoulder = y >= top + 2 && y <= Math.min(bottom, top + 5)
        const inHem = y >= bottom - 3 && y <= bottom
        if (inShoulder || inHem) continue
        for (let x = cx; x < cx + CELL; x++) {
          const pa = px(before, x, y), pb = px(after, x, y)
          const oa = pa[3] >= 40, ob = pb[3] >= 40
          if (oa !== ob || (oa && (pa[0] !== pb[0] || pa[1] !== pb[1] || pa[2] !== pb[2]))) {
            problems.push(`${file} cell(${cx},${cy}): pixel outside edit bands changed at ${x},${y}`)
          }
        }
      }
    }
  }
  return problems
}

const files = fs.readdirSync(CLOTHES_DIR).filter(f => /^(robe|gown|tunic|cloak)-(argyra|pyrakanth|lamenth|meridia|virelune)\.png$/.test(f)).sort()
if (!files.length) { console.error('no clothes sheets found in', CLOTHES_DIR); process.exit(1) }

const report = []
let failures = 0
for (const f of files) {
  const original = await loadSheet(path.join(CLOTHES_DIR, f))
  const stem = f.replace(/\.png$/, '')
  for (const presentation of ['female', 'male']) {
    const buf = await loadSheet(path.join(CLOTHES_DIR, f))
    let total = 0
    for (let cy = 0; cy < ROWS * 64; cy += 64) {
      for (let cx = 0; cx < COLS * CELL; cx += CELL) {
        const r = reshapeCell(buf, cx, cy, presentation)
        total += r.moved
      }
    }
    const problems = compareCells(original, buf, `${presentation}/${f}`)
    failures += problems.length
    report.push({ file: f, presentation, moved: total, problems })
    if (apply) {
      const name = `${stem}-${presentation === 'female' ? 'f' : 'm'}.png`
      const dest = outDir ? path.join(outDir, name) : path.join(CLOTHES_DIR, name)
      if (outDir) fs.mkdirSync(outDir, { recursive: true })
      await sharp(Buffer.from(buf.data), { raw: { width: buf.w, height: buf.h, channels: 4 } })
        .png({ compressionLevel: 9 })
        .toFile(dest)
    }
  }
}

for (const r of report) {
  console.log(`${r.presentation}/${r.file}  moved=${r.moved}px  ${r.problems.length ? 'PROBLEMS:' : 'ok'}`)
  for (const p of r.problems) console.log('  !', p)
}
console.log(`\n${report.length} variant(s) across ${files.length} sheet(s); ${failures} validation problem(s)`)
if (!apply) console.log('dry run — pass --apply (and optionally --out DIR) to write')
process.exit(failures ? 1 : 0)
