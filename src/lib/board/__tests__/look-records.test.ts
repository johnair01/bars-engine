import { describe, expect, it } from 'vitest'
import { inheritRecordLinks, recordsServed } from '../look-lineage'
import { matchLooks, ownRecords } from '../look-records'

describe('a look names the record it serves', () => {
  it('reads serves links to records only', () => {
    expect(recordsServed({ links: [{ to: 'record:a-1', kind: 'serves' }, { to: 'goal:g', kind: 'serves' }, { to: 'record:b-2', kind: 'cites' }] }))
      .toEqual(['record:a-1'])
  })
  it('takes its predecessors\' records when it names none, and keeps its own when it does', () => {
    const preds = [{ links: [{ to: 'record:a-1', kind: 'serves' }] }, null]
    expect(inheritRecordLinks({ look: true }, preds)).toEqual({ data: { look: true, links: [{ to: 'record:a-1', kind: 'serves' }] }, copied: ['record:a-1'] })
    const own = { look: true, links: [{ to: 'record:c-3', kind: 'serves' }] }
    expect(inheritRecordLinks(own, preds)).toEqual({ data: own, copied: [] })
  })
  it('finds a look\'s own record from its record field before its prose', () => {
    expect(ownRecords({ record: 'a-1', why: 'see record:b-2' })).toEqual({ records: ['record:a-1'], via: 'record field' })
    expect(ownRecords({ why: 'built from record:b-2.' })).toEqual({ records: ['record:b-2'], via: 'prose mention' })
    expect(ownRecords({ why: 'no record here' })).toBeNull()
  })
})

describe('the old-look dry run', () => {
  it('binds from own records, then down the strand, and never proposes a record that does not exist', () => {
    const r = matchLooks([
      { docId: 'gate-look-1', data: { look: true, record: 'gate-research-001' } },
      { docId: 'gate-look-3', data: { look: true } },
      { docId: 'farm-look-2', data: { look: true, links: [{ to: 'record:farm-001', kind: 'serves' }] } },
      { docId: 'farm-look-4', data: { look: true } },
      { docId: 'ghost-look-1', data: { look: true, why: 'from record:never-posted-001' } },
      { docId: 'lone-look-1', data: { look: true } },
    ], new Set(['gate-research-001', 'farm-001']))
    expect(r.bound).toBe(1)
    expect(r.proposals).toEqual([
      { look: 'farm-look-4', records: ['record:farm-001'], via: 'strand', from: 'farm-look-2' },
      { look: 'gate-look-1', records: ['record:gate-research-001'], via: 'record field' },
      { look: 'gate-look-3', records: ['record:gate-research-001'], via: 'strand', from: 'gate-look-1' },
    ])
    expect(r.unmatched).toEqual(['ghost-look-1', 'lone-look-1'])
    expect(r.missing).toEqual([{ look: 'ghost-look-1', record: 'record:never-posted-001' }])
  })
})
