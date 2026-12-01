#!/bin/bash
# rpc.sh <json-file-with-params> : tools/call on the board MCP
curl -s https://bars-engine.vercel.app/api/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H "authorization: Bearer x" --data-binary @$1
