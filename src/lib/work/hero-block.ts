/** Optional coordinated follow-up; steering is an offer, not recipient acceptance. */
export function heroBlockFollowup(ticketId: string, from: string, to: string) {
  if (!ticketId || !from || !to || to === 'hold' || from === to) return null
  return {
    practice: 'hero-block-practice-001',
    title: 'Hero Block',
    parentTicketId: ticketId,
    recipientLane: to,
    handoffState: 'offered' as const,
    optional: true,
    prompt: 'What complementary action would make this undertaking more fruitful?',
    choices: ['contribute-support', 'make-deliberate-space'] as const,
  }
}
