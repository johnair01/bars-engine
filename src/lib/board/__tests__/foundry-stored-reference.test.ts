import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { resolveStoredReference } from '../foundry-stored-reference'

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const original = Buffer.from('original evidence bytes')
const root = 'fixture/workspace/'
const direct = {path:'art/a.png', role:'original-visual-reference', size:original.length, sha256:hash(original), storage:'direct', live_path:root+'a.png'}
const encoded = original.toString('base64')
const a = Buffer.from(encoded.slice(0, 7)), b = Buffer.from(encoded.slice(7))
const multipart = {...direct, storage:'base64-parts', parts:[{live_path:root+'a.txt',sha256:hash(a)},{live_path:root+'b.txt',sha256:hash(b)}]}
function fixture(rows: unknown[] = [direct], files: Record<string, Buffer> = {[root+'a.png']:original,[root+'a.txt']:a,[root+'b.txt']:b}) {
  const manifest = Buffer.from(JSON.stringify({files:rows}))
  const path = 'fixture/manifest.json'
  const all: Record<string, Buffer> = {...files,[path]:manifest}
  const read = async (p: string) => {
    const bytes = all[p]
    return bytes ? {entry:{sha:hash(bytes),size:bytes.length},body:new Response(new Uint8Array(bytes)).body!} : null
  }
  const input = {manifestPath:path,manifestSha:hash(manifest),artifactPath:direct.path,expectedOriginalSha:hash(original)}
  return {input,read}
}
describe('stored reference resolver', () => {
  it('retrieves exact direct bytes', async () => {const f=fixture(); expect((await resolveStoredReference(f.input,f.read)).bytes).toEqual(original)})
  it('reconstructs ordered multipart bytes', async () => {const f=fixture([multipart]); expect((await resolveStoredReference(f.input,f.read)).bytes).toEqual(original)})
  it('refuses incorrect manifest fingerprint', async () => {const f=fixture(); await expect(resolveStoredReference({...f.input,manifestSha:'0'.repeat(64)},f.read)).rejects.toThrow()})
  it('refuses incorrect original fingerprint', async () => {const f=fixture(); await expect(resolveStoredReference({...f.input,expectedOriginalSha:'0'.repeat(64)},f.read)).rejects.toThrow()})
  it('refuses missing artifact', async () => {const f=fixture([]); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
  it('refuses ambiguous inventory', async () => {const f=fixture([direct,direct]); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
  it('refuses derivatives', async () => {const f=fixture([{...direct,role:'derived-reference-thumbnail'}]); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
  it('refuses cross-package path', async () => {const f=fixture([{...direct,live_path:'other/a.png'}]); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
  it('refuses changed part', async () => {const f=fixture([multipart],{[root+'a.txt']:Buffer.from('changed'),[root+'b.txt']:b}); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
  it('refuses repeated part path', async () => {const f=fixture([{...multipart,parts:[multipart.parts[0],multipart.parts[0]]}]); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
  it('refuses oversized declared original', async () => {const f=fixture([{...direct,size:4194305}]); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
  it('refuses mismatched declared size', async () => {const f=fixture([{...direct,size:original.length+1}]); await expect(resolveStoredReference(f.input,f.read)).rejects.toThrow()})
})
