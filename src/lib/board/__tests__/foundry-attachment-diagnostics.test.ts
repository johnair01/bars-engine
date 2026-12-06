import { describe, expect, it, vi } from 'vitest'
import { checkFoundryAttachment, FoundryAttachmentError } from '../foundry-attachments'

vi.mock('server-only', () => ({}))

const SECRET_HOST = 'files.secret-host.example'
const ok = { file_id: 'file-abc123', download_url: 'https://files.oaiusercontent.com/x?sig=TOKEN' }
const predicateOf = (value: unknown) => {
  try { checkFoundryAttachment(value) } catch (e) { return e as FoundryAttachmentError }
  throw new Error('expected a refusal')
}

describe('attachment diagnostics', () => {
  it('accepts an allowed OpenAI file host', () => {
    expect(checkFoundryAttachment(ok).fileId).toBe('file-abc123')
    expect(checkFoundryAttachment({ ...ok, download_url: 'https://oaiusercontent.com/a' }).url.hostname).toBe('oaiusercontent.com')
  })

  const cases: [string, unknown, string][] = [
    ['not an object', 'nope', 'not_object'],
    ['null', null, 'not_object'],
    ['missing file id', { download_url: ok.download_url }, 'file_id_invalid'],
    ['blank file id', { ...ok, file_id: '  ' }, 'file_id_invalid'],
    ['oversized file id', { ...ok, file_id: 'f'.repeat(251) }, 'file_id_invalid'],
    ['missing url', { file_id: 'file-1' }, 'download_url_missing'],
    ['non-string url', { file_id: 'file-1', download_url: 5 }, 'download_url_missing'],
    ['unparseable url', { file_id: 'file-1', download_url: 'not a url' }, 'url_unparseable'],
    ['http', { ...ok, download_url: 'http://files.oaiusercontent.com/x' }, 'not_https'],
    ['credentials', { ...ok, download_url: 'https://user:pw@files.oaiusercontent.com/x' }, 'has_credentials'],
    ['port', { ...ok, download_url: 'https://files.oaiusercontent.com:8443/x' }, 'has_port'],
    ['other host', { ...ok, download_url: `https://${SECRET_HOST}/x?q=SECRETQUERY` }, 'host_not_allowed'],
    ['lookalike host', { ...ok, download_url: 'https://evil-oaiusercontent.com/x' }, 'host_not_allowed'],
  ]
  it.each(cases)('names the failed predicate for %s', (_name, value, predicate) => {
    const error = predicateOf(value)
    expect(error).toBeInstanceOf(FoundryAttachmentError)
    expect(error.predicate).toBe(predicate)
  })

  it('never puts the URL, host, file ID, credentials or query in a diagnostic', () => {
    const inputs = [
      { file_id: 'file-SECRETID', download_url: `https://${SECRET_HOST}/x?q=SECRETQUERY` },
      { file_id: 'file-SECRETID', download_url: 'https://user:SECRETPW@files.oaiusercontent.com/x' },
      { file_id: 'file-SECRETID', download_url: 'http://files.oaiusercontent.com/x?q=SECRETQUERY' },
      { file_id: 'file-SECRETID', download_url: 'ht!tp://SECRETHOST' },
    ]
    for (const input of inputs) {
      const message = predicateOf(input).message
      for (const leak of [SECRET_HOST, 'SECRETQUERY', 'SECRETPW', 'SECRETID', 'SECRETHOST']) {
        expect(message).not.toContain(leak)
      }
    }
  })
})
