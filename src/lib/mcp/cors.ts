/**
 * The browser-facing CORS headers for /api/mcp. The in-game feedback widget runs on /live pages, which are served
 * under `sandbox allow-scripts` (an opaque origin, "null"), so its tools/call is a cross-origin POST that carries an
 * Authorization header and needs a preflight answer. The endpoint authenticates by token only and never reads a
 * cookie, so `*` grants no ambient authority.
 */
export const MCP_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-method',
  'Access-Control-Expose-Headers': 'www-authenticate',
  'Access-Control-Max-Age': '600',
}
