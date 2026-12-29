// commons.js: Go, asked of the people of the real Commons. The world is the Commons' own kernel and composition, read live and left as they are.
// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (walking up, talking and asking are separate steps)
import { boot } from '/live/commons-shared-foundation-001/kernel.js';
import { mountGo } from './ask.js';
const HERE = '/live/commons-shared-foundation-001/';
window.COMMONS = await boot(HERE + 'composition.json', { overlayUrl: HERE + 'registry-overlay.json' }).then(api => ({ api, go: mountGo(api) })).catch(e => { console.error(e); document.getElementById('status').textContent = 'This page stopped loading. Reload the page to try again.'; });
