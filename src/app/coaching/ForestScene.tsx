/** The forest behind the coaching walks (/coaching and /coaching/campaign), moved out of ForestWalk.tsx so both can draw it. */

/**
 * The forest itself: three rows of pines and a light far off between them. As the
 * visitor walks in, the near rows grow and part to the sides and the light widens,
 * until at the centre it fills the clearing. Static shapes and CSS only, no images
 * or sound, so it loads on a slow phone (the Protector's report). The art is a
 * design choice (Claude, 2026-10-09), made to be replaced if Wendell wants his own.
 * The light takes the colour of the feeling the visitor chose to walk toward (question 2).
 */
export function ForestScene({ depth, glow }: { depth: number; glow: string }) {
  const rows = [
    { seed: 3, count: 16, base: 520, h: 170, color: '#24503d', scale: 1 + depth * 0.08, spread: 1 + depth * 0.06, fade: 1 },
    { seed: 7, count: 9, base: 600, h: 260, color: '#11301f', scale: 1 + depth * 0.2, spread: 1 + depth * 0.16, fade: depth > 3 ? 0.7 : 1 },
    { seed: 11, count: 6, base: 720, h: 470, color: '#030806', scale: 1 + depth * 0.38, spread: 1 + depth * 0.32, fade: depth > 3 ? 0.55 : 1 },
  ]
  const light = 70 + depth * 60

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <svg viewBox="0 0 400 720" preserveAspectRatio="xMidYMax slice" className="h-full w-full">
        <defs>
          <radialGradient id="forest-light" cx="50%" cy="58%" r="50%">
            <stop offset="0%" stopColor={glow} stopOpacity="0.95" />
            <stop offset="35%" stopColor={glow} stopOpacity="0.3" />
            <stop offset="100%" stopColor="#040a07" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="forest-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#020605" />
            <stop offset="55%" stopColor="#0f2620" />
            <stop offset="75%" stopColor="#1c3a30" />
            <stop offset="100%" stopColor="#0a1a13" />
          </linearGradient>
        </defs>
        <rect width="400" height="720" fill="url(#forest-sky)" />
        <circle
          cx="200"
          cy="420"
          r={light}
          fill="url(#forest-light)"
          className="motion-safe:transition-all motion-safe:duration-1000"
        />
        {rows.map((row, i) => (
          <g
            key={i}
            fill={row.color}
            opacity={row.fade}
            style={{ transform: `scale(${row.scale})`, transformOrigin: '200px 420px' }}
            className="motion-safe:transition-all motion-safe:duration-1000 motion-safe:ease-out"
          >
            {pines(row.seed, row.count, row.h).map((p, j) => {
              // Trees part to the sides as the visitor walks in, leaving the path to the light open.
              const x = 200 + (p.x - 200) * row.spread
              return <path key={j} d={pine(x, row.base, p.h, p.h * 0.36)} />
            })}
          </g>
        ))}
        <rect y="600" width="400" height="120" fill="#030805" opacity="0.8" />
      </svg>
    </div>
  )
}

/** Tree positions for one row, the same on every render, with a gap left at the middle for the path. */
function pines(seed: number, count: number, h: number) {
  let s = seed
  const rand = () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
  const out: { x: number; h: number }[] = []
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1
    const offset = 40 + rand() * 190
    out.push({ x: 200 + side * offset, h: h * (0.75 + rand() * 0.5) })
  }
  return out
}

/** One pine: three stacked triangles, widening downward, and a trunk. */
function pine(x: number, base: number, h: number, w: number) {
  const tiers = [0, 1, 2].map((i) => {
    const bottom = base - h * 0.15 - (2 - i) * h * 0.22
    const apex = bottom - h * 0.45
    const half = (w / 2) * (0.55 + i * 0.22)
    return `M${x},${apex} L${x - half},${bottom} L${x + half},${bottom} Z`
  })
  const t = w * 0.05
  const trunk = `M${x - t},${base} L${x - t},${base - h * 0.16} L${x + t},${base - h * 0.16} L${x + t},${base} Z`
  return [...tiers, trunk].join(' ')
}
