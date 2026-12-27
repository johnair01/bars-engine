# Exercise library (vendored)

Source: https://github.com/cihataykas/talktofit-3d-exercises, taken 2026-12-23 at the `main` head, MIT license (see `LICENSE`, copyright Mustafa Cihat Aykaş).
The upstream license covers the players, the exercises and the body models. It excludes the TalktoFit name and logo, which are not used here.

What is here
- `web/`: the upstream web player source (three.js), with three edits: the `?data=` override in `web/src/main.ts`, the page title, and the removed TalktoFit name.
- `FORMAT.md`: upstream's description of the data files.
- Built page: `public/vendor/exercise-library/` (open `/vendor/exercise-library/index.html`, or `#push-up/female` to start on one exercise).
- Starter data in the same folder: 10 exercises (push-up, bodyweight squat, glute bridge, bird dog, dead bug, mountain climber, walking lunge, crunches, jumping jack, burpee), both bodies, about 20 MB.

The full library
Add `?data=https://raw.githubusercontent.com/cihataykas/talktofit-3d-exercises/main/data/` to the page address to read all 680 exercises straight from upstream.

Rebuild
Copy `web/` next to upstream's `package.json` and `data/`, then `npx vite build web`. The page uses relative addresses, so it works in any folder.

Open question
The upstream page does not name the films the motions were rebuilt from. The MIT grant covers use. Ask the author before a paid build ships this.
