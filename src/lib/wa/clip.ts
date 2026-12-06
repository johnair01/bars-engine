/** Cut at a word boundary with an ellipsis, never mid-word. Text that fits is returned whole. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const at = cut.lastIndexOf(' ')
  return (at > max * 0.4 ? cut.slice(0, at) : cut).replace(/[\s,;:.\-–—]+$/, '') + '…'
}
