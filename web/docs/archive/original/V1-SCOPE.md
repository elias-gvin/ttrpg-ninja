# First version (v1): scope and reasons

Status: decided by the user on 2026-12-16, except where marked *open*. Mockups: the "v1" row on the design canvas (`mockups/V1*.dc.html`).

## Approach

Keep the full feature list as the destination, but build and design a clean core first, then add features one at a time, each with its own design pass. *Why (user):* the user likes all the features but is not sure yet how some of them should look (for example notes and music); a calm core makes each new feature easier to judge.

## In v1

1. **Join by link** with name and devices (board 1). No password to type: the link carries a hidden room secret (GM, 2026-12-16: games should not need a password).
2. **Call:** video tiles; per-person volume in the tile ⋮ menu; the GM can also remove someone.
3. **Top bar** with the game name only.
4. **Screen share in the middle.** The GM shares a tab or window; for the first game, a tab with Excalidraw. When nothing is shared, faces are shown in a grid. The GM's bottom-bar share button only starts and stops sharing.
5. **Chat** with rolls (`/r`, `/br`) and the "To" chip for messages. A roll never follows "To" (GM, 2026-12-17): `/r` is seen by everyone, `/br` in result by the GM alone. Built in M3: everything goes through the GM's page, `/br` is a blind roll (for the GM: a secret roll) with "Reveal to everyone", spectators read and do not write (reasons in DEV-PLAN.md, M3).
6. **Side rail** with Chat and Settings only. Settings, grouped: you (name and avatar, always open), microphone (device, live level with sensitivity, Auto by default; voice cleanup), camera, sound (speakers), layout (Auto / Always grid) and theme.
7. **Bottom bar:** Mic ▾ and Camera ▾ (quick device switch), the GM's share button, Leave or End session, the session timer at the bottom right.
8. **GM: Table / Game settings switch.** Game settings is one page with a game picker at the top (switch games, "+ New game"); each game has its own room video quality, one fixed link per player, exactly one guest player link (guests are shown as "Name (Guest)") and one spectator link (players see the number of spectators; spectators are told they only watch), a "Reset all links" button instead of a room password (GM, 2026-12-16; reasons in DEV-PLAN.md, M2), a watch-only OBS link with quality options. A game can be removed with "🗑 Remove game…", which always asks "Are you sure?" first (user, 2026-12-16). *Why:* removing a game ends all of its links.
9. **Storage folder** (user, 2026-12-16). The GM's settings, the games and the GM-side part of player settings (name, avatar) are saved in a folder on the GM's machine. Game settings shows the folder and lets the GM change it. The folder records a **format version**. *Why a folder:* plain files that can be backed up and moved, not tied to one browser profile. *Why a version:* so future breaking changes can be detected and old games upgraded instead of corrupted. Details in PRD §5.10.
10. **The log**, recorded from day one with no UI. Each time the table is opened it gets its own log, saved in the storage folder.

## Cut from v1, with reasons

- **Built-in Excalidraw board, the "Players see" picker, images, follow-the-GM's-view** (user, 2026-12-16). *Why:* screen sharing a browser tab with Excalidraw gives the same picture for the first game; the board integration was the largest piece of v1. Players drawing was already out.
- **Sessions** (user, 2026-12-16): no sessions and no session title. *Why:* not needed to run a first game; the log still separates each time the table is opened. **Games stay** (user, same day): the GM can add and switch games, because each game has its own players, links and password, so different groups can use the app.
- **Player video quality setting** (user, for now): only the GM sets room video quality; players' video adapts on its own. *Why:* simplest, and it matches VDO.Ninja, where the director sets the room budget. Revisit after the reading list in OPEN-QUESTIONS item 52.
- **Everyone's-voices volume slider.** *Why:* system volume and per-person volume already cover it; it only mattered for balancing voices against music.

## v1.1: the first additions (user, 2026-12-16)

Mockups: the "v1.1" row (`mockups/V11*.dc.html`).

1. **Speaking highlight:** the person talking gets a blue outline.
2. **GM tile menu: Mute** (the player can unmute themselves later), next to Remove from session from v1. *Why mute is soft:* it fixes a forgotten open mic or background noise without taking control away from the player.
3. **☕ Away**, one mode ("zone out"): mic and camera off, screen dimmed, everything silent except the GM's bell, chat still readable and writable; "I'm back" restores mic and camera as they were. *Why one mode:* "just mute me" is already the Mic and Camera buttons.
4. **GM bell:** the GM's ☕ ▾ has "🔔 Break's over: call everyone back" (a chat line plus a sound for everyone, including people who are away), and an away player's tile shows "🔔 Ring" to call back one person. When the GM returns from Away, the app offers "Call everyone back?". *Why:* breaks are agreed by voice and nobody knows how long they take, so there are no break timers or away minutes; what is missing is a way to get attention back, and a sound reaches people who left the screen.

## v1.2: music from a browser tab (user, 2026-12-16)

Mockups: the "v1.2" row (`mockups/V12*.dc.html`).

- The GM shares the **audio of a browser tab** (YouTube Music, Spotify web, anything) as its own stream, separate from the mic and the screen share.
- A **music bar** in the top bar shows cover and title read from the tab, and "LIVE" while playing.
- **GM menu:** music level sent to everyone, what the GM hears, "Switch tab…", "Stop music". Play, pause and skip happen in that tab.
- **Player menu:** only what they hear: music volume and "Mute for me". Players cannot stop, pause or change the music (user, 2026-12-16).
- *Why:* music is critical to the GM, and tab capture is the quickest way to use the music they already play. The app's own player (loop / stop / next, playlists) stays for later.

## Out for now (to add one by one later)

The app's own music player, players drawing, Notes, character sheets, plugins, split panels, per-person OBS streams, the player-view window.

## Noted for later

- **A layout that works on a phone, for players** (user, 2026-12-17: "it would be a good idea to work on adaptive design, so players can use it from phone; don't know about the GM's though"). *Why:* a player who is travelling, or whose computer has no camera, could still join from the phone they have with them; the link already opens in any modern browser, only the layout assumes a wide screen. *Open:* whether the GM's side needs a phone layout at all. It saves into a folder, which phone browsers cannot do, so today the GM's side needs a desktop browser anyway. *When:* not scheduled; a natural moment is M4, where the table's layout is built.
- **A feedback form: "Report a problem"** (user, 2026-12-17, 23:57: "добавь форму обратной связи; если кто-то хочет багу зарепортить, пусть письмо напишет"). Whoever finds a bug writes a letter from inside the app. *Why:* players and other GMs have no other way to tell the author what broke. Not built, not scheduled. Open: the address; who sees it; a mail link (no server) or a posted form (needs a service). Details in DEV-PLAN.md, "From the GM's try of M4".
