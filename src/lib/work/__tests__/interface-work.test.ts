import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BIBLE, citationFault, controls, isInterfaceWork as byWords } from '../../../../scripts/ui-bible.mjs'
import { contractFromBrief } from '../contract'
import { isInterfaceWork, UI_BIBLE_NOTE, withUiBible } from '../interface-work'
import { ticketKind } from '../lanes'

const ID = 'ui-aesthetic-sheet003-controls-b'

describe('interface work is recognised without a label', () => {
  it('hears the two messages that went by unmarked', () => {
    for (const said of [
      'we should start with a minigame where you can pick your opponent from a list of NPCs sitting in front of a board cross legged beckoning the player closer.',
      'We still need to deal with the UI of the go board. Camera movement should have the player be able to inspect the board',
    ]) { expect(isInterfaceWork(said)).toBe(true); expect(byWords(said)).toBe(true) }
  })
  it('leaves other work alone', () => {
    for (const t of ['Go rules, headless', 'Record the schema hash after migrate deploy', 'Guide the retry of a lapsed lease', 'Build the wrist bend from photos'])
      expect(isInterfaceWork(t)).toBe(false)
  })
  it('adds the note once, and the note moves no lane and writes no contract', () => {
    const b = withUiBible('A menu for the farm', 'Three buttons.')
    expect(b).toContain(ID)
    expect(withUiBible('A menu for the farm', b)).toBe(b)
    expect(withUiBible('Go rules, headless', 'Rules only.')).toBe('Rules only.')
    expect(contractFromBrief(UI_BIBLE_NOTE)).toEqual({})
    expect(ticketKind('A menu for the farm', b)).toBe(ticketKind('A menu for the farm', 'Three buttons.'))
  })
})

describe('the files decide', () => {
  it('knows an interface by what it makes', () => {
    expect(controls('public/go/play.html', '<button>Pass</button><dialog></dialog>')).toBe(2)
    expect(controls('public/x/a.js', "document.createElement('button')")).toBe(1)
    expect(controls('src/components/A.tsx', '<Button onClick={x}/>')).toBe(1)
    expect(controls('public/x/a.css', '.row { gap: 8px } button.main { color: red }')).toBe(1)
    expect(controls('public/go/hand.js', 'const finger = bend(1)')).toBe(0)
    expect(controls('src/app/admin/page.tsx', '<button/>')).toBe(0)
  })
  it('wants a known rule and a shared piece', () => {
    expect(citationFault('<button>')).toMatch(/cites no/)
    expect(citationFault('/* @ui-bible made-up-rule */ ub-button')).toMatch(/not in/)
    expect(citationFault(`/* @ui-bible ${ID} */ .mine { color: red }`)).toMatch(/no shared piece/)
    expect(citationFault(`<!-- @ui-bible ${ID} --> <button class="ub-button">`)).toBeNull()
  })
  it('cites only rules it lists, in the shared pieces themselves', () => {
    expect(citationFault(readFileSync('public/ui/bible.css', 'utf8'))).toBeNull()
    expect(BIBLE.rules.length).toBeGreaterThan(5)
  })

  it('fails a new uncited page, passes a cited one, and only names an older one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ui-bible-')), script = join(process.cwd(), 'scripts/ui-bible.mjs')
    const env = { ...process.env, UI_BIBLE_STATE: join(dir, 'state') }
    for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete (env as Record<string, unknown>)[k]
    const repo = join(dir, 'repo'), put = (p: string, s: string) => { mkdirSync(join(repo, p, '..'), { recursive: true }); writeFileSync(join(repo, p), s) }
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', repo, ...a], { env })
    const check = () => { try { return { code: 0, out: execFileSync('node', [script], { cwd: repo, env, encoding: 'utf8' }) } } catch (e) { const x = e as { status: number; stdout: string }; return { code: x.status, out: x.stdout } } }
    put('public/old.html', '<button>a</button>'); put('src/lib/ui/ui-bible.json', '{}')
    execFileSync('git', ['init', '-q', repo], { env }); git('add', '.'); git('commit', '-qm', 'a'); git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    put('public/old.html', '<button>b</button>')
    expect(check()).toMatchObject({ code: 0, out: expect.stringContaining('older file, not failed: public/old.html') })
    put('public/new.html', '<button>a</button>')
    expect(check()).toMatchObject({ code: 1, out: expect.stringContaining('FAIL public/new.html') })

    const hook = (o: object) => execFileSync('node', [script, '--hook'], { input: JSON.stringify({ session_id: 's', cwd: repo, ...o }), env, encoding: 'utf8' })
    const wrote = { hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: join(repo, 'public/new.html') } }
    expect(JSON.parse(hook(wrote)).hookSpecificOutput.additionalContext).toContain('public/new.html cites no UI Bible rule')
    expect(hook(wrote)).toBe('')
    const said = { hook_event_name: 'UserPromptSubmit', prompt: 'fix the UI of the go board' }
    expect(hook(said)).toContain(ID)
    expect(hook(said)).toBe('')

    put('public/new.html', `<!-- @ui-bible ${ID} --><button class="ub-button">a</button>`)
    expect(check().code).toBe(0)
  })
})
