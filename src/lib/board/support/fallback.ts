import type { CardCtx } from './answer'

/**
 * The low-cost model that answers only what no rule matched (Wendell 2026-12-13: "leverage other API options that are
 * low cost. Deepseek would be good for this"). DeepSeek speaks the OpenAI chat format. Off unless DEEPSEEK_API_KEY is
 * set (Vercel env, his step); the card's own text is the only context it gets, and its answer is short and labelled.
 */
export const deepseekOn = (env: NodeJS.ProcessEnv = process.env) => !!env.DEEPSEEK_API_KEY

export async function askModel(text: string, c: CardCtx, env: NodeJS.ProcessEnv = process.env,
                               fetcher: typeof fetch = fetch): Promise<string | null> {
  if (!env.DEEPSEEK_API_KEY) return null
  const card = JSON.stringify({ id: c.id, question: c.q, project: c.project, why: c.why_you, next: c.next, missing: c.missing,
    options: c.options, tickets: c.tickets.map(t => ({ id: t.id, title: t.title, state: t.state, lane: t.lane })) })
  try {
    const r = await fetcher(`${env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'}/chat/completions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.DEEPSEEK_API_KEY}` },
      body: JSON.stringify({ model: env.DEEPSEEK_MODEL || 'deepseek-chat', max_tokens: 250, temperature: 0,
        messages: [{ role: 'system', content: 'You are the Council Board help desk for one owner. Answer in at most four plain sentences using only the card JSON given. If the card does not hold the answer, say so and suggest "ask Claude". Never invent ticket states.' },
          { role: 'user', content: `Card: ${card}\n\nQuestion: ${text}` }] }),
      signal: AbortSignal.timeout(15000),
    })
    if (!r.ok) return null
    const j = await r.json() as { choices?: { message?: { content?: string } }[] }
    const out = j.choices?.[0]?.message?.content?.trim()
    return out ? out.slice(0, 1200) : null
  } catch { return null }
}
