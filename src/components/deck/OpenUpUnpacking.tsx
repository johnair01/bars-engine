'use client'

import { useState, type CSSProperties } from 'react'
import { altitudeCssVars, elementCssVars, SURFACE_TOKENS } from '@/lib/ui/card-tokens'
import {
  buildExperienceBarDraft,
  type AnswerSpeaker,
  type OpenUpPractice,
  type UnpackingAnswer,
} from '@/lib/allyship-deck/open-up-unpacking'

/**
 * One Open Up unpacking question at a time, with an answer box and a skip.
 * No model is called: the questions are fixed text from open-up-unpacking.ts, so the same view works
 * with AI off. Answers stay in this browser tab; nothing is saved, minted or claimed as satisfaction.
 */
export function OpenUpUnpacking({ practice }: { practice: OpenUpPractice }) {
  const asked = practice.questions.filter((q) => practice.askKeys.includes(q.key))
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [speaker, setSpeaker] = useState<AnswerSpeaker>('author_disclosure')
  const [speakerName, setSpeakerName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const done = index >= asked.length
  const q = asked[index]

  const frame: CSSProperties = {
    ...elementCssVars('water'),
    ...altitudeCssVars('neutral'),
    color: SURFACE_TOKENS.textPrimary,
  }

  function goTo(i: number, from: Record<string, string>) {
    setIndex(i)
    setDraft(asked[i] ? (from[asked[i].key] ?? '') : '')
  }

  // Skip clears any earlier answer to this question, so the review never shows an answer the player passed over.
  function next(save: boolean) {
    const kept = { ...answers }
    if (save && draft.trim()) kept[q.key] = draft.trim()
    else delete kept[q.key]
    setAnswers(kept)
    setStatus(null)
    goTo(index + 1, kept)
  }

  function review() {
    const list: UnpackingAnswer[] = Object.entries(answers).map(([key, text]) => ({
      key: key as UnpackingAnswer['key'],
      text,
      speaker,
      speakerName: speakerName.trim() || (speaker === 'author_disclosure' ? 'Me' : ''),
    }))
    try {
      return buildExperienceBarDraft(practice.cardId, practice.mode, list)
    } catch (e) {
      setError((e as Error).message)
      return null
    }
  }

  const skipped = asked.filter((x) => !answers[x.key])

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 px-4 py-6" style={{ background: SURFACE_TOKENS.bgBase, color: SURFACE_TOKENS.textPrimary }}>
      <header>
        <p className="text-sm" style={{ color: SURFACE_TOKENS.textSecondary }}>{practice.distinctive.title}</p>
        <p className="mt-1 text-base">{practice.framingQuestion}</p>
      </header>

      {!done && q && (
        <section className="cultivation-card flex flex-col gap-3 p-4" style={frame} aria-live="polite">
          <p className="text-sm" style={{ color: SURFACE_TOKENS.textSecondary }}>
            Question {index + 1} of {asked.length} · {q.semantic}
          </p>
          {q.options ? (
            <fieldset className="flex flex-col gap-2" aria-labelledby="unpack-prompt">
              <legend id="unpack-prompt" className="text-lg">{q.prompt}</legend>
              {q.options.map((o) => (
                <label key={o} className="flex min-h-[44px] items-center gap-2 text-base">
                  <input type="radio" name="unpack-choice" checked={draft === o} onChange={() => setDraft(o)} />
                  {o}
                </label>
              ))}
            </fieldset>
          ) : (
            <>
            <label htmlFor="unpack-answer" className="text-lg">{q.prompt}</label>
            <textarea
              id="unpack-answer"
              rows={4}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full rounded p-2 text-base"
              style={{ background: SURFACE_TOKENS.surfaceInset, color: SURFACE_TOKENS.textPrimary }}
            />
            </>
          )}
          <div className="mt-2 flex gap-3">
            <button type="button" className="min-h-[44px] flex-1 rounded px-3 text-base" style={{ background: SURFACE_TOKENS.surfaceElevated, color: SURFACE_TOKENS.textSecondary }} onClick={() => next(false)}>
              Skip
            </button>
            <button type="button" disabled={!draft.trim()} className="min-h-[44px] flex-1 rounded px-3 text-base disabled:opacity-40" style={{ background: SURFACE_TOKENS.surfaceElevated, color: SURFACE_TOKENS.textPrimary }} onClick={() => next(true)}>
              Save and go on
            </button>
          </div>
        </section>
      )}

      {done && (
        <section className="cultivation-card flex flex-col gap-3 p-4" style={frame}>
          <h2 className="text-lg">Your answers</h2>
          <ul className="flex flex-col gap-2">
            {asked.map((x) => (
              <li key={x.key}>
                <p className="text-sm" style={{ color: SURFACE_TOKENS.textSecondary }}>{x.prompt}</p>
                <p className="text-base">{answers[x.key] ?? 'Skipped'}</p>
              </li>
            ))}
          </ul>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm" style={{ color: SURFACE_TOKENS.textSecondary }}>Who is speaking?</legend>
            <label className="flex min-h-[44px] items-center gap-2"><input type="radio" checked={speaker === 'author_disclosure'} onChange={() => setSpeaker('author_disclosure')} /> Me, as myself</label>
            <label className="flex min-h-[44px] items-center gap-2"><input type="radio" checked={speaker === 'player_fiction'} onChange={() => setSpeaker('player_fiction')} /> A character I play</label>
            {speaker === 'player_fiction' && (
              <input aria-label="Character name" placeholder="Character name" value={speakerName} onChange={(e) => setSpeakerName(e.target.value)} className="min-h-[44px] rounded p-2 text-base" style={{ background: SURFACE_TOKENS.surfaceInset, color: SURFACE_TOKENS.textPrimary }} />
            )}
          </fieldset>
          {skipped.length > 0 && (
            <p className="text-sm" style={{ color: SURFACE_TOKENS.textSecondary }}>
              {skipped.length} skipped. A BAR draft needs every question answered.
            </p>
          )}
          {error && <p role="alert" className="text-sm">{error}</p>}
          {status && <p role="status" className="text-sm">{status}</p>}
          <div className="flex gap-3">
            <button type="button" className="min-h-[44px] flex-1 rounded px-3 text-base" style={{ background: SURFACE_TOKENS.surfaceElevated }} onClick={() => { goTo(0, answers); setError(null); setStatus(null) }}>
              Go back through
            </button>
            <button type="button" disabled={skipped.length > 0} className="min-h-[44px] flex-1 rounded px-3 text-base disabled:opacity-40" style={{ background: SURFACE_TOKENS.surfaceElevated }} onClick={() => { const d = review(); if (d) { setError(null); setStatus(`Draft ready: ${d.answers.length} answers. Nothing is saved yet.`) } }}>
              Check the draft
            </button>
          </div>
        </section>
      )}
    </main>
  )
}
