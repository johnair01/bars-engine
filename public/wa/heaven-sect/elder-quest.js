// The Shaman Elder's quest, on the Heaven Sect court map (spec elder-book-quest).
//
// One link record says which Elder offers which quest (src/lib/wa/elder-quest.ts); the offer itself is read live
// from bars-engine, which offers only an approved (active) quest and offers nothing, with no error, when there is
// none (FR-013). Her lines are the data file beside this script, deterministic, no model call (FR-009); the voice
// carries the fact that her words were written ahead - no sign says so (FR-010, ebq-author-label-1 C).
//
// The quest mark shows while she has an offer and this player has not accepted, and is gone for a player who has
// (FR-007). Standing on the action square outside her door offers one action message; Space opens the panel. She
// never moves the player and never asks who they are (FR-008). A guest sees the mark and reads the same offer.
const API = 'https://bars-engine.vercel.app';
const ELDER = 'elder-shaman';
const AREA = 'Elder Quest';
// Her mark rides the same layer convention as the book-quest givers (quest-<id>), so one system draws
// and hides every mark on this map (Wendell, bqp-givers-build-look-1 B).
const MARK = 'quest-elder-shaman';
const ACCEPTED_KEY = 'ebq_accepted';          // this player's accept, kept in their saved world state
const GOLD = '#ffbe46', INK = '#141b1b';

const mem = (k, v) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k); } catch { return null; } };

WA.onInit().then(async () => {
  const token = WA.player.userRoomToken || '';
  const headers = token ? { 'x-wa-token': token } : {};

  let state = null;
  try {
    const r = await fetch(`${API}/api/wa/elder-quest?elder=${ELDER}`, { headers });
    if (r.ok) state = await r.json();
  } catch { /* offline: no mark, no message, the room still walks */ }

  const offer = state && state.offer;
  const locallyAccepted = mem('ebq_accepted_local') === '1';
  const savedAccepted = String(WA.player.state[ACCEPTED_KEY] || '') === '1';
  const accepted = !!(state && state.accepted) || savedAccepted || locallyAccepted;
  const showMark = !!offer && !accepted;

  if (showMark) WA.room.showLayer(MARK); else WA.room.hideLayer(MARK);

  const openPanel = () => {
    const url = `${API}/wa/elder-quest${token ? `?waToken=${encodeURIComponent(token)}` : ''}`;
    try { WA.nav.openCoWebSite(url, true) } catch { /* the walk goes on; the mark still shows */ }
  };

  if (offer && !accepted) {
    let told = false;
    WA.room.area.onEnter(AREA).subscribe(() => {
      if (told) return;
      told = true;
      // One action message; Space is the offer, walking on costs nothing (waymark-walk). Reduced motion: the
      // message is text, nothing animates.
      const act = WA.ui.displayActionMessage || WA.ui.triggerActionMessage;
      if (act) {
        try {
          act.call(WA.ui, {
            message: `${offer.title} waits with the Shaman Elder. Press Space to hear her.`,
            type: 'message',
            callback: openPanel,
          });
        } catch { /* an old client without the action message: the mark alone marks her */ }
      } else {
        openPanel();
      }
    });
    WA.room.area.onLeave(AREA).subscribe(() => {
      try {
        const cancel = WA.ui.removeActionMessage || WA.ui.cancelMessage;
        if (cancel) cancel.call(WA.ui);
      } catch { /* nothing to cancel */ }
    });
  }

  // The panel and this script live on different origins, so an accept reaches this frame as one postMessage;
  // the script keeps it in this frame's browser (a guest's accept stays local, FR-014) and drops the mark at once.
  window.addEventListener('message', (e) => {
    const d = e && e.data;
    if (!d || d.source !== 'ebq-panel' || d.type !== 'accepted') return;
    mem('ebq_accepted_local', '1');
    WA.room.hideLayer(MARK);
  });
});
