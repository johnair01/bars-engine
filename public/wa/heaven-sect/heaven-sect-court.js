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
  // The one meeting room. Wendell, 2026-11-30: ONE room for now, bookable, switched on and off by the admin from inside the
  // game. On: the Founder's Hall is booked, its Jitsi room opens for whoever is inside, and its regular features (its NPCs
  // and quests) pause. Off: the hall is an ordinary room. The state lives on bars-engine (WaMeetingRoom); the admin's
  // button below posts the switch with their room token, and the server refuses anyone who is not an admin.
  const MEETING = 'https://bars-engine.vercel.app/api/wa/meeting-room';
  const ROOM = 'founders-hall', HALL = "Founder's Hall";
  const JITSI = 'https://meet.masteringallyship.com/';   // self-hosted on the box; needs the meet. DNS record
  let meeting = { on: false }, inHall = false, shown = false;

  const apply = async (next) => {
    const was = meeting.on;
    meeting = next;
    if (inHall && meeting.on && !shown) {
      shown = true;
      say('fh-meeting', 'The hall is booked' + (meeting.title ? ': ' + meeting.title : '') + '. The room is open in the meeting window.', 8000);
      WA.nav.openCoWebSite(JITSI + meeting.jitsiRoom, true, 'camera; microphone; display-capture; fullscreen', 70, 1, true, true).catch(() => {});
    }
    if (shown && !meeting.on) {
      shown = false;
      WA.nav.closeCoWebSite().catch(() => {});
      if (was && inHall) say('fh-meeting', 'The meeting has ended. The hall is open again.', 6000);
    }
  };
  const poll = () => fetch(MEETING + '?room=' + ROOM, { cache: 'no-store' }).then((r) => r.json()).then((s) => apply(s)).catch(() => {});
  WA.room.area.onEnter(HALL).subscribe(() => { inHall = true; poll(); });
  WA.room.area.onLeave(HALL).subscribe(() => {
    inHall = false;
    if (shown) { shown = false; WA.nav.closeCoWebSite().catch(() => {}); }
  });
  poll();
  setInterval(poll, 20000);

  // Admin only: a button in the action bar books or ends the meeting. WA.player.tags comes from the sign-in (role admin).
  if ((WA.player.tags || []).includes('admin')) {
    WA.ui.actionBar.addButton({
      id: 'meeting-switch',
      label: 'Meeting room: on / off',
      callback: async () => {
        const next = !meeting.on;
        try {
          const r = await fetch(MEETING, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ room: ROOM, on: next, title: next ? 'Admin meeting' : undefined, userRoomToken: WA.player.userRoomToken }),
          });
          const s = await r.json();
          if (!r.ok) throw new Error(s.error || r.status);
          await apply(s);
          say('fh-meeting-admin', next ? 'The hall is booked. Anyone inside joins the meeting.' : 'The meeting is off. The hall is open again.', 5000);
        } catch (e) {
          say('fh-meeting-admin', 'The meeting switch did not save: ' + e.message, 7000);
        }
      },
    });
  }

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
});
