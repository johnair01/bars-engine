/**
 * A chat keeps the tool list it read when it connected. When a deploy adds a field or gives one a new shape, a chat
 * holding the older list does not know the field's shape, and its client may send the value as text: `feedings:
 * expected array, received string` (ticket cmy6b7l2l0y129o99myzuq53l). Every tools/call passes through readOldForm, so a
 * field the server publishes as an array or object that arrives as JSON text is read as that JSON, for every tool. Text
 * that is not that JSON is passed on unchanged, so a handler that already took it still does, and a refusal that
 * follows names the field, the stale list and how to recover.
 */

export const STALE_LIST_RECOVERY = 'Reconnect the Council Board connector, or open a new chat, so the client reads the current tool list.'

/** The JSON type a tool publishes for each top-level argument: only `array` and `object` are read from text. */
export type PublishedTypes = Record<string, string | undefined>

export function publishedTypes(tool: { inputSchema?: { properties?: Record<string, unknown> } } | undefined): PublishedTypes {
  const props = tool?.inputSchema?.properties ?? {}
  return Object.fromEntries(Object.entries(props).map(([k, v]) => [k, typeof (v as { type?: unknown })?.type === 'string'
    ? (v as { type: string }).type : undefined]))
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export type OldForm = {
  args: Record<string, unknown>
  /** Fields that came as JSON text and were read as the array or object the tool publishes. */
  readAsJson: string[]
  /** Fields that came as text that is not the published shape, passed on unchanged. */
  unread: { field: string; type: 'array' | 'object' }[]
}

export function readOldForm(args: Record<string, unknown>, types: PublishedTypes): OldForm {
  const out: Record<string, unknown> = { ...args }
  const readAsJson: string[] = []
  const unread: OldForm['unread'] = []
  for (const [field, type] of Object.entries(types)) {
    const value = args[field]
    if (typeof value !== 'string' || (type !== 'array' && type !== 'object')) continue
    let parsed: unknown
    try { parsed = JSON.parse(value) } catch { parsed = undefined }
    if (type === 'array' ? Array.isArray(parsed) : isPlainObject(parsed)) {
      out[field] = parsed
      readAsJson.push(field)
    } else unread.push({ field, type })
  }
  return { args: out, readAsJson, unread }
}

/** One sentence for a field that came as text the server could not read as its published shape. */
export function staleLine(unread: OldForm['unread'], version: string): string {
  const what = unread.map(u => `${u.field} came as text, and the server takes ${u.type === 'array' ? 'an array' : 'an object'}`).join('; ')
  return `${what}. This chat's tool list is older than the server's (version ${version}), so the client did not know `
    + `${unread.length === 1 ? 'its shape' : 'their shapes'}. ${STALE_LIST_RECOVERY}`
}

/** What a call that read old-form fields answers beside its result, so the chat knows its list is stale. */
export const staleNote = (readAsJson: string[], version: string) =>
  ({ readAsJson, serverVersion: version, recovery: STALE_LIST_RECOVERY })

type Content = { type: string; text?: string }

/**
 * What a call that met old-form fields answers. A refusal after a field the server could not read gets the stale line;
 * an answer after fields read as JSON says so in `staleToolList`, so a chat learns its list is old even when the call
 * worked. A call that met no old-form field is answered as it was.
 */
export function withOldFormNote<T extends { content: Content[]; isError?: boolean }>(result: T, old: OldForm, version: string): T {
  if (result.isError && old.unread.length) {
    const line = staleLine(old.unread, version)
    const [first, ...rest] = result.content
    if (first?.type === 'text' && typeof first.text === 'string') {
      if (first.text.includes(STALE_LIST_RECOVERY)) return result
      return { ...result, content: [{ ...first, text: `${first.text} | ${line}` }, ...rest] }
    }
    return { ...result, content: [...result.content, { type: 'text', text: line }] }
  }
  if (!result.isError && old.readAsJson.length) {
    const [first, ...rest] = result.content
    if (first?.type === 'text' && typeof first.text === 'string') {
      try {
        const answer = JSON.parse(first.text) as unknown
        if (isPlainObject(answer)) {
          if ('staleToolList' in answer) return result
          return { ...result, content: [{ ...first, text: JSON.stringify({ ...answer, staleToolList: staleNote(old.readAsJson, version) }) }, ...rest] }
        }
      } catch { /* not JSON: the note goes beside it */ }
    }
    return { ...result, content: [...result.content, { type: 'text', text: JSON.stringify({ staleToolList: staleNote(old.readAsJson, version) }) }] }
  }
  return result
}
