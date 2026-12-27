/** Instance kinds are shared by the admin form and world-aware MCP contracts. */
export const INSTANCE_DOMAIN_TYPES = ['party', 'fundraiser', 'hackathon', 'business', 'house', 'world'] as const
export type InstanceDomainType = (typeof INSTANCE_DOMAIN_TYPES)[number]

export function isInstanceDomainType(value: string): value is InstanceDomainType {
  return (INSTANCE_DOMAIN_TYPES as readonly string[]).includes(value)
}
