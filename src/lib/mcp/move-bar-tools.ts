/**
 * tools/list metadata for the move-to-BAR-to-vibeulon provenance contract (NPG-14).
 *
 * log_move's handler in council-route-core-b.ts accepts `bar`, and the graph walks the
 * `minted` edge (BAR -> its colorless vibeulon). This adds both facts to the tools/list
 * answer, so an agent reading the tool list finds them.
 */

export type ToolMeta = {
  name: string
  description?: string
  inputSchema?: { properties?: Record<string, unknown> }
}

export const LOG_MOVE_BAR_PROPERTY = {
  type: 'string',
  description: 'Optional id of the BAR the move made with create_custom_bar. The record cites the BAR, and the graph links the move record to the BAR and the BAR to its colorless vibeulon.',
}

export const MINTED_KIND_DOC = 'minted (BAR to the colorless vibeulon it minted), '

export function withMoveBarTools<T extends ToolMeta>(tools: T[]): ToolMeta[] {
  return tools.map((tool): ToolMeta => {
    if (tool.name === 'log_move' && tool.inputSchema?.properties && !('bar' in tool.inputSchema.properties)) {
      return {
        ...tool,
        inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, bar: LOG_MOVE_BAR_PROPERTY } },
      }
    }
    if (tool.name === 'graph_neighbors' && typeof tool.description === 'string'
      && !tool.description.includes(MINTED_KIND_DOC)) {
      const at = tool.description.indexOf('minted_by (')
      const end = at >= 0 ? tool.description.indexOf(', ', at) : -1
      if (end > at) {
        const description = tool.description.slice(0, end + 2) + MINTED_KIND_DOC + tool.description.slice(end + 2)
        return { ...tool, description }
      }
    }
    return tool
  })
}
