/** Lowercase and trim, so 'FreeBuff' and ' freebuff ' are the same player. */
export function normalizeAgentName(name: string): string {
  return name.trim().toLowerCase()
}
