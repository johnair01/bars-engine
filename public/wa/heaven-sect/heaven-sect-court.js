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
  // Resources Campaign, week 2) is a We quest, so a spirit who needs it gives it, at the forest edge. The spirit is
  // one of the cave's elemental spirits (Wood here), not the spirit of a person; it evolves across visits, gas, core,
  // hologram, living creature, ally (Wendell, bqp-return-visit-look-1 and -look-2, 2026-11-30). Quest text is the book's (Mastering the Game of Allyship, Appendix B), quoted unaltered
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
      take: 'take The Forest Walk',
      task: 'Once a day, after a moment where you tried to help, name which daemon was running in you. Just name it. Don’t manage it.',
      source: 'The Forest Walk, Mastering the Game of Allyship, Appendix B',
    },
    'Forest Spirit': {
      key: 'bq_gather-resources-2',
      mark: 'quest-giver-move-it',
      who: 'A Wood spirit at the forest edge',
      line: 'People bring me nice words. I’m a Wood spirit, and I’m out of firewood.',
      back: 'You came back. Tell me what moved, if anything did.',
      take: 'help them',
      task: 'Transfer one real resource to someone who needs it. It has to cost you something. Capture what moved.',
      source: 'Gather Resources Campaign, week 2, Mastering the Game of Allyship, Appendix B',
    },
  };
  const PLACEHOLDER = ' (placeholder words)';
  // The return visit (Wendell, bqp-givers-build-look-2, answer A, 2026-11-30). Back at the giver, the player says what
  // happened, in the book's own terms for it (positions bhq-tried-is-report, bhq-named-endings): "I tried it", "I chose
  // not to", "Nothing changed". All three end the quest the same way and cost nothing: the giver answers each without
  // judging, and the quest mark does not return. Only the player's own word is recorded; nothing checks it.
  // The key holds 'held' until a report, then the ending.
  const ENDINGS = [
    { id: 'tried', label: 'I tried it' },
    { id: 'chose-not', label: 'I chose not to' },
    { id: 'nothing-changed', label: 'Nothing changed' },
  ];
  // Replies are PLACEHOLDERS written by an agent, one per ending, none of them a verdict.
  const REPLY = {
    'Village Teacher': {
      'tried': 'Good. Now you know which one jumps first for you. Come back when another one does.',
      'chose-not': 'That is a real answer. The walk is still here, whenever you want it.',
      'nothing-changed': 'Then you have seen what it looks like when nothing moves. That is something too.',
      done: 'You have walked it once. The forest is wider than one walk.',
    },
    'Forest Spirit': {
      'tried': 'Warmer. I feel myself drawing in.',
      'chose-not': 'You said it straight. I can wait. I am still here, drawing in a little.',
      'nothing-changed': 'Then it did not reach them yet. I am still here, a little denser than before.',
      done: 'I am here. Sit with me, if you like.',
    },
  };
  // The Forest Spirit is a cave spirit, never a person, and it evolves across visits (Wendell, bqp-return-visit-look-2,
  // Change it, 2026-11-30: "Gas to core to hologram to living creature to ally"; the cave's stages, content/ontology-game/
  // cave/spirit-forms.js). Stage 0 is a gas while the quest is held or offered. The first report draws it in to its core
  // (stage 1). After that, each sitting with it (at most one a day) counts on the cave's ladder, so it moves on
  // through hologram (2) and living creature (3) to ally (4). Each stage is a layer on the
  // map; the script shows one per player. Nothing checks or scores the player's word; a visit that is skipped costs nothing.
  const STAGE_LAYER = { 'Forest Spirit': (k) => `spirit-giver-move-it-${k}` };
  const SIT = {
    between: 'You came and sat. I am gathering. Come again.',
    2: 'I am clearer. You can see the shape I will have.',
    3: 'I am alive now. Thank you for sitting with me.',
    4: 'I am with you. Call me when you need wood, or a witness.',
  };
  const today = () => new Date().toISOString().slice(0, 10);
  const settled = (g) => ENDINGS.some((e) => e.id === WA.player.state[g.key]);
  // Stages follow the cave's sitting ladder (Wendell, 2026-10-18; positions sic-unfold-by-sitting, bqp-stages-follow-sitting-ladder):
  // core at 2 sittings, hologram at 4, creature at 6, ally at 8. The report back is sitting 1 and shows the core at once
  // (his B on bqp-return-visit-look-2: gas to core on the first report); each sit after that is one more, once a day.
  const sitsOf = (g) => (settled(g) ? Math.max(1, Number(WA.player.state[g.key + '_sits']) || 1) : 0);
  const stageOf = (g) => { const n = sitsOf(g); return n === 0 ? 0 : Math.min(4, Math.max(1, Math.floor(n / 2))); };
  const showFigure = (area, g) => {
    if (WA.player.state[g.key]) WA.room.hideLayer(g.mark);
    if (!STAGE_LAYER[area]) return;
    const k = stageOf(g);
    for (let i = 0; i <= 4; i++) { if (i === k) WA.room.showLayer(STAGE_LAYER[area](i)); else WA.room.hideLayer(STAGE_LAYER[area](i)); }
  };
  // The quest mark (Wendell on bqp-givers-build-look-1: "We should have an animation that signals when a NPC has a
  // quest available"): a gold diamond bobs over a giver while that giver has a quest this player has not taken. The
  // map draws it on its own layer; hiding it is local to this player.
  for (const [area, g] of Object.entries(GIVERS)) {
    let action = null;
    showFigure(area, g);
    const save1 = (k, v) => WA.player.state.saveVariable(k, v, { persist: true, public: false, scope: 'world' });
    const save = (v) => save1(g.key, v);
    const report = () => {
      WA.ui.openPopup(area, `${g.who}${PLACEHOLDER}: What happened?`, ENDINGS.map((e) => ({
        label: e.label,
        className: 'primary',
        callback: async (popup) => {
          popup.close();
          await save(e.id);
          if (STAGE_LAYER[area]) await save1(g.key + '_sits', 1);
          showFigure(area, g);
          say('bq-giver', `${g.who}${PLACEHOLDER}: ${REPLY[area][e.id]}`, 16000);
        },
      })));
    };
    WA.room.area.onEnter(area).subscribe(() => {
      const state = WA.player.state[g.key];
      const held = state === 'held';
      const line = held ? g.back : settled(g) ? REPLY[area].done : g.line;
      say('bq-giver', `${g.who}${PLACEHOLDER}: ${line}`, 14000);
      if (settled(g)) {
        // A settled spirit can be sat with, once a day, until it is an ally.
        if (!STAGE_LAYER[area] || stageOf(g) >= 4) return;
        action = WA.ui.displayActionMessage({
          message: 'Press SPACE to sit with the spirit. Or walk on: nothing is lost.',
          callback: async () => {
            if (WA.player.state[g.key + '_sat'] === today()) { say('bq-giver', `${g.who}${PLACEHOLDER}: I am resting. Come back another day.`, 8000); return; }
            const before = stageOf(g);
            await save1(g.key + '_sits', sitsOf(g) + 1); await save1(g.key + '_sat', today());
            showFigure(area, g);
            const now = stageOf(g);
            say('bq-giver', `${g.who}${PLACEHOLDER}: ${now > before ? SIT[now] : SIT.between}`, 14000);
          },
        });
        return;
      }
      action = WA.ui.displayActionMessage({
        message: held ? `Press SPACE to tell them what happened. Or walk on: nothing is lost.` : `Press SPACE to ${g.take}. Or walk on: nothing is lost.`,
        callback: async () => {
          if (held) { report(); return; }
          await save('held');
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
