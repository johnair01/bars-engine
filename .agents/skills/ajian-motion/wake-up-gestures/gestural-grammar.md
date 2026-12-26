# Gestural grammar: what others have worked out, beside what we hold

Wake Up, 2026-12-24, ticket cmy1szfvl0q0u9o994s36ym23. Nothing here is a proposal to build.

How much of each source was read: the EMOTE paper and the SiGML paper were read whole through a page reader that answers set questions, so a detail the questions did not ask for may be missing. Every other outside source was read as a search extract only.

| Grammar | What it states | What we hold that matches | What it states that ours does not |
|---|---|---|---|
| Gesture phases (Kendon, McNeill, Kita) | A gesture unit runs from rest back to rest. Inside it: preparation, an optional hold before the stroke, the stroke, an optional hold after it, then retraction. Only the stroke must be there. | `toolpose/swing.hoe.json` names its keys idle, raise, hang, strike, bite, pull, rest. `ANIMATOR-LANGUAGE.md` names anticipation, contact, hit-stop and settle. | An Ajian event has a start and a length and one smooth rise and fall. It has no named stroke and no named hold. |
| Behavior Markup Language (BML 1.0, SmartBody) | Seven named points in every gesture: start, ready, stroke_start, stroke, stroke_end, relax, end. A recipe may pin the stroke to a clock time and the system works out when to start. One gesture may time itself from another's point, written `a:relax`. | Ajian events overlap in time. | Ajian times are plain seconds from the start of the clip. No event can refer to another event, and nothing can be pinned by its stroke. |
| HamNoSys and SiGML (sign language avatars) | A posture is a handshape, the hand's orientation and its location; then the movement. Locations are named sites on the body and a grid of the space in front of it. Each avatar supplies where its own sites are, and distances are shares of arm length, so one script plays on any body. Handshapes come from a table per avatar. Arms are solved to reach, kept out of the torso. Manner words (targeted, lax, hard contact, sudden stop) pick the curve. | `bridge.py` already carries one clip onto bodies of different sizes. toolpose keeps arms out of the torso. | Ajian has no named body sites, no handshape beyond one curl number, no palm direction and no contact. The Wake Up of this morning named reach, hand shape and stance; it missed the hand's orientation, the relation between two hands, and manner. |
| EMOTE (Laban Effort and Shape, Chi, Costa, Zhao, Badler 2000) | The form of a move and its quality are kept apart. Form is key poses, with each arm target marked as a goal (pause there) or a via (pass through). Quality is four Effort dials (Space, Weight, Time, Flow) and three Shape dials (spreading or enclosing, rising or sinking, advancing or retreating). The dials change path curve, timing, anticipation, overshoot, wrist bend, arm twist and elbow swing. | `pop.py` lays anticipation, hold, strike, hit-stop and overshoot over a passed swing without solving it again. Ajian's stroke curve has width, skew and recoil as numbers. | We have no named quality dials; ours are tuned per move. |

## What none of the four covers

- Feet, stance and weight. HamNoSys records the hands and assumes the rest. EMOTE's authors say legs are not modelled and Effort is not applied to the torso.
- A tool in the hands.
- Whether any of it reads well in a game. EMOTE's authors say no formal test was done; three trained observers looked at it.

## What this Wake Up did not look at

Labanotation's writing of supports and weight, which is the likely place for a stance grammar. The Thirteen Postures of tai chi as a notation. Fighting-game and dance-game move notations.

## Sources

- https://pages.ucsd.edu/~jhaviland/Publications/DifferentStrokes2ndProof.pdf (extract)
- https://arxiv.org/pdf/1312.4640 (extract)
- https://smartbody.ict.usc.edu/HTML/documentation/SB/Gesture_8552841.html and Timing-BML-Commands_8552820.html (extracts)
- https://www.dfki.de/fileadmin/user_upload/import/5213_kipp_etal2010.pdf (extract)
- https://arxiv.org/pdf/1502.02961 (whole, through a page reader)
- https://www.sign-lang.uni-hamburg.de/lrec/pub/10035.pdf (extract)
- https://www.cis.upenn.edu/~badler/siggraph00/emote.pdf (whole, through a page reader)
- Board: animator-language-for-agents-001; kit toolpose/swing.hoe.json, toolpose/ANIMATOR-LANGUAGE.md; BARs cmy1sn92x, cmy1sxcm
