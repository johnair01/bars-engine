// The Calrunian Dojo keeps one way out in code rather than in a doorway: the compound gate opens at the bottom of
// the map and the player spawns inside it, so an exit area there would throw them out the moment the room opens.
// The menu carries the return instead, and it works from anywhere on the map.
//
// First hour (pass wa-first-hour-1_2026-11-25). A lit lantern stands beside the gate path in view of the spawn.
// Six banners hang on the stance wall. Standing under one lights it, for that player only, and the light is kept in
// their saved state so it is still lit when they come back. Walking on costs nothing: no banner goes dark, no line
// says a banner was skipped, and nothing here moves the player.
const STANCES = 6;
const KEY = 'fh_lit';                         // comma list of lit banner numbers, e.g. "3,5"
const GOLD = '#ffbe46', WATER = '#1a3a5c';    // lantern gold and the water element, as the Lantern Walk notices carry

WA.onInit().then(async () => {
  WA.ui.registerMenuCommand('Back to the Lantern Walk', () => WA.nav.goToRoom('../lantern-walk/lantern-walk.tmj'));

  const readLit = () => String(WA.player.state[KEY] || '').split(',').filter(Boolean);
  const lit = new Set(readLit());
  lit.forEach((k) => WA.room.showLayer('lit' + k));

  // Narration (pass calrunia-voice-look-3, answer A, 2026-12-01). Three lines are said by the place itself, in three
  // zones: the lantern beside the gate path, the centre stone, the banner wall. The rule: one panel at a time, five
  // seconds of reading before another line cuts in, each line once. A line that has to wait plays only if its player
  // is still in its zone, so a sprinter who leaves the stone's zone drops the stone line and it plays on the next pass.
  // Yun's own lines are unchanged and wait behind the stone line.
  // The lines are agent drafts, not Wendell's words (board look calrunia-voice-look-3).
  const MIN_READ = 5000;
  const NARRATION = {
    lantern: { text: 'The lantern beside the gate path has burned since the last tide. Nobody at Calrunia has had to relight it.', ms: 8000 },
    stone: { text: 'Yun swept around the centre stone before you came in. Walk across it when you are ready.', ms: 8000 },
    banners: { text: 'Six banners hang along the north wall of the dojo. Whichever one you stand beneath lights for you.', ms: 10000 },
  };
  const TOLD = 'fh_told';                       // comma list of narration lines already played, kept for the player
  const told = new Set(String(WA.player.state[TOLD] || '').split(',').filter(Boolean));
  const inZone = new Set();
  let current = null;                           // { id, at, zone } : the panel on screen
  let pending = [];                             // lines waiting for the five seconds to pass, in the order they were said
  let timer = null;
  let cameThroughYun = false;

  const closePanel = () => { current = null; WA.ui.banner.closeBanner().catch(() => {}); };
  const present = (req) => {
    current = { id: req.id, at: Date.now(), zone: req.zone };
    WA.ui.banner.openBanner({ id: req.id, text: req.text, bgColor: WATER, textColor: GOLD, closable: true, timeToClose: req.ms });
    if (req.told) {
      told.add(req.told);
      WA.player.state.saveVariable(TOLD, [...told].sort().join(','), { persist: true, public: false, scope: 'world' }).catch(() => {});
    }
  };
  const flush = () => {
    timer = null;
    while (pending.length) {
      const req = pending.shift();
      if ((!req.zone || inZone.has(req.zone)) && !(req.told && told.has(req.told))) { present(req); break; }
    }
    if (pending.length) timer = setTimeout(flush, MIN_READ);
  };
  // Say a line. If a panel is still inside its five seconds the line waits its turn behind the lines already waiting.
  const say = (req) => {
    if (req.told && told.has(req.told)) return;
    const wait = current ? current.at + MIN_READ - Date.now() : 0;
    if (wait > 0 || pending.length) {
      pending.push(req);
      if (!timer) timer = setTimeout(flush, Math.max(wait, 0));
      return;
    }
    present(req);
  };
  // Leaving a zone drops a line still waiting for it and closes its panel once the five seconds have passed.
  const leave = (zone) => {
    inZone.delete(zone);
    pending = pending.filter((r) => r.zone !== zone);
    if (current && current.zone === zone) {
      const wait = current.at + MIN_READ - Date.now();
      const shown = current;
      if (wait > 0) setTimeout(() => { if (current === shown) closePanel(); }, wait);
      else closePanel();
    }
  };
  const enter = (zone) => inZone.add(zone);

  // The lantern beside the gate path, in view as the player leaves the spawn.
  WA.room.area.onEnter('Lantern').subscribe(() => { enter('Lantern'); say({ id: 'fh-lantern', zone: null, told: 'lantern', ...NARRATION.lantern }); });
  WA.room.area.onLeave('Lantern').subscribe(() => inZone.delete('Lantern'));   // a line already up runs its eight seconds

  // The centre stone lies inside Yun's circle. Its line holds the panel for five seconds before Yun's own line can cut it.
  WA.room.area.onEnter('Centre stone').subscribe(() => { enter('Centre stone'); say({ id: 'fh-stone', zone: 'Centre stone', told: 'stone', ...NARRATION.stone }); });
  WA.room.area.onLeave('Centre stone').subscribe(() => leave('Centre stone'));

  // Master Yun. Fixed lines, written by hand (Wendell, 2026-11-25: scripted for now, fresh lines later; no sign says so,
  // board row wfh-guide-author-1, answer C). He speaks only when a player steps into his circle, never moves them,
  // and the banner closes by itself or by the player: closing it is "leave me be". A returning player (a banner
  // already lit) hears a different line, so the place does not repeat itself word for word.
  const YUN = {
    first: 'Master Yun: Six banners hang behind me. Light one if you like. Or leave me be; the door stays open either way.',
    back: 'Master Yun: You were here before. Your light is still on the wall. The Lantern Walk begins past the gate, if you want a walk.',
  };
  let inYun = false;
  WA.room.area.onEnter('Master Yun').subscribe(() => {
    inYun = true; cameThroughYun = true; enter('Master Yun');
    say({ id: 'fh-yun', zone: 'Master Yun', text: lit.size ? YUN.back : YUN.first, ms: 10000 });
  });
  WA.room.area.onLeave('Master Yun').subscribe(() => { inYun = false; leave('Master Yun'); });

  // The banner wall: its line plays once, only when no banner is lit and the player did not come through Yun's circle,
  // where Yun has already spoken of the banners.
  WA.room.area.onEnter('Waymark').subscribe(() => {
    enter('Waymark');
    if (lit.size || inYun || cameThroughYun) return;
    say({ id: 'fh-waymark', zone: 'Waymark', told: 'banners', ...NARRATION.banners });
  });
  WA.room.area.onLeave('Waymark').subscribe(() => leave('Waymark'));

  // The first lit banner finishes Yun's first quest, 'first-light' (src/lib/wa/quest-table.ts). The finish is kept in
  // this browser (localStorage), so a guest who signs in later on the same browser is still paid (board look
  // npc-bounty-1, answer A). A signed-in player's room token goes to bars-engine, which pays once and answers
  // whether it did. No amount is shown or promised in-world; the amount is set on bars-engine, not here.
  const QUEST = 'first-light', DONE = 'bars_fh_quest_done', PAID = 'bars_fh_quest_paid';
  const mem = (k, v) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k); } catch { return null; } };
  const PAYOUT = 'https://bars-engine.vercel.app/api/wa/quest-payout';
  let paying = false;
  const settle = async () => {
    if (paying || mem(DONE) !== QUEST || mem(PAID) === QUEST) return;
    const token = WA.player.userRoomToken;
    if (!token) return;                                   // a guest: keep the finish for the day they sign in
    paying = true;
    try {
      const r = await fetch(PAYOUT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questId: QUEST, userRoomToken: token }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && (j.paid || j.already)) mem(PAID, QUEST);   // paid, or paid earlier; amount-unset and 404 stay unpaid and retry next visit
    } catch { /* offline: try again next visit */ }
    paying = false;
  };
  settle();

  for (let k = 1; k <= STANCES; k++) {
    WA.room.area.onEnter('Stance ' + k).subscribe(async () => {
      WA.room.showLayer('lit' + k);
      if (!mem(DONE)) { mem(DONE, QUEST); settle(); }
      if (lit.has(String(k))) return;
      lit.add(String(k));
      // persist keeps the key across a reload; it was read back after a reload in the cloud bot test (callsheet)
      await WA.player.state.saveVariable(KEY, [...lit].sort().join(','), { persist: true, public: false, scope: 'world' });
      say({ id: 'fh-lit', zone: null, text: 'Lit. It stays lit for you.', ms: 6000 });
    });
  }
});
