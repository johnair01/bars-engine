/**
 * Foundry big-file tools of the board's MCP server: the HTTP route /api/board/foundry-files over MCP, so a client with
 * no shell (ChatGPT, FreeMilk) deposits and reads a file by the same private, hash-checked store. The route spreads
 * FOUNDRY_FILE_TOOLS into its list and asks callFoundryFileTool() before it refuses an unknown name.
 * A request body is capped at 4.5 MB and base64 adds a third, so an MCP chunk is at most 3 MiB of bytes.
 * BLOCKBENCH_TOOLS (stage 1 Authoring Kit) rides the same foundry_file_ dispatch prefix and delegates to
 * callBlockbenchTool().
 */
import 'server-only'
import { FoundryInputError } from '@/lib/board/foundry-images'
import { exportFoundryFileToDrive, exportStillToDrive } from '@/lib/board/foundry-drive-export'
import {
  finalizeFoundryFile, foundryFileRecord, readFoundryChunk, storeFoundryChunk, verifyFoundryFile,
} from '@/lib/board/foundry-files'
import { BLOCKBENCH_TOOLS, callBlockbenchTool } from '@/lib/mcp/blockbench-tools'

export type FoundryFileToolResult = { content: { type: 'text'; text: string }[]; isError: boolean }

export const MAX_MCP_CHUNK_BYTES = 3 * 1024 * 1024
const SHA = '^[a-f0-9]{64}$'
const producer = {
  type: 'object', additionalProperties: false,
  description: 'The environment that made the reference bytes: browser, rasterizer, page (revision), host. Optional; a replay elsewhere is advisory against it.',
  properties: { browser: { type: 'string' }, rasterizer: { type: 'string' }, page: { type: 'string' }, host: { type: 'string' } },
}

export const FOUNDRY_FILE_TOOLS = [
  { name: 'foundry_file_put_chunk', title: 'Deposit one chunk of a Foundry file',
    description: 'Store one chunk (at most 3 MiB of bytes, sent as base64) in the private Foundry store under its SHA-256. Send the chunks in order, then call foundry_file_finalize with their hashes.',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: { base64: { type: 'string' }, sha: { type: 'string', pattern: SHA, description: 'Optional: the chunk SHA-256 the store must reproduce.' } },
      required: ['base64'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'foundry_file_finalize', title: 'Record a deposited Foundry file',
    description: 'Write the file record from its ordered chunk hashes and the whole-file SHA-256. The store re-reads every chunk and refuses a mismatch. Links to an existing research record.',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: { researchId: { type: 'string' }, title: { type: 'string' }, source: { type: 'string' }, name: { type: 'string' },
        type: { type: 'string', enum: ['application/zip', 'model/gltf-binary', 'application/json', 'application/pdf', 'application/octet-stream', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'] },
        classification: { type: 'string' }, sha: { type: 'string', pattern: SHA }, chunks: { type: 'array', items: { type: 'string', pattern: SHA } }, producer },
      required: ['researchId', 'title', 'source', 'name', 'type', 'classification', 'sha', 'chunks'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'foundry_file_read', title: 'Read a Foundry file record or one part',
    description: 'Without part: the file record (whole-file sha, size, chunk list, producer). With part: that chunk as base64 with its sha, checked on the way out. Parts above 3 MiB are refused here; use the HTTP route. To look at a picture file, call read_picture with id set to the fileId instead.',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: { fileId: { type: 'string' }, part: { type: 'integer', minimum: 0 } }, required: ['fileId'] },
    annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'foundry_file_verify', title: 'Compare a replay with a Foundry reference file',
    description: 'Compare a candidate whole-file SHA-256 with the reference. A match is custody; a mismatch is advisory and names the reference producer. With record true and an environment, keep the result as its own append-only replay record. The reference never changes.',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: { fileId: { type: 'string' }, sha: { type: 'string', pattern: SHA }, environment: { type: 'string' }, record: { type: 'boolean' } },
      required: ['fileId', 'sha'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'foundry_file_export_drive', title: 'Copy a Foundry file or a board still to the scoped Drive folder',
    description: 'Copy one Foundry file (fileId) or one board still (still: its sha256 or stills link) into the one Drive folder this server may write to, so a Drive-native client can open it. Use it for a still when your client shows no image from read_picture. Give one of the two. Returns the Drive file id and link, SHA-256, size and a retention date. Makes no public link. Refuses when no scoped credential is configured.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { fileId: { type: 'string' }, still: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  ...BLOCKBENCH_TOOLS,
]

const NAMES = new Set(FOUNDRY_FILE_TOOLS.map(t => t.name))
const out = (value: unknown, isError = false): FoundryFileToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], isError })
const bad = (message: string) => out(message, true)

function bytesOf(value: unknown): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new FoundryInputError('base64 must be a base64 string.')
  const bytes = Buffer.from(value, 'base64')
  if (!bytes.length || bytes.length > MAX_MCP_CHUNK_BYTES) throw new FoundryInputError('An MCP chunk must be between 1 byte and 3 MiB.')
  return bytes
}

export async function callFoundryFileTool(name: string, args: Record<string, unknown>): Promise<FoundryFileToolResult | null> {
  if (!NAMES.has(name)) return null
  try {
    if (name === 'foundry_file_blockbench_check' || name === 'foundry_file_blockbench_register')
      return await callBlockbenchTool(name, args)
    if (name === 'foundry_file_put_chunk') {
      return out(await storeFoundryChunk(bytesOf(args.base64), typeof args.sha === 'string' ? args.sha : ''))
    }
    if (name === 'foundry_file_finalize') return out(await finalizeFoundryFile(args))
    if (name === 'foundry_file_verify') return out(await verifyFoundryFile(args))
    if (name === 'foundry_file_export_drive') {
      const fileId = typeof args.fileId === 'string' ? args.fileId.trim() : ''
      const still = typeof args.still === 'string' ? args.still.trim() : ''
      if (!fileId === !still) return bad('Give one of fileId or still.')
      return out(await (still ? exportStillToDrive(still) : exportFoundryFileToDrive(fileId)))
    }
    const fileId = typeof args.fileId === 'string' ? args.fileId : ''
    const record = await foundryFileRecord(fileId)
    if (!record) return bad('No Foundry file has that ID.')
    if (args.part === undefined) return out({ fileId, ...record })
    const chunks = (record.chunks ?? []) as Array<{ sha: string; size: number }>
    const n = args.part
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= chunks.length) return bad(`part is 0 to ${chunks.length - 1}.`)
    if (chunks[n].size > MAX_MCP_CHUNK_BYTES) return bad(`Part ${n} is ${chunks[n].size} bytes, over the 3 MiB MCP limit. Use GET /api/board/foundry-files?file=${fileId}&part=${n}.`)
    const bytes = await readFoundryChunk(chunks[n].sha)
    if (!bytes) return bad('That chunk is missing from the store.')
    return out({ fileId, part: n, sha: chunks[n].sha, size: bytes.length, base64: bytes.toString('base64') })
  } catch (error) {
    if (error instanceof FoundryInputError) return bad(error.message)
    console.error('Foundry file tool failed', error)
    return bad('The store could not complete the request. Retry the same call.')
  }
}
