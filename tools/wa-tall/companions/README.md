# WorkAdventure box: spirit companions (basset)

Installed on the box 2026-12-07 after Wendell answered A on look `spirit-sprites-001-look-3`
("Add them to the box as companions"). The code patch is `0001-wa-tall-spirit-companions.patch`
(a `git format-patch` of branch `wa-tall-companions` in `/opt/wa-src` on the box, on top of `wa-tall`).

## What the patch does
- `Companion.ts`: the companion walks to the point on the player's own path that lies 36 px behind
  the player, instead of holding a fixed offset from the player (which read as lockstep). Hysteresis
  rests it within 3 px of that point. A jump over 220 px moves it with the player. Taller cells are
  seated by their floor margin so the paws land on the player's feet line.
- `CompanionTexturesLoadingManager.ts`: cell size and floor margin ride on the sheet url as
  `?fw=&fh=&fm=` (same device as the woka `?fh=64`). No url keys means the stock 32x32 cell.
- `LocalCompanionSevice.ts`: if `COMPANIONS_EXTRA_JSON` names a file, its collections are appended to
  the stock list on every request.
- `AdminApi.ts`: bars-engine's `/api/room/access` never resolves a companion, so the pusher looks the
  player's companion id up in that same list.
- `window.__companions` lists live companions, for headless checks.

## Box layout
- Image `wa-play-tall:companions-2026-12-07c`; `/opt/workadventure/docker-compose.yaml` mounts
  `/opt/workadventure/companions` read-only at `/usr/src/play/dist/public/resources/characters/spirits`
  and sets `COMPANIONS_EXTRA_JSON` to the `companions.json` inside it.
- Sheets: `basset-{earth,water}-{creature,ally}.png` (creature 192x256 = 3x4 cells of 64x64, fm 20;
  ally 96x256 = 3x4 cells of 32x64, fm 14). Source: `/mnt/project-files/spirit-sprites-001/out3/`.

## Swap sheets without a rebuild
Overwrite the PNGs in `/opt/workadventure/companions/` (write in place), then bump `v=` in that
folder's `companions.json` so browsers refetch. The pusher reads the file on each request; nothing restarts.
Players pick up the new sheet on their next page load.

## Undo
`cd /opt/workadventure && sudo cp -p docker-compose.yaml.bak-2026-12-07-pre-companions docker-compose.yaml && sudo docker compose up -d play`
(returns to image `wa-play-tall:entry-2026-11-25`; the new image can stay on disk).

## Rebuild
`cd /opt/wa-src && git checkout wa-tall-companions && sudo docker build -f play/Dockerfile -t wa-play-tall:<tag> .`
(about 2 minutes with a warm cache, 10 GB free is enough). To apply the patch to a clean tree: `git am` it onto `wa-tall`.

## Not checked
The companion picker screen (it still draws every sheet as a 32x32 cell), other players' companions as seen by
a second player, and the Run motion (sheets are the Walk clip only).
