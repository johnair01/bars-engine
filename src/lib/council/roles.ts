/** What a Council member's role adds to reading. No imports, so the MCP's tool lists can ask it without the database. */

/** A contributor or steward may send feedback notes; an observer reads only. */
export const roleSendsFeedback = (role: string | undefined): boolean => role === 'contributor' || role === 'steward'
