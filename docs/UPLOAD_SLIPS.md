# Upload slips: sending a model or picture from a chat

A tool call carries typed text, so a 2 MB model does not fit in one. A slip lets the chat's shell send the bytes instead,
with no key in the chat, the shell or the environment.

1. In the shell: `sha256sum body.glb` and `stat -c %s body.glb`.
2. Call `open_upload` with `files: [{sha, size}]`, up to 50. It answers a `url` and one `slip` per file.
3. In the shell, within fifteen minutes: `curl -fsS -T body.glb -H "x-upload-slip: <slip>" <url>`.
4. Call `put_live_files` or `put_kit_files` with `files: [{path, sha}]`. One upload serves both.

## A chat with no `open_upload`

A chat opened before the tool shipped does not hold it. It can still send files: call `put_kit_files` or `put_live_files` with
`files: [{path, sha, size}]`. Nothing is published, and the answer holds the same `url` and `slips`. Send the bytes, then make the
same call again.

## A page that loads the file by its sha

Some live pages name the exact sha256 of a file they load. `put_live_files` refuses a new version of that file sent alone, and names
the page. Change the sha in the page and send both in one call.

## Limits

A file is at most 3 MiB, the limit the live store already had. The shell must be allowed to reach bars-engine.vercel.app.

## What a slip can do

It parks the one file whose sha256 and size it names, and it runs out after fifteen minutes. Parked bytes sit under `staged/`
in the content store: nothing serves them and no list shows them. Publishing is still the put tools' work, so the ticket
lock, the inheritance gate and the voice gate read an uploaded file as they read a typed one. Parked bytes are not cleared
yet, because the content store has no delete.

Code: `src/lib/live/upload-slip.ts`, `src/app/api/live/upload/route.ts`. Tests sit beside the route.
