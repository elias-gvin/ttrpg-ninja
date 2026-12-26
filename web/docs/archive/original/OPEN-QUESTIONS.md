# Open questions — web tool

**Status:** collected 2026-12-16 from PRD.md, UI.md and the design sessions so the GM can go through them one by one. Each entry says what is open, where it comes from, and **Claude's recommendation** (not a decision). When one is answered, record the decision and the **reason** in PRD.md or UI.md, and delete it here.

## A. From today's UI work (most recent first)

1. **Game files used in a session: link or copy?** (PRD §5.10) A board or note taken from the game's files into a session: a *link* (edit once, every session sees it) or a *copy* (the session keeps its own version). *Recommendation:* link by default, with "Make a session copy" for the exceptions (for example the map after the building burned).
2. **Logging on by default?** (PRD §5.10, §7.6a) The GM said everything should be logged for exact replay, then "if specified in settings… dunno". *Recommendation:* on by default in game settings, with a per-session switch (session zero, a test call). A log only helps if it was running before anyone thought to turn it on.
3. **Board and screen side by side: keep or drop?** (PRD §7.13a, UI.md §3b item 1) Decided on 2026-12-15, but the new single "Players see" drop-down shows one thing at a time. *Recommendation:* drop it for the first version; add "Board + Screen" to the drop-down later if it is missed.
4. **Music the app plays itself.** (PRD §7.8, UI.md §3b item 13) Proposed: a "Game music" source with a playlist per session and "When it ends: Loop / Stop / Next" per track, next to the existing browser-tab capture. Is this what the GM meant? Crossfade between tracks?
5. **Preparing a board privately during play.** (UI.md §3b item 1) With one drop-down and no tab bar, the stage always shows what players see. Is preparing on the cockpit screen (3c) enough, or is a "preview" needed on the table screen?
6. **GM table screen: 3b, 3d or 3e?** The GM chose 3e (drop-down on the stage, music in the top bar, same rail as players). Confirm, so 3b and 3d can be marked superseded.
7. **Split panel and pop-out windows for players** (UI.md §2e, board 2e): accept as drawn (split in two, pop out to a window, no free docking)?
8. **Note kinds.** (PRD §5.10) GM note, player note, handout… "or something". What is the full list?
9. **Logging private player-to-player messages.** (PRD §7.6a) They travel directly between players; logging them means the sender's page also sends a copy to the GM page, so their privacy is a promise of the UI, not encryption. Acceptable? Should players be told that everything is logged? *Recommendation:* yes, show a small "This session is logged" note when joining.
10. **What "replay" means.** (PRD §7.6a) Reading the log, or a player that plays the session back in time (board, chat, music)?
11. **Returning player skips the join screen?** (UI.md §1) A single "Join" banner over the table instead of the full form.
12. **Player-page v2 as a whole** (UI.md §2c, boards 2b–2d): accept as the new player page, replacing board 2?

## B. Older open questions (PRD §12)

13. Launcher, web tool, or both in the long run.
14. **Build stack:** plain ES modules or a small bundler (Vite). Excalidraw brings React either way. *Leaning:* plain modules first.
15. Where the site is hosted (local, GitHub Pages, own domain).
16. Where the art lives and how players' browsers reach it (images now also live in game files, §5.10).
17. ~~Whether players may draw on the board~~ — **probably answered** 2026-12-16: a "✎ players" checkbox per board (UI.md §3b item 11). Confirm and close.
18. Whether notes can be edited in the app (§7.11); the player-notes model in UI.md §2c already assumes players edit their own notes.
19. Whether the GM's Obsidian notes panel is in the first version (§5.5).
20. Which Obsidian-syntax renderer, after testing on the real notes (§5.6).
21. Whether Stage stays a separate mode (§7.4); the "Players see" drop-down may replace it.
22. Voice effects: EasyEffects, a local helper, a URL scheme, an in-browser panel, or a mix (§7.9).
23. Which LLM and transcription setup, if any (§7.12).
24. ~~What a session is~~ — **partly answered** 2026-12-16: games have settings, files and sessions; sessions have a title, boards, notes, a playlist and a log (§5.10). Still open: items 1, 2 and 8 above.
25. Where games, sessions and settings are stored: browser, a folder on disk, or the vault (§5.10). *Leaning:* a folder on disk.
26. Best way to get separate per-person recordings in OBS (§7.10).
27. Whether plugins exist from the first slice (§5.9). *Leaning:* yes.
28. Players' own volume levels: browser only, or also saved in the game per player (§5.10)?
29. Simultaneous edits of one sheet: last save wins with a notice? (§7.11a)
30. Handouts to one player (§7.16): now covered by "notes from the GM" (UI.md §2c); confirm and close.

## C. Gaps found in review (PRD §12), not yet designed

31. Revoking one player's link without changing the room for everyone.
32. Reconnect and error experience (GM drops, weak links, blocked camera or mic).
33. Version mismatch between pages during a session (protocol version, warn or reload).
34. Testing plan for six people plus OBS without six people.
35. Backups of the game folder without leaking passwords.
36. Phones and tablets: can players join, and what the page looks like.
37. Acceptance criteria for the first slice.

## D. Claude's simplification review (2026-12-16) — the GM likes these but is still thinking

Proposed cuts and changes after a pass over all player and GM boards. Not decided; each needs a yes or no from the GM.

**Simplify or drop**

38. **One music source in the first version: "Game music" only** (the app's own player: loop / stop / next, any browser). Tab capture later. *Why:* two sources mean two code paths and two menus; tab capture needs Chromium and the share picker every session, while the app's own player is the only way to get loop / next (PRD §7.8). Note: this would reverse the 2026-12-15 decision to start with tab capture.
39. **No "session copy" of game files:** sessions only link to game files; for a variant, duplicate the file in the game files. *Why:* one rule instead of two (answers item 1 the simple way).
40. **Drop `/gmr`;** a roll goes wherever the "To" chip points (Everyone = open roll, GM = roll only the GM sees); keep `/br` for blind rolls. *Why:* `/gmr` and `/br` are too close and confusing; the "To" chip already exists for messages.
41. **Drop the 🔒 locked level;** only the "✎ players" checkbox per board. *Why:* Excalidraw can lock single elements, which covers "don't touch my finished map"; one control instead of three levels.
42. **Drop "Share with GM" per player note;** player notes stay private, the character sheet is always visible to the GM. *Why:* one switch fewer to explain; the sheet is the note the GM actually needs.
43. **Postpone the split panel and pop-out windows (UI.md §2e)** and per-player chat-off (PRD §7.1). *Why:* nice to have, not needed to play; fewer things in the first version.
44. **Log now, replay later:** record everything from day one, no replay player in the first version. *Why:* the log is cheap and cannot be recreated afterwards; a replay player is a project of its own.

**Do differently**

45. **Drop "Bring everyone to my view".** *Why:* following the GM is already the default and each player has "Back to GM view"; the button would rarely be needed.
46. **Clean up the mockup canvas:** mark boards 2, 3, 3b and 3d as superseded by 2b–2d and 3e. *Why:* so it is clear which design is current.

**Keep as is (no change proposed):** the rail (Chat, Notes, Settings) on both sides, the "Players see" drop-down, tile ⋮ menus, the two-level top bar, the cockpit / table switch, image tabs, the join screen.

## E. Proposals from the 2026-12-16 late session (not decided)

47. **Table layouts: three, chosen automatically by what's shown** (would replace board "Common · 6"). (1) **Stage + strip**, the default whenever something is shown; (2) **Grid** when "Players see" is Nothing; (3) **Spotlight**, toggled from a tile's ⋮ menu. Drop side-by-side and a separate layout picker. Players get one Settings choice: "Follow the GM" (default) or "Always grid". *Why:* the GM already decides what's shown, so the layout can follow from that and nobody has to manage it; three layouts cover every real case. **GM vs player:** the same layouts, switching together, so the GM always knows what the table sees. Two differences: when Nothing is shown the GM keeps the stage with smaller faces instead of a full grid (their work surface shouldn't vanish), and the GM has no "Always grid" option (they have the cockpit/table switch and the 👁 ⧉ player view instead).
48. **Settings in one place** (board 3f). The gear lives only in the side rail; the gear in the bottom bar is removed. Mic and Camera get a small ▾ for quick device switching. Rule: what affects only you (devices, volumes, quality, name, avatar) is in the rail Settings panel; what affects the whole game (password, players, plugins, logging, sheet template) is in Game settings in the GM cockpit, reached by one "Game settings →" link at the bottom of the panel. Players see the same panel without that link. *Why:* the user disliked settings being in two places; "wrong microphone" is the only setting people change mid-game, so it gets a shortcut instead of a second settings button; one home per setting means nothing to keep in sync.
49. **Share mode in the bottom bar, board picker on the stage** (board 3g, the user's idea). A bottom-bar button picks the mode: Board / Share screen / Nothing. It uses the standard share-screen icon (screen with an up arrow), amber while something is shown. Which board or image is shown stays in the "Players see" picker on the stage, which now lists boards and images only, with the "players can draw" checkbox per board. Images count as Board mode. *Why:* switching the map or a handout is frequent and belongs next to the board (user); switching between board and screen share is rare, so it can live in the bottom bar where video-call users look for "share". One control per decision, so there's no duplication (this fixes the earlier "share button plus drop-down" contradiction).
50. **Session timer** (requested by the user, 2026-12-16; drawn on 2b and 3g). "⏱ 2:14:07" at the bottom right of the bottom bar, counting from "Start this session"; drawn for both the GM and players. Still open: whether players see it too (Claude: yes), and whether the GM gets a reminder at a chosen time ("wrap up at 3 h"; Claude: later, if wanted). *Why bottom right* (the user's idea; first drawn in the top bar): that is where people expect a clock (taskbar, Meet), the spot was empty on both sides, and it keeps the top bar calm. The session log already records start and end, so the timer costs nothing. **Decided (user):** the timer does not pause, not even for a called break; it is a plain clock, and the log shows how long breaks were.
51. **☕ Away button** (the user's idea, 2026-12-16; drawn on 2b and 3g). A round button next to Mic and Camera, for players and the GM. One click mutes the mic, turns the camera off, and shows "☕ Away" on your tile (no minutes counter, decided by the user for the same reason as no break timers), plus a quiet chat line ("Petro stepped away"). One click back restores the mic and camera as they were. The GM's button has a ▾ with **"🔔 Break's over: call everyone back"**, which posts a message in the group chat and plays a sound for everyone. **Decided (user): no break timers or countdowns.** *Why:* people step away all the time, and today the only signal is a silent tile. Breaks are agreed by voice and nobody knows how long they will take, so a countdown would be wrong; what's actually missing is a way to get everyone's attention back, and a sound reaches people who walked away from the screen. **Decided (user):** when the GM comes back from Away, the app offers "Call everyone back?" as a one-click prompt. *Why:* the GM coming back is exactly the moment the break ends, so the prompt saves a trip to the ▾ menu. **Decided (user): while you are away, all sounds and notifications are off (voices, music, chat pings) EXCEPT the GM's 🔔 bell.** *Why:* calm while you are away, and the bell is the one signal that matters, so it alone gets through. The screen itself stays as is, with a slim "☕ You're away · I'm back" bar at the top (Claude's suggestion), so you see what happened and don't forget you are muted. **Decided (user): "🔔 Ring" in an away player's tile ⋮ menu**, so the GM can call back one person without ringing everyone. **Decided (user): one Away mode, "zone out":** mic and camera off, screen dimmed, all sound and notifications off except the bell, chat still readable and writable. No menu of modes. *Why:* "just mute me" is already the Mic and Camera buttons, so a second Away mode would duplicate them; one click, no choice to make. (The user first suggested two modes; this replaces the slim "You're away" bar idea with the dimmed screen.)

## F. Reading list for the user

52. **Read before deciding video quality** (the user asked to be reminded, 2026-12-16). Context: in VDO.Ninja the *viewer* sets a receive budget that is split across visible videos, a director can set it for the room, and a sender can cap it; **For now (user, 2026-12-16):** only the GM sets "Room video quality" (Auto / Low / Balanced / High) in Game settings; players have no quality setting and their video adapts on its own. *Why:* simplest, and it matches VDO.Ninja, where the director sets the room budget. Revisit after reading; a player "my connection is weak" switch could come later.
    - https://docs.vdo.ninja/guides/video-bitrate-in-rooms
    - https://docs.vdo.ninja/guides/video-bitrate-for-push-view-links
    - https://docs.vdo.ninja/guides/room-only-mobile-bitrate-tiers
    - https://docs.vdo.ninja/guides/irl-streaming-stability
    - https://docs.vdo.ninja/guides/low-bandwidth-video-and-connection-profiles
    - https://docs.vdo.ninja/guides/how-do-i-control-bitrate-quality
    - https://docs.vdo.ninja/viewers-settings/totalroombitrate
    - https://docs.vdo.ninja/advanced-settings/video-bitrate-parameters/roombitrate

## G. The GM's ideas and worries of 2026-12-17: growing complexity and inconsistency (to discuss, nothing decided)

Saved as said, so the discussion can start from the GM's own words. Nothing in this section is a decision. Claude's notes are marked as such.

### New ideas

53. **Audio files as game files.** The GM adds files of several kinds to a game: music tracks, `.excalidraw` boards, images, `.md` notes. Audio tracks can be played by the app itself, "as an alternative for sharing the YouTube Music tab". The bar at the top then shows the file name and a thumbnail. *Why (GM):* an own player knows what it is playing, so the title is reliable; a shared tab does not say. *Relates to:* the app's own music player (proposed 2026-12-16, not confirmed), v1.2 music from a tab, item 38 "one music source".
54. **Community plugins for LLM support and for voice changing**, for the GM and for players. Example (GM): "add reverb for all players to simulate some dungeon". "Many additional features would be implemented through similar plugins." *Relates to:* the three tiers in PRD §5.11 (core, core plugins, community plugins). *Claude's note:* a voice effect has to sit between the microphone and what is sent, so a plugin needs a hook into the audio path of each page; a room-wide effect ("reverb for everyone") is an instruction from the GM's page that each page applies to its own microphone, or to what it plays.

### Worries

55. **"Too many moving parts, and inconsistently."** GM: "It seems to me like growing complexity and inconsistency."
    - *Visuals:* "we have screen sharing for table visuals and image sharing for visuals and excalidraw sharing for visuals". Several ways to show something to the players, "and they are not unified".
    - *Music:* "for music we have chrome tab sharing for audio and player for local music. And none of this is consistent."
    - *The GM's sketch of something more consistent:* "if we could just pick a source for audio-play (independent of whether it is a player on the machine or a chrome tab) and play, that would be more consistent." *The GM's own doubt about it:* "in this scenario I don't know how to reliably parse song names. So, not sure that I can use it." The same goes for the central table: one way to pick what the players see, whatever the source.
56. **Notes and character sheets.** GM: "Simple feature: make people look at their character sheets AND/OR allow them to make their own notes, turns into a nightmare." *Relates to:* PRD §7.11a (sheets), Notes in the rail (UI.md §2c), items 38 to 46.
57. **Sessions with their own settings: close to abandoning.** GM: "it brings less value than complexity (suddenly you need session management and separate file storage for each session. Which is not a problem. But what if you want to share multiple resources between sessions... and so on)." *State today:* sessions were already cut from v1 (2026-12-16); a "session" in the app is only one opening of the table, with its own log file. This worry is about not bringing them back later.
58. **Overall:** "I don't know what to do with all of this. Please save all my concerns and thoughts. And maybe we can discuss later."

59. **Simple, yet flexible and extensible; and doubts about plugins as the answer** (GM, 2026-12-17, a few minutes later). "I want to keep everything simple, yet flexible and extensible (plugins can help with this). But I am not sure that plugins can solve everything. And they bring another type of complexity and fragility to the system."
    - Open questions the GM raised: "How do you install, manage, share those plugins? Should players have plugins, or only GMs?"
    - "I'd like to have a minimal working core, working very well. And all those complexities I explained are complexities of core functionality." So moving things into plugins does not make them go away: what players see, what they hear, notes and sheets are core, and the core itself has to be made simple.
    - *Relates to:* PRD §5.9 (plugins, GM toggles each one), §5.11 (three tiers; "how community plugins are added and how far they are trusted" is still open there).

60. **Which settings are profile settings and which are game settings?** (GM, 2026-12-17 evening.) "Which settings should be profile settings and which game settings. How should they be grouped? For example, in the GM's case: name and avatar could be different from game to game. But should the colour theme be game specific? It is just appearance preferences? Workspace should be definitely global/profile. And how to align all this with player settings? So settings for master and player be similar mostly? I dunno."
    - *Fixed points the GM gave:* name and avatar may differ per game; the workspace is global.
    - *Claude's proposal (not decided):* one rule, "a setting belongs to the thing it describes", which gives four groups. (1) **This device**, per browser, the same for GM and players, never per game: camera, microphone, speakers, per-person volumes, colour theme, chat width, layout taste. (2) **Me in this game**, the same for GM and players, per game: name and picture. (3) **The game**, GM only: players and links, room video quality, the log. (4) **The workspace**, GM only, global: the folder with all games. So the GM is a player with two extra groups: one Settings panel in the rail that looks the same for everyone (groups 1 and 2), and the Game settings page (groups 3 and 4) that only the GM has. *Why:* it answers "is the theme per game" (no, it is about the person's eyes and machine), it matches where the app already stores each thing (browser, link or game file, workspace), and it keeps the GM's and players' screens alike, which the GM asked for on 2026-12-17. *When:* M4, where the Settings panel is built.
    - **GM, 22:11, on group 2 ("Me in this game": name and picture, the same for everyone, separate per game):** "Ага. Ноуты игрока тоже туда же пойдут. До ноутов мы... наверное, ещё доберёмся." So the GM agrees with group 2, and adds that **a player's notes belong there too**: per person, per game. Notes themselves come later ("we will probably get to notes"). *Open:* where a player's notes are stored (on the GM's side in the game's folder, or in the player's browser). The other three groups have not been confirmed one by one yet; the theme part is settled under item 64.
    - **Decided by the GM, 22:12** (asked "does the split into four groups suit you, do we fix it?"): "темка привязывается к устройству — то, как ты написал с четырьмя группами. Но если ГМ энфорсит какую-то темку (стандартную или свою кастомную), то у игрока будет «загреена» возможность сменить тему." So:
      1. **The four groups are accepted** as written above (this device / me in this game / the game / the workspace).
      2. **The theme is a setting of the device** (group 1): each person picks their own look on their own machine.
      3. **The GM can enforce a theme for a game**, either one of the standard themes or the GM's own custom one. While it is enforced, **the player's theme switch is greyed out**; the player sees the game's theme and cannot change it.
      4. **Without enforcement the player's own device theme applies.** The game's theme is not switched on by default for players (this replaces the earlier suggestion that it would be the default with a way back).
    - *Why this shape:* by default the look is the person's own business (their eyes, their screen); the GM overrides it only on purpose, when the look is part of the game. The greyed-out switch, instead of a hidden one, tells the player that a choice exists and why it is not available right now. One rule, one exception, and the exception is visible: that fits item 61.
    - *What it changes in item 64:* the enforce control is no longer open; "custom theme" and "enforce" are two separate things (the GM may enforce a standard theme without making a custom one).

61. **Design principle: consistency and idempotency** (GM, 2026-12-17 20:21, asked to have it recorded "so you could reason from the first principles"). The GM values consistency and idempotency "because such systems are easier to learn for users, plus less cognitive load to use. And yes, usually more elegant."
    - *How to use it:* this is a principle, not an open question. A design choice should be argued from it: does the new thing work the way the things beside it already work, and does doing the same action twice leave the same result? If a feature needs its own special way of working, that is a cost to be named, not a detail.
    - *Claude's reading of "idempotent" for this app (to confirm):* picking a source that is already picked changes nothing; pressing Start on a running session goes to it and does not start a second one; a link opened twice is the same person, not two.
62. **Visuals, from the discussion of item 55 (not decided).** GM, 20:09: "I usually solve 2 visuals by throwing stuff on an excalidraw board and sharing the screen (old approach)." So in the GM's own practice images are not a separate kind of thing: they live on the board. The "what players see" slot could then have just two kinds of source: the board (with images on it), or a screen or tab share. *Why this helps:* it removes "image" as a third way of showing something, which was one of the three the GM listed as inconsistent.
63. **Music titles, from the same discussion (not decided).** GM, 20:09: "Can't I parse?" and 20:12: "Could this GM website connect to it somehow?" A web page cannot read another tab's title, so the page alone cannot know what a shared tab is playing. Ways to get the title anyway:
    - a browser extension that reads the tab and tells the page;
    - a small optional "now playing" helper running on the GM's machine, which asks the operating system what is playing (Linux MPRIS, macOS Now Playing, Windows SMTC) and which the GM's page reaches over a WebSocket on localhost; without the helper the bar simply says "Music from a tab";
    - reading the title off the tab's picture (OCR).
    - *Answer to the GM's question:* yes, the GM's page can connect to such a helper, as an optional companion. *Costs to weigh against the principle in item 61:* each of these is a second moving part to install and keep working, and the helper differs per operating system. Nothing is chosen.

### Claude's notes for that discussion (not decisions)

- The two worries in item 55 have the same shape: several **sources** behind one **slot**. The table has one "what players see" slot and one "what players hear as music" slot. A consistent design is one picker per slot, with each kind of source (a screen or tab, an image, a board; a tab's sound, an audio file) as an entry in that picker. The "Players see" drop-down of board 3e was already this idea for visuals.
- Song names: only the app's own player knows the title for certain (it is the file name or the file's tags). For a shared tab the page cannot read the title; the options are a typed title, the tab's video frame, or no title. So "one audio slot, two kinds of source, the title shown when the source can give one" is consistent without needing to parse anything.
- What is built so far (M1 to M3) has exactly one way to do each thing, and v1 keeps it so: one visual source (screen share, M4) and no music. The inconsistency lives in the later feature list, so there is time to settle it before any of it is built.
- The approach of 2026-12-16 still fits: keep the list, build a clean core, add one feature at a time, each with its own design pass. A rule that could be added to it: a new feature must go into an existing slot or picker, or wait.

## H. The GM's voice notes of 2026-12-17, 21:07 to 21:31 (ideas, nothing decided)

Spoken in Russian and transcribed by the phone, so a few words came out garbled; the reading used here is given in brackets. Each idea is followed by how it sits with the principle of item 61 (consistency, idempotency). Those remarks are Claude's.

64. **A custom theme per game that players cannot change** (21:07: "возможность сделать кастомную темку для конкретной игры, и игроки не будут иметь возможность её сменить"). *Why (as Claude understands it, to confirm):* the look is part of the game's mood, like the music, so the GM sets it for the table. *Against item 60:* there the theme was proposed as a per-device taste. Both can hold if they are two different things: the **game's theme** (GM, group "The game") and each person's **readability settings** (text size, contrast) on their own device. To settle together with item 60.
    - **Decided by the GM, 22:10:** "да, у ГМ-а будет опция сделать кастомную темку; и будет опция заэнформить темку для всех игроков (через галочку?)". So: (1) the GM **can** make a custom theme for a game; it is a setting of the game. (2) There is an option to **enforce** it for all players, probably a checkbox (the GM put a question mark on the checkbox, so the control itself is open). *What follows:* without the checkbox a player may keep their own look; with it, everyone at that table sees the game's theme. *Why (from the earlier voice note and this one):* the look is part of the game's mood and the GM wants to be able to set it for the table, but not force it by default. *How it sits with item 60:* "theme" splits in two: the game's theme lives in group 3 (the game), a player's own taste stays in group 1 (this device), and the enforce checkbox says which one wins. The four-group split itself is still waiting for the GM's yes.
65. **Separate links per stream, for OBS** (21:07: "отдельные линки для видео стримов каждого игрока; у ГМ будет несколько линков: на аудио, на шаринг [screen share] и на себя"). One link per player's video; for the GM, separate links for the music or audio, for the screen share, and for the GM's own camera. *Why:* to place each source freely in an OBS scene. *Relates to:* "per-person OBS streams" in V1-SCOPE "Out for now"; M5 (OBS link). *Against item 61:* consistent if every stream at the table simply has a link of the same shape, with no special cases for the GM.
66. **Two modes for the OBS link** (21:07: "пошарить просто видео-стримы и аудио, или пошарить вообще всё, что видят игроки, то есть броски кубов, чат и прочее"; the phone wrote "ВДО", read as the VDO/OBS watch link). Either only the video and audio streams, or everything the players see, including dice rolls and chat. *Relates to:* M5; the spectator page already is "everything players see, watch-only", so the second mode is that page and only the first is new.
67. **What the GM shows: "Share screen" or "Open table"** (21:07). "Open table" then offers: open the game's Excalidraw board ("открыть Excalidraw", transcribed as "сказидрон"); if the game has no board files yet, create a new one; or open an image, where the last 3 or 4 opened images are shown, then "…" to pick any file from the computer. *Relates to:* item 62 (the GM's habit: things go on the board, or the screen is shared), item 55 (too many ways to show something), the Excalidraw board cut from v1 on 2026-12-16. *Against item 61:* this is the "one slot, one picker" shape: one button, a short list of sources. The open point is whether "image" stays its own entry (as said here) or lives on the board (as in item 62); the two notes differ and the GM has not chosen.
68. **Richer chat** (21:19: "в чат отправлять картинки, которые разворачиваются на полную, если по ним кликнуть, гифки, ссылки и, может быть, небольшие файлы"). Pictures that open full size on a click, GIFs, links, maybe small files. *State today:* links are clickable; nothing else. *Notes:* everything in the chat passes through the GM's page and into the log, so pictures and files need a size limit and a place in the game's folder; they would be sent in pieces over the data channel.
69. **A checkbox in Game settings: save the full log of the game or not** (21:20: "галочка: сохранять ли все логи игры: все переписки, все броски, кто когда зашёл, кто когда ушёл, типа на чай, и так далее"). *This changes an earlier decision:* on 2026-12-15 the GM decided that everything is logged (PRD §7.6a); on 2026-12-16 the GM was already unsure and a per-game switch with a per-session override was proposed (PRD §5.10). This note settles the direction: a switch, per game. **The default, said by the GM a little later (21:38): "it is checked by default".** So logging everything stays the rule of 2026-12-15, and the GM can opt out for a game. *Why on by default (Claude's reasoning, matching the GM's choice):* a log can only help if it exists before someone needs it. *Built today:* the log is always on; joins and leaves are recorded, "away for tea" is not (Away is a v1.1 feature). Note that the chat after a reload of the GM's page is read back from the log, so with the log off a reload would lose the chat unless it is kept another way.
70. **Security of the build tools** (21:30: "мне очень не нравится, что это NPM, и там много похаканных пакетов. Может быть перейти на Bun [transcribed "бан"]. Я знаю, что это не спасёт от уязвимости, но всё же"). The GM dislikes depending on npm because of compromised packages, and thinks of moving to Bun, knowing it does not remove the risk. *Facts:* Bun installs the same packages from the same registry, so the supply-chain risk is the same; what does reduce it: few dependencies (today 4 at run time: the VDO.Ninja SDK, React, React DOM, the dice library, which itself pulls in mathjs), exact pinned versions with the lock file committed, install scripts turned off (`npm ci --ignore-scripts`), and reading what an update changes before taking it. Bun does skip dependencies' install scripts by default, which is one real gain. Not decided.
71. **"Move to TypeScript"** (21:31: "и перейти на TypeScript — это такие чисто технические решения"). *State today:* the app is already written in TypeScript (React, Vite); only the test scripts in `test/*.mjs` are plain JavaScript. Possibly the GM meant those, or did not know. To ask.
72. **Dig into the implementation after a stable version** (21:31: "надо будет ещё покопаться в самой имплементации после того, как плюс-минус дойду до стабильной версии"). The GM wants to review the code and the technical choices (items 70, 71) once the app is more or less stable, not now.

## I. Decided on 2026-12-17, 22:05: the board is the only way to show pictures (no separate image mode)

73. **Decision (GM):** "ok. Let's go for board only mode. If something, add images later." It answers the GM's own question a moment earlier: "you are suggesting showing only Excalidraw, without an image option?"
    - **What it means.** "What players see" has two kinds of source: **the board** (Excalidraw) or **a screen or tab share**. There is no third, separate "image" mode.
    - **How a picture is shown then** (the proposal the GM agreed to; details can still move when it is drawn): the GM picks a picture from the recent ones, or "…" for any file, and the app puts it onto the board, fitted to the view. So the short list of recent images from item 67 stays; what changes is where the picture lands.
    - **Why:**
      1. *Consistency (item 61).* One fewer way of showing something. "Image" was one of the three visual methods the GM named as ununified in item 55.
      2. *It is how the GM already works* (item 62): "I usually solve 2 visuals by throwing stuff on an Excalidraw board and sharing the screen."
      3. *Nothing is lost.* On the board a picture can be drawn on, pointed at, and put next to other pictures, which a bare image view could not do.
      4. *It can be undone cheaply.* A separate image mode can be added later if it is missed (GM: "if something, add images later").
    - **What this settles:** item 62; the image part of item 67 (item 67's "Share screen or Open table" stays as the shape of the picker); the "image" entry of the older "Players see" drop-down (Board / Image / Screen / Nothing, board 3e).
    - **What it does not change:** v1 still has no built-in board; the GM shares a screen or tab (decided 2026-12-16, V1-SCOPE). This decision is about how the board comes back after v1.
    - **Still open:** the settings groups (item 60), and everything else in sections G and H not marked as decided.

## J. One more idea of 2026-12-17, 22:08: a layout that adapts to the free space (to record, not decided)

74. **Adaptive layout** (GM, partly in Russian; "just to record", and "надо будет подумать над этим лучше": it needs more thought).
    - **The main idea:** "player screens should be adapted to the free space on screen." "Главная идея, чтобы экран мог адаптироваться": the main thing is that the screen can adapt.
    - **Example the GM gave:** "если я чат растянул сильно, то центральный борд уменьшается, а фотки игроков перемещаются. Так, чтобы всех всегда было видно": if the chat is stretched wide, the central board gets smaller and the players' tiles move, so that everyone is always visible.
    - **Different screens:** "должна быть адаптация под разные экраны": it must adapt to different screen sizes.
    - **Layout options the GM listed:** faces to the left of the board; faces above the board; a grid; the person speaking always in a big window and the others small ("и что-то такое").
    - **Where it leads:** "это потом дальше перетекает в идею мобильного вью. Хотя с ним сложнее": this flows on into the idea of a mobile view, though that one is harder. See V1-SCOPE "Noted for later" (phone layout for players).
    - *Why (from the GM's words):* nobody at the table should drop out of sight because a panel was resized or the screen is small.
    - *Relates to:* PRD §7.13a (switchable table layouts), item 47 (layouts), M4 (layout and settings panel), the resizable chat built on 2026-12-17, the speaking outline of v1.1 (the "speaker big" option needs to know who speaks).
    - *Against item 61 (Claude's remark):* one rule, "the tiles always fit the space that is left", applied everywhere (chat wide or narrow, big screen or phone), is more consistent than a separate layout per situation; the listed options then are only where the tiles sit relative to the board, not different behaviours.

## K. Decided on 2026-12-17, 22:37: music comes from one "music device", titles through MPRIS, a tab as fallback

75. **Decision (GM).** Asked whether the three music sources discussed (the app's own file player, a shared Chrome tab, an input device) can be unified "через этот самый MPRIS" (through MPRIS), the GM accepted the proposal that came back with "оке, го, и вкладку, как фоллбек" (ok, go, and the tab as a fallback).
    - **What it means, for "what players hear as music":**
      1. **The app does not play music itself.** The GM plays music in whatever player they like: VLC for their own files, Spotify, YouTube Music in Chrome.
      2. **Sound: one input.** The GM routes that player to a virtual audio device, a PipeWire sink (for example "TTRPG Music"), and the app takes that device as its one music input and sends it to the players. Setting up the sink is a one-time step that could be automated, for example by the launcher.
      3. **Title, artist and cover: MPRIS.** A small optional helper on the GM's machine reads what is playing through MPRIS (the standard Linux players speak) and the GM's page reaches it over a WebSocket on localhost. The bar at the top then shows the title and cover for any player.
      4. **Controls come with it.** MPRIS can also play, pause and skip, so the GM's page can offer those buttons for any player.
      5. **Fallback: a shared Chrome tab,** which needs nothing installed (for a GM on a machine without the helper). The title is then typed, or the bar just says "Music from a tab".
      6. **Linux first.** macOS and Windows have their own equivalents (Now Playing, SMTC) and come later; until then those machines use the tab.
    - **Why:**
      1. *Consistency (item 61).* One path instead of three: one input for the sound, one source for the title, the same for every player program. This is the "just pick a source for audio, whatever it is" the GM sketched in item 55.
      2. *It answers the GM's own doubt* from item 55 ("I don't know how to reliably parse song names"): nothing is parsed; the player program itself reports the title.
      3. *MPRIS is common to Linux players:* VLC, Spotify, Chrome and others expose it. YouTube Music has no official Linux app, but Chrome or its installed web app and th-ch/youtube-music expose MPRIS.
      4. *Don't reinvent the wheel* (principle of 2026-12-13): playing local files well is what VLC already does.
      5. *A plain input device alone carries no title*, which is why the helper is there; it stays optional so the app still works without it.
    - **What it drops:** the app's own file player (item 53's "audio tracks as game files that the app plays", and the "music the app plays itself" proposal of 2026-12-16). Files on disk are simply played in VLC.
    - **What it settles:** item 63 (how to get titles), the music half of item 55, item 38 ("one music source").
    - **Costs, accepted:** a helper to install and a sink to set up once; Linux only at first.
    - **Not changed:** this is documentation only. Music is still v1.2 in the plan (after v1 and v1.1), and v1.2 as written in V1-SCOPE ("music from a browser tab") becomes the fallback path; V1-SCOPE and DEV-PLAN M7 need rewriting to match when v1.2 is planned in detail.
    - **To verify before building** (Claude's notes): that a page can pick the PipeWire sink's monitor as an input in Chromium without echo processing spoiling the music; that a page served over HTTPS may open a WebSocket to localhost in current browsers; which MPRIS fields each player really fills (cover art differs).

## L. Decided for now on 2026-12-17, 22:39: a session has no settings or files of its own

76. **Decision (GM), "for now":** "да, го таким макаром пока" (yes, let's go this way for now), in answer to this proposal:
    - **The game is the only place for settings and files:** boards, pictures, players, theme.
    - **A session is just one evening:** a start and an end, a log, and maybe a title for the evening (for example "Chapter 3: The Crypt"). It has no settings and no files of its own.
    - **A different set of settings?** Make another game, possibly as a copy of an existing one.
    - **Why:**
      1. *The GM's own weighing* (item 57): sessions with their own settings bring "less value than complexity (suddenly you need session management and separate file storage for each session ... what if you want to share multiple resources between sessions)".
      2. *Consistency (item 61):* one place to look for any setting or file, instead of "is this in the game or in the session".
      3. *Nothing to change:* the app already works this way. A session in the code is one opening of the table with its own log file.
    - **What it settles:** item 57; the open "Session" block of PRD §5.10 (sessions with their own board files and settings); the per-session override of the log switch proposed in PRD §5.10 goes away with it, so item 69's checkbox is per game only.
    - **"For now":** the GM left the door open. If per-evening material is missed later, the first thing to try is the evening's title and the log, not per-session storage.
    - **Not built and not decided:** the evening's title ("maybe"); copying a game.

## M. The GM's model for notes and files, 2026-12-17, 22:48 (decided in outline: "чёт такое", something like this)

77. **The model, in the GM's words:** "Кароч. Сделаем проще. У каждого игрока есть свой список файлов. У мастера тоже есть свой список файлов. Мастер видит списки файлов игроков. Может через файловую систему отредактировать список файлов игроков (т.е. не через эту аппку). Игроки могут сохранять и редактировать через аппку только свои файлы. Мастер только свои (через аппку). Игроки могут создавать/редактировать .md файлы. И сохранять/просматривать изображения. У мастера список файлов чуть более широкий: музыка, Excalidraw файлы, изображения, .md записи. Чёт такое."
    - **In short:**
      1. **Every player has their own list of files; the GM has their own list too.**
      2. **In the app, everyone edits only their own files.** Players theirs, the GM theirs.
      3. **The GM sees the players' file lists.** To change a player's files the GM goes through the file system (the game's folder on disk), not through the app.
      4. **Players' files:** `.md` notes they create and edit, and images they save and view.
      5. **The GM's files, a wider set:** music, Excalidraw files, images, `.md` notes.
    - **What came before it** (the same evening, replaced by this): one Markdown file per player holding sheet and notes together; then a folder per player with `sheet.md` plus notes. The GM's answer to the first was "я хочу дать игрокам возможность создавать свои файлы с записками" (I want players to be able to create their own note files), and to the second this simpler model.
    - **Why (from the GM's words and the evening's discussion):** "сделаем проще", make it simpler. One rule for everybody, "you edit what is yours", with no finer permissions, no templates and no simultaneous editing; that was the "nightmare" of item 56. The GM needing the file system to touch a player's files keeps the app free of a second, privileged editing path. It fits item 61: players and the GM have the same thing (a list of files), differing only in which kinds of file it may hold.
    - **How it sits with other decisions:** files belong to the game, not to a session (item 76); a player's files are part of "me in this game" (item 60, group 2); they are stored on the GM's side in the game's folder, which is what "the GM can edit them through the file system" implies, so players should be told their notes live with the GM, as the chat already says about its log.
    - **Two answers from the GM, 22:50:**
      - *Can the GM open and read a player's file in the app, without editing?* "Пусть будет да" (let it be yes). So **the GM reads players' files in the app, read-only**; editing them still goes through the file system. *Why it fits:* the files are on the GM's disk anyway, so hiding them in the app would be politeness, not privacy; showing them is the honest version, and players are told their notes live with the GM.
      - *Music in the GM's list, given that the app does not play music (item 75): does a click open the track in an external player such as VLC, which then goes out through the music device?* "Тип да" (kind of, yes). So **a music file in the GM's list is opened in the GM's own player**, and reaches the players the same way as any other music. *Why it fits:* one path for music stays one path. *To check when building:* a web page cannot start a desktop program by itself, so this probably goes through the same local helper that reads MPRIS (item 75), or the launcher.
    - **A third answer, 22:50:** *Is a character sheet simply one of the player's notes (for example a `sheet.md` the GM puts there when the player is created), with no special logic?* "Да." So **a character sheet is just one of the player's `.md` files.** *Why:* the fewest kinds of thing. It replaces the separate sheet feature of PRD §7.11a (templates per game, GM notes per character) with "a note like any other"; the GM uses no fixed game system, so a free Markdown file was the format anyway.
    - **Open:**
      - How a player's images are sent and how big they may be (the same question as for images in chat, item 68).

## N. Decided on 2026-12-17, 22:51: no plugin system now; features are modules the GM switches on and off

78. **Decision (GM):** "последнее не уверен. Но вообще, да. Го так" (not sure about the last point. But overall, yes. Let's go this way), in answer to a four-point proposal:
    1. **No plugin system now.** *Why:* the GM's own point in item 59: a plugin system does not take complexity out of the core, it adds its own (installing, versions, trust, sharing), and the complexities that worry the GM are complexities of the core.
    2. **Inside the code, each feature is a separate module with a clear boundary** (dice, board, files, music), **and the GM can switch each one on or off in the game's settings.** To the person using the app these are the "plugins"; there is no outside API. *Why:* it keeps the flexibility the GM asked for ("simple, yet flexible and extensible") at the cost of one switch per feature, and clear boundaries are what a later plugin API would need anyway. It fits item 61: every feature is switched in the same place in the same way.
    3. **Outside (community) plugins open later, once there are two or three real cases** (reverb, LLM). *Why:* real cases show what a plugin actually needs; an API invented ahead of them is almost always the wrong one.
    4. **NOT decided, the GM is "not sure":** that when plugins do open, they are installed only on the GM's side, in the workspace folder, and players get their effect through the GM (for example the GM applies a reverb to the sound), with nothing installed on a player's machine. Kept as a leaning, to revisit when point 3 comes up. *For it:* players stay "open a link and play"; one place to install and trust. *Against it, to weigh then:* an effect on a player's own voice has to run on that player's page (item 54), so "through the GM" would mean the GM's page sends the effect's settings and each page applies a built-in effect, which is not a plugin running at the player's side but does limit what a plugin can do.
    - **What it settles:** item 59 and the plugin part of item 54; the three tiers of PRD §5.11 (core, core plugins, community plugins) become: core, plus built-in modules with a switch, with community plugins postponed. The "Plugins" page of the mockups (board 8) becomes the list of module switches in Game settings.
    - **Open besides point 4:** which features get a switch and which are always on (chat and the call itself are likely always on).
