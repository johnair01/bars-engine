import { describe, expect, it } from 'vitest'
import type { Pull } from '@/lib/board/pr-state'
import { unmergedRefusal, WAITING_ON_MERGE } from '../merged-gate'

const reads = (by: Record<string, Partial<Pull>>) => async (nodes: string[]) =>
  nodes.map(node => ({ node, readAt: '', ...by[node.split('#')[1]] }))
const link = (n: number) => `https://github.com/o/r/pull/${n}`

describe('done means merged', () => {
  it('refuses a draft, an open pull request and one closed without merging', async () => {
    expect(await unmergedRefusal(link(1), reads({ 1: { state: 'open', draft: true, merged: false } }))).toContain('o/r#1 is a draft')
    expect(await unmergedRefusal(link(2), reads({ 2: { state: 'open', merged: false } }))).toContain('o/r#2 is open')
    expect(await unmergedRefusal(link(3), reads({ 3: { state: 'closed', merged: false } }))).toContain('closed unmerged')
  })
  it('allows merged work, a superseded pull request beside the one that landed, and work with no pull request', async () => {
    expect(await unmergedRefusal(link(1), reads({ 1: { state: 'closed', merged: true } }))).toBeNull()
    expect(await unmergedRefusal(`${link(1)} replaced by ${link(2)}`, reads({ 1: { state: 'closed', merged: false }, 2: { state: 'closed', merged: true } }))).toBeNull()
    expect(await unmergedRefusal('no code was needed', reads({}))).toBeNull()
  })
  it('does not refuse what it could not read', async () => {
    expect(await unmergedRefusal(link(9), reads({ 9: { unread: 'no GitHub token' } }))).toBeNull()
  })
  it('knows the reason that holds a finished ticket', () => {
    expect(WAITING_ON_MERGE.test('waiting on merge: o/r#1')).toBe(true)
  })
})
