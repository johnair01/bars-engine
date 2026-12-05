# CF-019B receipt vocabulary and OpenTelemetry GenAI conventions

Checked 2026-12-05 against `open-telemetry/semantic-conventions-genai`, `main` at commit
`366c18d5cae0644756042093a0b14061bfa47788`, file `docs/gen-ai/mcp.md` (status: Development). That repository has no release tag
and its schema URL reads "TODO", so the commit is the only exact version. Core attributes (`error.type`, `rpc.status_code`,
`network.*`) point at `semantic-conventions` v1.45.0. The MCP page in `semantic-conventions` itself says it moved.
Everything in the MCP conventions is Development, so names may change; the harness emits no OpenTelemetry data and adds no
dependency. This table is a mapping for a later exporter.

| Receipt field | OpenTelemetry attribute or metric | Note |
|---|---|---|
| `method` | `mcp.method.name` | Same values (`initialize`, `tools/list`, `tools/call`). |
| `tool` | `gen_ai.tool.name` | Present for `tools/call` only. |
| `rpcError` | `rpc.status_code` and `error.type` | Both carry the code as a string, such as `-32602`. |
| `status` >= 400 | `error.type` | HTTP status as a string when no JSON-RPC error exists. |
| `transportError` | `error.type` | Upstream says `error.type` is also set when no response exists; use the error class name. |
| `latencyMs` | `mcp.client.operation.duration` | Upstream records seconds; convert. |
| `requestBytes`, `responseBytes` | none | No upstream attribute. Stays a Council field. |
| `manifestCount`, `profile`, `capability` | none | Council fields. |
| `toolError` | none | Upstream carries tool results as opt-in `gen_ai.tool.call.result`; the harness keeps no results. |
| `runId`, `seq` | none | `mcp.session.id` is a protocol session, not a measurement run. Not mapped. |

Opt-in content attributes (`gen_ai.tool.call.arguments`, `gen_ai.tool.call.result`) are never emitted, matching the harness's
no-query-text rule.
