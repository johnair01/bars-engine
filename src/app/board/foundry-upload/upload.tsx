'use client'

import { useState, type FormEvent } from 'react'

type FileReceipt = { sha: string; size: number; type: string }
type ModelSummary = {
  version: number
  generator: string | null
  meshes: number
  skinnedMeshes: number
  joints: number
  triangles: number
  materials: number
  animations: string[]
}
type Receipt = {
  referenceId: string
  recordType: string
  approval: string
  baseline: boolean
  original: FileReceipt
  published: FileReceipt
  transformations: { operation: string; settings?: Record<string, unknown> }[]
  duplicate: boolean
  associationAlreadyStored: boolean
  originalDownload: string
  model?: ModelSummary
}
type Result = { name: string; receipt?: Receipt; error?: string }
type Selection = {
  file: File
  role: string
  approval: string
  baseline: boolean
  derivedFrom: string
  expectedOriginalSha: string
  sourceNote: string
}

const fieldClass = 'mt-1 block w-full rounded border border-current/30 bg-transparent px-3 py-2'
const maxBytes = 4 * 1024 * 1024
const isModel = (file: File) => /\.glb$/i.test(file.name) || file.type === 'model/gltf-binary'

export function FoundryUpload() {
  const [files, setFiles] = useState<Selection[]>([])
  const [results, setResults] = useState<Result[]>([])
  const [busy, setBusy] = useState(false)

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const common = new FormData(event.currentTarget)
    const source = String(common.get('source') ?? '').trim()
    setResults([])
    setBusy(true)
    let overviewReferenceId = String(common.get('overviewReferenceId') ?? '').trim()
    try {
      // Publish overviews first so details can refer to a verified reference ID in the same batch.
      const ordered = [...files.filter(entry => entry.role === 'overview'), ...files.filter(entry => entry.role !== 'overview')]
      for (const { file, role, approval, baseline, derivedFrom, expectedOriginalSha, sourceNote } of ordered) {
        try {
          if (!file.size || file.size > maxBytes) throw new Error('Select an original between 1 byte and 4 MiB.')
          const model = isModel(file)
          if (!model && role === 'detail' && !overviewReferenceId) {
            throw new Error('Publish an overview or supply an existing overview reference ID.')
          }
          common.set('evidence', file)
          common.set('role', model ? 'reference' : role)
          common.set('approval', approval)
          common.set('baseline', baseline ? 'true' : 'false')
          common.set('derivedFrom', derivedFrom)
          common.set('title', file.name)
          common.set('source', [source, sourceNote.trim()].filter(Boolean).join('\n'))
          common.set('expectedOriginalSha', expectedOriginalSha)
          common.set('overviewReferenceId', !model && role === 'detail' ? overviewReferenceId : '')
          const response = await fetch('/api/board/foundry-images', { method: 'POST', body: common })
          const body = await response.json()
          if (!response.ok) throw new Error(body.error ?? 'Publication failed.')
          const receipt = body as Receipt
          if (role === 'overview' && !model) overviewReferenceId = receipt.referenceId
          setResults(current => [...current, { name: file.name, receipt }])
        } catch (cause) {
          setResults(current => [...current, { name: file.name, error: cause instanceof Error ? cause.message : 'Publication failed.' }])
        }
      }
    } finally {
      setBusy(false)
    }
  }

  function update(index: number, patch: Partial<Selection>) {
    setFiles(current => current.map((entry, position) => position === index ? { ...entry, ...patch } : entry))
  }

  const multipleOverviews = files.filter(entry => entry.role === 'overview').length > 1
  return (
    <>
      <form onSubmit={upload}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="block">Research record ID<input name="researchId" required maxLength={200} className={fieldClass} /></label>
          <label className="block">Source thread, author or generation details<textarea name="source" required maxLength={749} className={fieldClass} /></label>
          <label className="block">Visual classification<input name="classification" required maxLength={250} className={fieldClass} /></label>
          <label className="block">Strands, comma separated<input name="strands" maxLength={250} className={fieldClass} /></label>
          <label className="block">Milestones, comma separated<input name="milestones" maxLength={250} className={fieldClass} /></label>
          <label className="block">Design decisions, comma separated<input name="decisions" maxLength={250} className={fieldClass} /></label>
          <label className="block">Existing overview reference ID, if uploading details only
            <input name="overviewReferenceId" maxLength={200} className={fieldClass} />
          </label>
          <label className="block">Evidence files, images and GLB models
            <input type="file" multiple required
              accept="image/png,image/jpeg,image/gif,image/webp,model/gltf-binary,.glb" className={fieldClass}
              onChange={event => setFiles(Array.from(event.currentTarget.files ?? [], file => ({
                file, role: 'reference', approval: 'unapproved', baseline: false, derivedFrom: '',
                expectedOriginalSha: '', sourceNote: '',
              })))} />
          </label>
          <p className="text-sm">
            Originals can be up to 4 MiB. Published images must fit within 3 MiB. A GLB is kept as its own original and
            never re-encoded, so a baseline model stays the specimen a refinement is compared against.
          </p>
          {files.map(({ file, role, approval, baseline, derivedFrom, expectedOriginalSha, sourceNote }, index) => (
            <fieldset key={index} className="space-y-2 rounded border border-current/30 p-3">
              <legend className="max-w-full break-all px-1">{file.name}</legend>
              {!file.size || file.size > maxBytes ? <p role="alert">This file is outside the original size limit.</p> : null}
              {isModel(file) ? (
                <p className="text-sm">A model is published as the reference its research reads.</p>
              ) : (
                <label className="block">Image role
                  <select value={role} onChange={event => update(index, { role: event.target.value })} className={fieldClass}>
                    <option value="reference">Reference</option>
                    <option value="overview">Overview</option>
                    <option value="detail">Detail</option>
                  </select>
                </label>
              )}
              <label className="block">Approval
                <select value={approval} onChange={event => update(index, { approval: event.target.value })} className={fieldClass}>
                  <option value="unapproved">Unapproved</option>
                  <option value="candidate">Candidate</option>
                  <option value="approved">Approved</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={baseline} onChange={event => update(index, { baseline: event.target.checked })} />
                Immutable pre-refinement baseline
              </label>
              <label className="block">Refines an existing reference, by SHA-256
                <input value={derivedFrom} pattern="[0-9a-fA-F]{64}" maxLength={64} className={fieldClass}
                  onChange={event => update(index, { derivedFrom: event.target.value })} />
              </label>
              <label className="block">Source details for this file
                <input value={sourceNote} maxLength={250} className={fieldClass}
                  onChange={event => update(index, { sourceNote: event.target.value })} />
              </label>
              <label className="block">Expected original SHA-256, if known
                <input value={expectedOriginalSha} pattern="[0-9a-fA-F]{64}" className={fieldClass}
                  onChange={event => update(index, { expectedOriginalSha: event.target.value })} />
              </label>
            </fieldset>
          ))}
          {multipleOverviews && <p role="alert">Choose one overview per batch so the details link to the right image.</p>}
          <button type="submit" disabled={multipleOverviews} className="rounded bg-violet-700 px-4 py-2 text-white disabled:opacity-50">
            {busy ? 'Publishing…' : 'Publish evidence'}
          </button>
        </fieldset>
      </form>
      <div aria-live="polite" className="mt-6 space-y-3">
        {results.map(({ name, receipt, error }, index) => (
          <section key={index} className="break-words rounded border border-current/30 p-3">
            <h2 className="font-semibold">{name}</h2>
            {receipt ? (
              <>
                <p>{receipt.associationAlreadyStored ? 'Association already stored and verified.' : 'Published and verified.'}{' '}
                  {receipt.duplicate && 'Original bytes were already in the store.'}</p>
                <p>Reference ID <code className="break-all">{receipt.referenceId}</code></p>
                <p>{receipt.recordType === 'model-reference' ? 'Model' : 'Image'}, {receipt.approval}
                  {receipt.baseline && ', immutable pre-refinement baseline'}</p>
                <p>Original SHA-256 <code className="break-all">{receipt.original.sha}</code></p>
                <p>Published SHA-256 <code className="break-all">{receipt.published.sha}</code></p>
                <p>{receipt.original.size.toLocaleString()} original bytes · {receipt.published.size.toLocaleString()} published bytes</p>
                <p>{receipt.transformations.length
                  ? receipt.transformations.map(step => step.operation).join(', ')
                  : 'Original bytes published directly.'}</p>
                {receipt.model && (
                  <p>
                    {receipt.model.joints} joints · {receipt.model.triangles.toLocaleString()} triangles ·{' '}
                    {receipt.model.meshes} meshes ({receipt.model.skinnedMeshes} skinned) ·{' '}
                    {receipt.model.materials} materials · {receipt.model.animations.length} clips
                    {receipt.model.generator ? ` · ${receipt.model.generator}` : ''}
                  </p>
                )}
                <a className="underline" href={receipt.originalDownload}>Open original</a>
              </>
            ) : <p>{error}</p>}
          </section>
        ))}
      </div>
    </>
  )
}
