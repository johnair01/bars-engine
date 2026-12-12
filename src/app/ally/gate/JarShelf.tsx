import type { SharedCountView } from '@/lib/founder-gate/shared-count'
import { GOLD, INK, MUTED } from './ui'

/**
 * The shelf of jars beside the common pot. Each jar stands for 25 shipped books; the count it shows is the one
 * GET /api/founder/shared serves. The pot is a basket holding the harvests carried to it. No names on either.
 */
export function JarShelf({ view, potTotal }: { view: SharedCountView; potTotal: number }) {
  const { full, partial, total } = view.jars
  const perRow = 6
  const rows = Math.ceil(total / perRow)
  const jarW = 40, jarH = 52, gap = 12, left = 16
  const width = left * 2 + perRow * jarW + (perRow - 1) * gap
  const shelfH = jarH + 18
  const height = rows * shelfH + 12
  return (
    <figure style={{ margin: 0, color: INK, minWidth: 0, maxWidth: '100%' }} aria-label={view.line ?? 'The shelf of jars'}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', maxWidth: width, height: 'auto', flex: '1 1 0', minWidth: 0 }} role="img" aria-hidden="true">
          {Array.from({ length: rows }, (_, r) => (
            <g key={r} transform={`translate(0 ${r * shelfH + 6})`}>
              {Array.from({ length: Math.min(perRow, total - r * perRow) }, (_, c) => {
                const i = r * perRow + c
                const fill = i < full ? 1 : i === full ? partial : 0
                const x = left + c * (jarW + gap)
                return (
                  <g key={i} transform={`translate(${x} 0)`}>
                    <rect x={8} y={0} width={jarW - 16} height={8} rx={2} fill="#5b4a3a" />
                    <rect x={0} y={8} width={jarW} height={jarH - 8} rx={9} fill="rgba(241,235,247,.08)" stroke={MUTED} strokeWidth={1.5} />
                    {fill > 0 && <rect x={3} y={8 + (jarH - 14) * (1 - fill) + 3} width={jarW - 6} height={(jarH - 14) * fill} rx={6} fill={GOLD} opacity={0.9} />}
                  </g>
                )
              })}
              <rect x={6} y={jarH + 2} width={width - 12} height={6} rx={3} fill="#5b4a3a" />
            </g>
          ))}
        </svg>
        <svg viewBox="0 0 96 80" style={{ width: 96, flex: 'none' }} role="img" aria-hidden="true">
          <path d="M8 28 Q48 6 88 28 L80 72 Q48 78 16 72 Z" fill="#7a5a36" stroke="#3b2a18" strokeWidth={2} />
          <path d="M8 28 Q48 46 88 28" fill="none" stroke="#3b2a18" strokeWidth={2} />
          <text x={48} y={62} textAnchor="middle" fontSize={20} fontWeight={700} fill={INK}>{potTotal}</text>
        </svg>
      </div>
      <figcaption style={{ marginTop: 8, fontSize: '.9rem', color: MUTED }}>
        {view.line ? `${view.line}. ` : ''}{potTotal} {potTotal === 1 ? 'harvest rests' : 'harvests rest'} in the common pot.
      </figcaption>
    </figure>
  )
}
