/**
 * open_campaign: create a campaign in the game, take it live and make its invite link, as the signed-in person.
 * Wendell, 2026-12-29, told that he had to open a campaign himself from an admin page: "the whole point of the MCP is to
 * give you sign in credentials". The rules are the admin pages' own (src/lib/campaign/open.ts): the player behind the
 * sign-in must hold the role each step asks for. A council or lane token has no person behind it, so it is refused.
 */
import { db } from '@/lib/db'
import { createCampaignAs, inviteLinkAs, submitForReviewAs, approveCampaignAs, executeTransition, isGlobalAdmin, isStewardPlusForInstance } from '@/lib/campaign/open'
import { bad, isMember, ok, type Principal, type ToolResult } from '@/lib/mcp/council-route-core-a'
import { SCOPE } from '@/lib/mcp-oauth'
import { checkHelperInvite, HELPER_ROLES } from '@/lib/council/access'

const DOMAINS = ['GATHERING_RESOURCES', 'DIRECT_ACTION', 'RAISE_AWARENESS', 'SKILLFUL_ORGANIZING'] as const
const TARGETS = ['DRAFT', 'APPROVED', 'LIVE'] as const
const ORDER = ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'LIVE']

export const OPEN_CAMPAIGN_TOOL = {
  name: 'open_campaign',
  title: 'Open a campaign people can join',
  description: 'Create a campaign in the game, move it to `status`, and with `inviteLink` make its join link, as the signed-in admin or steward. `helper` makes a link for one named person that also gives them the helper role and this MCP. Dry by default. Take one past DRAFT, or make a link, only when he asked; he sends the link himself. A slug that exists is moved on, not made twice or edited.',
  inputSchema: {
    type: 'object',
    properties: {
      slug: { type: 'string', description: 'Lowercase letters, digits and dashes. Use the campaign record id to bind the two.' },
      instance: { type: 'string', description: 'To create: the instance id or slug that holds it. bar_alignment lists them.' },
      name: { type: 'string', description: 'To create.' },
      description: { type: 'string' },
      allyshipDomain: { type: 'string', enum: [...DOMAINS] },
      wakeUpContent: { type: 'string', description: 'The story members read first.' },
      showUpContent: { type: 'string' },
      storyBridgeCopy: { type: 'string' },
      status: { type: 'string', enum: [...TARGETS], description: 'DRAFT unless given. People can join from APPROVED.' },
      inviteLink: { type: 'boolean' },
      helper: {
        type: 'object', description: 'One link for one person: the campaign and a helper role together. One use, 14 days.',
        properties: { name: { type: 'string', description: 'Who it is for.' }, role: { type: 'string', enum: [...HELPER_ROLES], description: 'contributor can send feedback; observer reads.' } },
        required: ['name', 'role'],
      },
      dry: { type: 'boolean', description: 'Defaults to true. False writes.' },
    },
    required: ['slug'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
} as const

const said = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export async function callOpenCampaignTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (who.via !== 'oauth' || !who.playerId) return bad('open_campaign needs a signed-in person: a council or lane token has none behind it')
  if (isMember(who) || who.scope !== SCOPE) return bad(`open_campaign writes, so it needs an owner or admin sign-in with the ${SCOPE} scope`)
  const playerId = who.playerId, slug = said(args.slug), dry = args.dry !== false
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return bad('slug needs lowercase letters, digits and single dashes')
  const status = said(args.status) || 'DRAFT'
  if (!(TARGETS as readonly string[]).includes(status)) return bad(`status is one of ${TARGETS.join(', ')}`)
  const domain = said(args.allyshipDomain)
  if (domain && !(DOMAINS as readonly string[]).includes(domain)) return bad(`allyshipDomain is one of ${DOMAINS.join(', ')}`)

  const pick = { id: true, slug: true, name: true, status: true, instanceId: true } as const
  const held = await db.campaign.findUnique({ where: { slug }, select: pick })
  const named = said(args.instance)
  const instance = named || held
    ? await db.instance.findFirst({ where: named ? { OR: [{ id: named }, { slug: named }] } : { id: held!.instanceId }, select: { id: true, slug: true, name: true } })
    : null
  if (!instance) return bad(named ? `no instance ${named}` : 'a new campaign needs instance: bar_alignment on the campaign record lists the ones open to you')
  if (held && held.instanceId !== instance.id) return bad(`${slug} already exists in another instance`)
  if (!held && !said(args.name)) return bad('a new campaign needs name')
  if (!(await isStewardPlusForInstance(playerId, instance.id))) return bad(`you are not an owner or steward of ${instance.name}`)

  // Each step the campaign still has to take, checked before anything is written so a refusal leaves nothing half done.
  const from = held?.status ?? 'DRAFT'
  const at = from === 'REJECTED' ? 0 : ORDER.indexOf(from)
  if (at < 0) return bad(`${slug} is ${from}; it can no longer be opened`)
  const steps = ORDER.slice(at + 1, ORDER.indexOf(status) + 1)
  if (steps.some((s) => s !== 'PENDING_REVIEW') && !(await isGlobalAdmin(playerId))) return bad('only an admin can approve a campaign or take it live')
  const ends = steps.at(-1) ?? from
  const helper = args.helper as { name?: unknown; role?: unknown } | undefined
  if (helper !== undefined) {
    if (!helper || typeof helper !== 'object' || Array.isArray(helper)) return bad('helper is { name, role }')
    if (args.inviteLink === true) return bad('send inviteLink or helper, not both: one is open to many people, the other is for one')
    const may = await checkHelperInvite(playerId, helper)
    if (!may.ok) return bad(may.error)
  }
  const wantsLink = args.inviteLink === true || !!helper
  if (wantsLink && ends !== 'APPROVED' && ends !== 'LIVE') return bad(`an invite link needs status APPROVED or LIVE; ${slug} would be ${ends}`)
  const plan = { creates: !held, steps, invite: wantsLink, ...(helper ? { helper: { name: said(helper.name), role: helper.role } } : {}), instance: { id: instance.id, slug: instance.slug, name: instance.name } }
  if (dry) return ok({ board: 'council', dry: true, slug, ...plan, status: ends, next: 'Send dry: false to do it.' })

  let id = held?.id
  if (!id) {
    const made = await createCampaignAs(playerId, {
      instanceId: instance.id, slug, name: said(args.name), description: said(args.description), allyshipDomain: domain,
      wakeUpContent: said(args.wakeUpContent), showUpContent: said(args.showUpContent), storyBridgeCopy: said(args.storyBridgeCopy),
    })
    if ('error' in made) return bad(made.error)
    id = made.campaignId
  }
  for (const step of steps) {
    const r = step === 'PENDING_REVIEW' ? await submitForReviewAs(playerId, id)
      : step === 'APPROVED' ? await approveCampaignAs(playerId, id) : await executeTransition(id, 'LIVE', playerId)
    if ('error' in r) return bad(`${slug} stopped before ${step}: ${r.error}`)
  }
  const link = wantsLink ? await inviteLinkAs(playerId, { campaignId: id, helper }) : null
  const now = await db.campaign.findUnique({ where: { id }, select: pick })
  return ok({
    board: 'council', dry: false, ...plan, campaign: now, home: `/campaign/${slug}/home`,
    ...(link ? ('error' in link ? { inviteError: link.error } : { inviteUrl: link.inviteUrl, ...(link.helperExpiresAt ? { expiresAt: link.helperExpiresAt } : {}) }) : {}),
  })
}
