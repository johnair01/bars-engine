# Research and Council reach test

- Shaman. The Sit / Stand draft treats approach, facing and support as visual evidence for contextual movement. The pictures need to travel with that intent.
- Architect. Reuse BoardSave records, sessionWrite, the private refs hash namespace and MCP OAuth. Existing put_picture takes base64, read_picture returns MCP image blocks, list_pictures uses the art index and stills manifest, and post_board_docs writes records. The public stills namespace serves bytes to anyone with the hash.
- Challenger. The deployed Gateway does not advertise a file input. OpenAI's plugin reference documents openai/fileParams for authorized files, with file_id and a temporary download_url. It does not guarantee that a legacy inline ImageGen generation ID resolves to a transferable file. Confirm in the source session. Accept trusted file hosts only and reject redirects.
- Regent. Keep the 3 MiB limit for published and MCP-returned images. A slightly larger original can be preserved for owner download, within the existing function request budget. Preserve the original bytes and existing research IDs. A generated picture has visual-reference status.
- Diplomat. Use the same publication service from ChatGPT file inputs and the Council owner's browser. The BAR asset uploader issues client-side Blob tokens and associates uploads with BARs. It does not provide Council authorization, content addressing or independent research discovery.
- Sage. Search the latest records in place, store associated evidence as separate records, verify the live source images before starting preservation at scale. The reach test found no design decision requiring a new ruling.

Sources: docs/CHATGPT_COUNCIL_GATEWAY.md, .specify/specs/council-gateway/tasks.md T008, src/lib/board/picture-store.ts, src/lib/board/content-store.ts, src/lib/board/store.ts, src/app/api/assets/upload/route.ts, the live Sit / Stand record, and https://developers.openai.com/plugins/reference.
