'use client'

import { useState, useTransition } from 'react'
import { loadGuestAppearance, saveGuestAppearance, savePlayerAppearance } from '@/actions/character-appearance'
import { appearanceBody, characterBodies, createAppearance, parseAppearance, type AppearanceRecipe } from '@/lib/character-appearance'

const sliderLabels = { width: 'Build', shoulders: 'Shoulders', height: 'Stature' } as const
const inputStyle = 'block w-full rounded border border-zinc-600 bg-zinc-900 px-3 py-2 text-white'
const buttonStyle = 'rounded border border-zinc-500 px-3 py-2 disabled:opacity-50'

export function AppearanceEditor({ initial, guest = false }: { initial?: AppearanceRecipe; guest?: boolean }) {
  const [recipe, setRecipe] = useState(initial)
  const [code, setCode] = useState('')
  const [loadedCode, setLoadedCode] = useState('')
  const [transfer, setTransfer] = useState('')
  const [status, setStatus] = useState('')
  const [pending, start] = useTransition()
  const message = guest ? 'Saved to your Patreon return code.' : 'Saved to your BARS character.'
  const load = () => {
    const key = code.trim()
    start(async () => {
      try {
        const result = await loadGuestAppearance(key)
        if (!result.recipe) { setStatus(result.error); return }
        setLoadedCode(key)
        setRecipe(result.recipe)
        setStatus(guest ? 'Appearance loaded.' : 'Patreon appearance loaded. Save it to use it on your BARS character.')
      } catch { setStatus('Could not load the Patreon save. Try again.') }
    })
  }
  const save = () => {
    if (!recipe) return
    if (!recipe.identity.trim()) { setStatus('Enter a character name.'); return }
    start(async () => {
      try {
        const result = guest ? await saveGuestAppearance(loadedCode, recipe) : await savePlayerAppearance(recipe)
        if (!result.recipe) { setStatus(result.error); return }
        setRecipe(result.recipe)
        setStatus(message)
      } catch { setStatus('Could not save your appearance. Try again.') }
    })
  }

  return (
    <div className="space-y-6">
      <fieldset disabled={pending} className="space-y-2">
        <label className="block">Patreon return code
          <input className={inputStyle} value={code} autoCapitalize="none" autoComplete="off" maxLength={12}
            onChange={event => { setCode(event.target.value); if (guest) { setLoadedCode(''); setRecipe(undefined) } }} />
        </label>
        <button type="button" className={buttonStyle} onClick={load}>Load Patreon appearance</button>
      </fieldset>
      {recipe && <fieldset disabled={pending} className="space-y-4">
        <label className="block">Character name
          <input className={inputStyle} value={recipe.identity} maxLength={guest ? 60 : 80}
            onChange={event => setRecipe({ ...recipe, identity: event.target.value })} />
        </label>
        <label className="block">Starting body
          <select className={inputStyle} value={appearanceBody(recipe)?.key}
            onChange={event => {
              const body = characterBodies.find(item => item.key === event.target.value)
              if (body) setRecipe({ ...recipe, source: createAppearance(body).source })
            }}>
            {characterBodies.map(body => <option key={body.key} value={body.key}>{body.label}</option>)}
          </select>
        </label>
        {Object.entries(sliderLabels).map(([key, label]) => {
          const control = key as keyof typeof sliderLabels
          return <label className="block" key={control}>{label} ({recipe.controls[control]})
            <input className="block w-full" type="range" min="-100" max="100" step="1" value={recipe.controls[control]}
              onChange={event => setRecipe({ ...recipe, controls: { ...recipe.controls, [control]: Number(event.target.value) } })} />
          </label>
        })}
        <button type="button" className={buttonStyle} disabled={guest && !loadedCode} onClick={save}>Save appearance</button>
        <details>
          <summary>Transfer appearance recipe</summary>
          <label className="block">Recipe JSON<textarea className={inputStyle} rows={5} value={transfer}
            onChange={event => setTransfer(event.target.value)} /></label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonStyle} onClick={() => setTransfer(JSON.stringify(recipe))}>Show current recipe</button>
            <button type="button" className={buttonStyle} onClick={() => {
              try {
                const next = parseAppearance(JSON.parse(transfer))
                if (next) { setRecipe(next); setStatus('Recipe loaded. Save it to keep these changes.'); return }
              } catch { /* Report the same validation error. */ }
              setStatus('This appearance recipe is invalid.')
            }}>Use this recipe</button>
          </div>
        </details>
      </fieldset>}
      <p role="status" aria-live="polite">{pending ? 'Working…' : status}</p>
    </div>
  )
}
