import { describe, expect, it } from 'vitest'
import { ifTabLeaves, personal, withoutComments } from '../page.mjs'
import { compare, stillAsks, take } from '../take-away.mjs'

const PAGE = `<style>/* Robin asked */ .a{color:red}</style>
<!-- Robin, Tuesday -->
<nav><button id="tab-old">Old <b id="n-old">0</b></button></nav>
<section id="view-open"><p>Anything you decide moves to Old.</p></section>
<section id="view-old" hidden><div id="old-later"></div></section>
<script id="board-data" type="application/json">{"decks":1,"decided_part":{"url":"/p"},"note":"<!-- kept -->"}</script>
<script>
// Robin: "make it blue"
const at = 'https://example.com//x'; /* Robin */ const hi = \`Robin pressed Send\`
document.getElementById('old-later').innerHTML = 'Each waits on the Old tab.'
</script>`

describe('personal and withoutComments: a page blank enough for anyone', () => {
  it('leaves the comments home and keeps the program, its links and its data', () => {
    const out = withoutComments(PAGE)
    expect(personal(PAGE, ['robin'])).toHaveLength(4)
    expect(personal(out, ['robin'])).toHaveLength(1)
    expect(out).toContain('https://example.com//x')
    expect(out).toContain('"note":"<!-- kept -->"')
  })
  it('leaves an import map, a shader, a text box and an attribute as they were', () => {
    const odd = `<a title="a <!-- b" href="x">y</a><p>stays</p><textarea><!-- typed --></textarea><script type="importmap">{"imports":{}}</script><script type='application/json'>{"a":"// b"}</script><script type="x-shader">// glsl</script>`
    expect(withoutComments(odd + '<!-- goes -->')).toBe(odd)
    expect(withoutComments('<!--><p>seen</p><!-- x --><!-- a --!><i>too</i>')).toBe('<p>seen</p><i>too</i>')
  })
  it('matches a name as a word, and finds he or she', () => {
    expect(personal('willing\ndemo-will-self\nWill’s\nPhone 503-555-0142\nlng: -122.6\nOff his voice\nthe theme here', ['will']).map((p) => [p.line, p.what[0]]))
      .toEqual([[2, 'name'], [3, 'name'], [4, 'phone'], [5, 'map position'], [6, 'he or she']])
  })
  it('finds an address, a trigger and a map position with no name given', () => {
    expect(personal('a@b.co\ntrig_0123456789\nlatitude=1.5&x').map((p) => p.what[0])).toEqual(['email', 'trigger id', 'map position'])
  })
})

describe('ifTabLeaves: what a page can let go of', () => {
  it('names what the tab holds, who still reaches for it and who promised it', () => {
    const l = ifTabLeaves(PAGE, 'old')
    expect(l.holds).toContain('old-later')
    expect(l.reaches.map((r) => r.ids).flat()).toContain('old-later')
    expect(l.promises).toEqual([4, 10])
    const nested = `<section id="view-a"><section><p></p></section><i id="late"></i></section><script>\nshow('a')\nel('tab-' + v)\n</script>`
    expect(ifTabLeaves(nested, 'a').holds).toContain('late')
    expect(ifTabLeaves(nested, 'a').reaches.map((r) => r.how[0])).toEqual(['name', 'built id'])
    const star = `<button id="tab-z">Your eyes <b>1</b></button><section id="view-z"><i id="zz"></i></section>\n<script>inp.accept="image/*"\ndocument.getElementById("zz").hidden=true /* note */\nsay('look on Your eyes')</script>`
    expect(ifTabLeaves(star, 'z')).toMatchObject({ reaches: [{ line: 3, ids: ['zz'] }], promises: [4] })
    for (const pick of ['#zz,#q', '#zz:empty', '#zz>b', 'i #zz']) expect(ifTabLeaves(star + `\n<script>document.querySelector("${pick}")</script>`, 'z').reaches).toHaveLength(2)
    expect(ifTabLeaves(star + `\n<script>el("zz-other")</script>`, 'z').reaches).toHaveLength(1)
    expect(ifTabLeaves(star.replace('id="zz"', "id='zz'"), 'z').holds).toContain('zz')
    expect(() => ifTabLeaves(PAGE, 'none')).toThrow('no tab called none')
  })
})

describe('take and compare: what breaks when it goes', () => {
  const seen = (tabs, errors = {}) => ({ tabs, errors })
  it('takes the named keys out of the baked tag', () => {
    expect(take(PAGE, ['part'])).not.toContain('decided_part')
    expect(take(PAGE, ['part'])).toContain('"decks":1')
  })
  it('passes only when every tab was seen and says the same words', () => {
    const was = seen({ open: { words: 9, text: 'a' } })
    expect(compare(was, was)).toEqual([])
    expect(compare(was, seen({ open: { words: 2, text: 'b' } }, { TypeError: 1 }))).toMatchObject([{ what: 'error' }, { what: 'lost' }])
    expect(compare(was, seen({ open: { words: 9, text: 'b' } }))).toMatchObject([{ what: 'changed' }])
    expect(compare(was, seen({ open: { failed: 'gone' } }))).toMatchObject([{ what: 'tab' }])
  })
  it('refuses a name the page does not hold', () => {
    expect(() => take(PAGE, ['dekcs'])).toThrow('bakes nothing called dekcs')
  })
  it('sees a changed link, a hidden part and one more of an error already there', () => {
    const was = seen({ a: { words: 1, text: 't', links: 'l', seen: 's' } }, { E: 1 })
    expect(compare(was, seen({ a: { words: 1, text: 't', links: 'x', seen: 's' } }, { E: 2 }))).toMatchObject([{ what: 'error' }, { what: 'changed' }])
    expect(compare(was, seen({ a: { words: 1, text: 't', links: 'l', seen: '' } }, { E: 1 }))).toMatchObject([{ what: 'changed' }])
  })
  it('names a key that code behind a button still asks for, unless the live data serves it or the code has an answer', () => {
    const page = '<script>/* DATA.c */ on(() => DATA.a.kind); x = DATA.b || []</script>'
    expect(stillAsks(page, ['a', 'b', 'c'], {})).toMatchObject([{ what: 'asks', key: 'a' }])
    expect(stillAsks(page, ['a'], { a: {} })).toEqual([])
  })
  it('never passes a tab it could not see', () => {
    const blind = seen({ projects: { failed: 'did not open' } })
    expect(compare(blind, blind)).toMatchObject([{ what: 'unseen', tab: 'projects' }])
  })
})
