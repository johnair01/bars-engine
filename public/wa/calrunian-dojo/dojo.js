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

  // One panel, many lines (look calrunia-voice-look-3, Wendell 2026-12-01, answer A "Build all three with this rule").
  // WorkAdventure shows one banner at a time, and the centre stone lies inside Yun's circle, so a line played on entry and
  // closed on leave is on screen for under a second. The rule: a line shown is held 5 s before any higher line cuts it;
  // an equal or lower line waits until it ends; a waiting line speaks only if the player is still in its zone; the three
  // place lines (lantern, centre stone, banner wall) play once per player, kept in saved state, and run out their own time
  // so a walking player can read them. Only Yun's circle keeps its old rule: leaving it closes his own line, nothing else's.
  const MIN_HOLD = 5000;
  const TOLD = 'fh_told';
  const told = new Set(String(WA.player.state[TOLD] || '').split(',').filter(Boolean));
  let cur = null;                                         // the line now on the panel: { id, rank, t0, until }
  const inZone = {}, waiting = {};
  const live = () => cur && Date.now() < cur.until;
  const show = (line) => {
    cur = { id: line.id, rank: line.rank, t0: Date.now(), until: Date.now() + line.ms };
    WA.ui.banner.openBanner({ id: line.id, text: line.text, bgColor: WATER, textColor: GOLD, closable: true, timeToClose: line.ms });
    if (line.once) { told.add(line.id); WA.player.state.saveVariable(TOLD, [...told].join(','), { persist: true, public: false, scope: 'world' }); }
  };
  const speak = (zone, line) => {
    if (line.once && told.has(line.id)) return;
    if (!live()) return show(line);
    const wait = (line.rank > cur.rank ? cur.t0 + MIN_HOLD : cur.until) - Date.now();
    if (wait <= 0) return show(line);
    waiting[zone] = true;
    setTimeout(() => { if (waiting[zone] && inZone[zone]) { waiting[zone] = false; speak(zone, line); } }, wait);
  };
  const enter = (zone, line) => { inZone[zone] = true; speak(zone, line); };
  const leave = (zone) => { inZone[zone] = false; waiting[zone] = false; };

  // Master Yun. Fixed lines, written by hand (Wendell, 2026-11-25: scripted for now, fresh lines later; no sign says so,
  // board row wfh-guide-author-1, answer C). He speaks only when a player steps into his circle, never moves them,
  // and his line closes by itself or by the player: closing it is "leave me be". A returning player (a banner
  // already lit) hears a different line, so the place does not repeat itself word for word.
  const YUN = {
    first: 'Master Yun: Six banners hang behind me. Light one if you like. Or leave me be; the door stays open either way.',
    back: 'Master Yun: You were here before. Your light is still on the wall. The Lantern Walk begins past the gate, if you want a walk.',
  };
  // The founder road quest (look fdp-road-quest-look-2, Wendell 2026-12-04: "They match, go on"). Where the gate path meets
  // the courtyard, the Elder's six-stop walk opens as a co-website with no click. It opens once per visit to the room,
  // and the page keeps the player's BAR in its own storage, so a return visit asks "Did you do it?". The page lives at
  // bars-engine.vercel.app and every link on it stays inside the page; walking on costs nothing.
  const ROAD_URL = 'https://bars-engine.vercel.app/live/founder-road-quest/index.html';
  let roadOpened = false;
  WA.room.area.onEnter('Arrival road').subscribe(() => {
    if (roadOpened) return;
    roadOpened = true;
    try { WA.nav.openCoWebSite(ROAD_URL, true); } catch { /* an old client: the road is still walkable */ }
  });

  WA.room.area.onEnter('Master Yun').subscribe(() => {
    enter('Master Yun', { id: 'fh-yun', rank: 3, ms: 10000, text: lit.size ? YUN.back : YUN.first });
  });
  WA.room.area.onLeave('Master Yun').subscribe(() => {
    leave('Master Yun');
    if (live() && cur.id === 'fh-yun') { cur = null; WA.ui.banner.closeBanner().catch(() => {}); }   // only his own line
  });

  // The three place lines, in the order a player walks from the gate. Written as drafts by an agent and picked on the
  // board (calrunia-voice-look-2 and -3); the place speaks, no one named Calrunia does.
  WA.room.area.onEnter('Lantern').subscribe(() => enter('Lantern', { id: 'cal-lantern', rank: 1, once: true, ms: 8000,
    text: 'The lantern beside the gate path has burned since the last tide. Nobody at Calrunia has had to relight it.' }));
  WA.room.area.onLeave('Lantern').subscribe(() => leave('Lantern'));
  WA.room.area.onEnter('Centre stone').subscribe(() => enter('Centre stone', { id: 'cal-stone', rank: 2, once: true, ms: 9000,
    text: 'Yun swept around the centre stone before you came in. Walk across it when you are ready.' }));
  WA.room.area.onLeave('Centre stone').subscribe(() => leave('Centre stone'));
  // The waymark: one plain line as the newcomer reaches the stance wall without passing Yun, answered by acting or by walking on.
  WA.room.area.onEnter('Waymark').subscribe(() => {
    if (lit.size || inZone['Master Yun']) { inZone['Waymark'] = true; return; }   // once a banner is lit the question has been answered
    enter('Waymark', { id: 'cal-banners', rank: 1, once: true, ms: 12000,
      text: 'Six banners hang along the north wall of the dojo. Whichever one you stand beneath lights for you.' });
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
    WA.room.area.onLeave('Stance ' + k).subscribe(() => leave('Stance ' + k));
    WA.room.area.onEnter('Stance ' + k).subscribe(async () => {
      WA.room.showLayer('lit' + k);
      if (!mem(DONE)) { mem(DONE, QUEST); settle(); }
      if (lit.has(String(k))) return;
      lit.add(String(k));
      // persist keeps the key across a reload; it was read back after a reload in the cloud bot test (callsheet)
      await WA.player.state.saveVariable(KEY, [...lit].sort().join(','), { persist: true, public: false, scope: 'world' });
      inZone['Stance ' + k] = true;
      speak('Stance ' + k, { id: 'fh-lit', rank: 4, ms: 6000, text: 'Lit. It stays lit for you.' });
    });
  }
  // The podcast invitation board (ticket cmxi5p2u702as2oehbt0ybssw; his words: "a ticket for people to sign up for
  // podcasts inside of WorkAdventure"). Standing before the board offers it; Space opens the /podcast guest sign-up in
  // the side panel. The sign-up form is the booking path: the guest sends a request there and picks a time on the
  // Calendly page. Nothing here books, sends or stores anything, and no personal data is read from the player.
  const PODCAST_URL = 'https://bars-engine.vercel.app/podcast#be-a-guest';
  WA.room.area.onEnter('Podcast Invitation').subscribe(() => {
    const act = WA.ui.displayActionMessage || WA.ui.triggerActionMessage;
    if (!act) return;
    try {
      act.call(WA.ui, { message: 'Come on the podcast. Press Space to open the guest sign-up.', type: 'message', callback: () => {
        try { WA.nav.openCoWebSite(PODCAST_URL, true); } catch { /* the walk goes on */ }
      } });
    } catch { /* an old client without the action message */ }
  });
  WA.room.area.onLeave('Podcast Invitation').subscribe(() => {
    try { const c = WA.ui.removeActionMessage || WA.ui.cancelMessage; if (c) c.call(WA.ui); } catch { /* nothing to cancel */ }
  });

  // Village guides read this player's real BARs (look pg-guide-look-1, answer A 2026-12-04). Master Yun, the community
  // garden and the mission board each open one panel on bars-engine; Space opens it, walking on costs nothing. The
  // panel's lines are agent drafts, not Wendell's words.
  const GUIDES = [['Master Yun', 'yun', 'Ask Master Yun to read your BAR'], ['Community Garden', 'garden', 'Plant and tend your BARs'], ['Mission Board', 'board', 'Take today\'s quest']];
  for (const [area, guide, label] of GUIDES) {
    WA.room.area.onEnter(area).subscribe(() => {
      const act = WA.ui.displayActionMessage || WA.ui.triggerActionMessage;
      if (!act) return;
      try {
        act.call(WA.ui, { message: `${label}. Press Space.`, type: 'message', callback: () => {
          const t = WA.player.userRoomToken || '';
          try { WA.nav.openCoWebSite(`https://bars-engine.vercel.app/wa/guide?guide=${guide}${t ? `&waToken=${encodeURIComponent(t)}` : ''}`, true); } catch { /* the walk goes on */ }
        } });
      } catch { /* an old client without the action message */ }
    });
    WA.room.area.onLeave(area).subscribe(() => {
      try { const c = WA.ui.removeActionMessage || WA.ui.cancelMessage; if (c) c.call(WA.ui); } catch { /* nothing to cancel */ }
    });
  }
});
