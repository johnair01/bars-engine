// The Heaven Sect court's first hour, moved from the old Calrunian Dojo (dojo.js, bars #1029; pass
// wa-first-hour-1_2026-11-25; Wendell, 2026-11-29, chh-landing-switch-1: move first-hour pieces, then switch).
// A paper lantern stands inside the dojo door. Six banners hang on the dojo's north wall. Standing under one lights
// it, for that player only, and the light is kept in their saved state so it is still lit when they come back.
// Walking on costs nothing: no banner goes dark, no line says a banner was skipped, and nothing here moves the player.
// The saved key is the same one the old dojo used, so a guest who lit banners there finds them lit here.
const STANCES = 6;
const KEY = 'fh_lit';                         // comma list of lit banner numbers, e.g. "3,5"
const GOLD = '#ffbe46', WATER = '#1a3a5c';    // lantern gold and the water element, as the Lantern Walk notices carry

WA.onInit().then(async () => {
  const readLit = () => String(WA.player.state[KEY] || '').split(',').filter(Boolean);
  const lit = new Set(readLit());
  lit.forEach((k) => WA.room.showLayer('lit' + k));

  const say = (id, text, ms) => WA.ui.banner.openBanner({ id, text, bgColor: WATER, textColor: GOLD, closable: true, timeToClose: ms });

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
    inYun = true;
    say('fh-yun', lit.size ? YUN.back : YUN.first, 10000);
  });
  WA.room.area.onLeave('Master Yun').subscribe(() => { inYun = false; WA.ui.banner.closeBanner().catch(() => {}); });

  // The waymark: one plain line as the newcomer reaches the stance wall, answered by acting or by walking on.
  let told = false;
  WA.room.area.onEnter('Waymark').subscribe(() => {
    if (told || lit.size || inYun) return;               // once a banner is lit the question has been answered
    told = true;
    say('fh-waymark', 'Six banners hang on this wall. Stand beneath one and it lights. Or walk on: nothing is lost.', 12000);
  });
  WA.room.area.onLeave('Waymark').subscribe(() => WA.ui.banner.closeBanner().catch(() => {}));

  for (let k = 1; k <= STANCES; k++) {
    WA.room.area.onEnter('Stance ' + k).subscribe(async () => {
      WA.room.showLayer('lit' + k);
      if (lit.has(String(k))) return;
      lit.add(String(k));
      // persist keeps the key across a reload; it was read back after a reload in the cloud bot test (callsheet)
      await WA.player.state.saveVariable(KEY, [...lit].sort().join(','), { persist: true, public: false, scope: 'world' });
      say('fh-lit', 'Lit. It stays lit for you.', 6000);
    });
  }
  // ---- book quest givers (Wendell, bqp-giver-look-3, answer A, 2026-11-30: the AQAL quadrant picks the giver) ----
  // The Forest Walk is an I quest, so a teacher who walked it gives it, on the road to your village. Move It (Gather
  // Resources Campaign, week 2) is a We quest, so a spirit who needs it gives it, at the forest edge, standing for the
  // person the quest reaches. Quest text is the book's (Mastering the Game of Allyship, Appendix B), quoted unaltered
  // from src/lib/book-quests/mtgoa-appendix-b.json; a test checks the two copies match. The figures' own lines are
  // PLACEHOLDERS written by an agent, marked as such on screen, until Wendell writes them. Nothing is assigned until
  // the player presses to take it; walking on changes no state (positions bqp-not-today-free, bhq-tried-is-report).
  const GIVERS = {
    'Village Teacher': {
      key: 'bq_forest-walk',
      mark: 'quest-giver-forest-walk',
      who: 'Village teacher',
      line: 'I walked blind for years. Name the one that jumps first, and come tell me.',
      back: 'You came back. Which one jumped first today?',
      report: 'tell them which one jumped',
      met: 'Thank you for telling me. Come back any day you want to name another.',
      take: 'take The Forest Walk',
      task: 'Once a day, after a moment where you tried to help, name which daemon was running in you. Just name it. Don’t manage it.',
      source: 'The Forest Walk, Mastering the Game of Allyship, Appendix B',
    },
    'Forest Spirit': {
      key: 'bq_gather-resources-2',
      mark: 'quest-giver-move-it',
      who: 'A spirit at the forest edge',
      line: 'People bring me nice words. I’m out of firewood.',
      back: 'You came back. Tell me what moved, if anything did.',
      report: 'tell them what moved',
      met: 'You came back. I am not only a spirit now. Thank you, I have wood.',
      person: 'person-giver-move-it',
      spirit: 'spirit-giver-move-it',
      take: 'help them',
      task: 'Transfer one real resource to someone who needs it. It has to cost you something. Capture what moved.',
      source: 'Gather Resources Campaign, week 2, Mastering the Game of Allyship, Appendix B',
    },
  };
  const PLACEHOLDER = ' (placeholder words)';
  // The quest mark (Wendell on bqp-givers-build-look-1: "We should have an animation that signals when a NPC has a
  // quest available"): a gold diamond bobs over a giver while that giver has a quest this player has not taken. The
  // map draws it on its own layer; hiding it is local to this player.
  // The return visit (Wendell, bqp-givers-build-look-2, answer A: "Yes, ship it and build the return visit"): a player who
  // holds a quest and comes back may report what happened. Any report counts, including "nothing changed" and "I chose
  // not to" (positions bhq-tried-is-report, bhq-named-endings: no penalty). Reporting sets the quest to 'met'; the
  // spirit then shows as the person the quest reached (the person's layer replaces the spirit's, for this player).
  const showMet = (g) => {
    if (!g.person) return;
    WA.room.hideLayer(g.spirit);
    WA.room.showLayer(g.person);
  };
  for (const [area, g] of Object.entries(GIVERS)) {
    let action = null;
    const state0 = WA.player.state[g.key];
    if (state0 === 'held' || state0 === 'met') WA.room.hideLayer(g.mark);
    if (state0 === 'met') showMet(g);
    WA.room.area.onEnter(area).subscribe(() => {
      const state = WA.player.state[g.key];
      say('bq-giver', `${g.who}${PLACEHOLDER}: ${state === 'met' ? g.met : state === 'held' ? g.back : g.line}`, 14000);
      if (state === 'met') return;
      if (state === 'held') {
        action = WA.ui.displayActionMessage({
          message: `Press SPACE to ${g.report}. “Nothing changed” and “I chose not to” count. Or walk on.`,
          callback: async () => {
            await WA.player.state.saveVariable(g.key, 'met', { persist: true, public: false, scope: 'world' });
            showMet(g);
            say('bq-giver', `${g.who}${PLACEHOLDER}: ${g.met}`, 14000);
          },
        });
        return;
      }
      action = WA.ui.displayActionMessage({
        message: `Press SPACE to ${g.take}. Or walk on: nothing is lost.`,
        callback: async () => {
          await WA.player.state.saveVariable(g.key, 'held', { persist: true, public: false, scope: 'world' });
          WA.room.hideLayer(g.mark);
          say('bq-giver', `${g.task} (${g.source})`, 20000);
        },
      });
    });
    WA.room.area.onLeave(area).subscribe(() => {
      if (action) { action.remove(); action = null; }
      WA.ui.banner.closeBanner().catch(() => {});
    });
  }
});
