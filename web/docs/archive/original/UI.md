# TTRPG Web Table — UI sketches

**Status:** First sketches, 2026-12-15. Low-fidelity wireframes to agree on layout before anything is built. Nothing here is final; every screen lists **why** it is laid out this way and what is still **open**.
**Requirements:** [PRD.md](PRD.md). Section numbers (§) refer to the PRD.

**Visual mockups** of the same screens (fake content, not a working app): [mockups/](mockups/README.md).

Conventions: `[Button]`, `( ) option`, `[x] checkbox`, `▸` collapsed, `▾` open, `⧉` pop out into its own window, `🔇` muted, `📷✕` camera off.

---

## 1. Join screen (player)

What a player sees after opening their personal link (§7.1, principle 14).

```
┌──────────────────────────────────────────────────────────────┐
│  SAMOSBOR 2 · join the table                                 │
│                                                              │
│   ┌──────────────────────┐   Name   [ Oksana            ]    │
│   │                      │   Room password [ ••••••      ]   │
│   │                      │   (only if the room needs one)    │
│   │    camera preview    │   Avatar [🖼 current]  [Change]   │
│   │    (or avatar if     │                                   │
│   │     camera is off)   │   Camera [ Built-in webcam   ▾]   │
│   │                      │   Mic    [ USB headset       ▾]   │
│   └──────────────────────┘   ▮▮▮▮▮▯▯▯ mic level              │
│    [📷 on]  [🎤 on]                                           │
│                              ▸ More: speakers, quality preset │
│                                                              │
│                       [   Join the table   ]                 │
└──────────────────────────────────────────────────────────────┘
```

- Name, avatar and preset come **pre-filled from the game** on the GM's side (§5.10); the player usually just clicks **Join**.
- **Confirmed by the GM (2026-12-15):** the join data is remembered between sessions, and whatever the player changes here replaces it. Where it is kept is "probably the GM side, as discussed" (name, avatar and preset in the game, §5.10); device choices stay in the player's browser because they only make sense on that machine.
- **Room password — requested by the GM (2026-12-15)**, details Proposed: the join screen has a password field **when the room requires one**. It shows only when the link doesn't already carry the password (§5.4), for example a link shared without it, or when the password in the link is wrong (then with "Wrong password, ask your GM"). Once accepted, the browser remembers it for that room, so it is asked once. *Why hidden otherwise:* personal links normally carry the password, and an empty field nobody needs to fill is noise (principle 13).
- *Why a preview and a level meter:* "can they see and hear me?" is the most common start-of-session problem; checking it before joining saves the GM time.
- *Why devices are shown but quality is hidden under "More":* devices differ per machine and must be right; quality has a good default (principle 13).
- *Second visit:* if everything was fine last time, the screen still appears (browsers need a click before playing sound), but with one button and nothing to fill in.
- **Open:** whether a returning player can skip straight in with a single click on a "Join" banner over the table.

---

## 2. Player page

### 2a. Board on screen (the usual case)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ SAMOSBOR 2            ♪ Now playing: Dark Ambient — Corridor   [🔊━━━○─] │
├──────────────────────────────────────────────────────────┬───────────────┤
│  [Tavern] [Map*] [Suspects]          follow GM view [x]  │  CHAT · DICE  │
│ ┌──────────────────────────────────────────────────────┐ │ GM: you hear  │
│ │                                                      │ │  a knock      │
│ │                                                      │ │ Oksana: 🎲    │
│ │              BOARD  (Excalidraw, view only           │ │  2d6+1 = 9    │
│ │              or scratch tab if allowed, §7.3)        │ │  (4, 4) +1    │
│ │                                                      │ │ GM rolled in  │
│ │                                                      │ │  secret 🎲    │
│ │                                                      │ │               │
│ └──────────────────────────────────────────────────────┘ │ [2d6+1 ][Roll]│
├──────────────────────────────────────────────────────────┤ ( ) to all    │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌───────┐   │ ( ) to GM     │
│ │  GM  │ │ Ivan │ │Oksana│ │ Petro│ │ 🖼   │ │ ♪ cover│  │ [message…   ] │
│ │      │ │      │ │ (me) │ │      │ │Maria │ │  tile  │  │               │
│ └──────┘ └──────┘ └──────┘ └──────┘ └📷✕───┘ └───────┘   │               │
│  ━━○━    ━━━○    🔇me      ━○━━      ━━━○                │               │
├──────────────────────────────────────────────────────────┴───────────────┤
│ [🎤] [📷] [Settings]                                            [Leave]  │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Board large, people in a strip** (§7.1 grid). *Why:* when the GM shows art, the art is the point; faces stay visible but small.
- **Volume slider under each tile, music slider in the top bar** (§7.1, §7.8). *Why:* per-person and per-music volume are the GM's explicit wishes; one place for each.
- **Avatar in a tile** when the camera is off (Maria). **Music tile** shows the music tab's video when the GM turns it on (§7.8); a player can hide it.
- **Chat and dice in one column, one log** (§7.6). *Why:* rolls are part of the conversation; one log is easier to follow than two.
- Roll target "to all / to GM" next to the roll box (§7.7 roll to GM).
- The tab bar is read-only for players: it shows which tab the GM is on (`*`); "follow GM view" keeps their viewport in sync.

### 2b. Nothing on screen, or a shared screen

```
┌──────────────────────────────────────────────────────────┬───────────────┐
│ ┌────────────┐ ┌────────────┐ ┌────────────┐             │  CHAT · DICE  │
│ │     GM     │ │    Ivan    │ │   Oksana   │             │      …        │
│ └────────────┘ └────────────┘ └────────────┘             │               │
│ ┌────────────┐ ┌────────────┐ ┌────────────┐             │               │
│ │   Petro    │ │  🖼 Maria   │ │  ♪ cover   │             │               │
│ └────────────┘ └────────────┘ └────────────┘             │               │
└──────────────────────────────────────────────────────────┴───────────────┘
```

- With no board, people fill the space (a normal call). A **shared screen** (§7.5) takes the board's place in 2a.
- *Why the layout follows the GM:* players never have to arrange anything (principle 14); the GM switches what everyone sees in one action (principle 10).

**Open:** phone and tablet layout (§12 gaps): likely one column with tabs for Table / Chat / People.

---

## 2c. Player page v2 — proposal (2026-12-15)

Mockup board "Player · 2b". The GM asked what could be simplified or made more conventional; numbers match the yellow markers on the board. Not decided yet: the GM reviews it against board 2.

1. **Call bar, centred (GM, 2026-12-15):** Mic, Camera, Settings and Leave together in the middle (red = off; Leave red); only the panel toggles (Chat, My character) sit on the right. *Why:* "Mic on" as text doesn't say whether it is a state or an action; every call app works this way.
2. **Volume per person (GM, 2026-12-15):** a ⋮ button in the top-right corner of each tile opens a volume slider from 0 to 200% (100% = as received), instead of a slider under every tile. Above 100% boosts quiet players. *Why:* the sliders were the noisiest part of the screen (Discord convention).
3. **Music in one place:** a small "now playing" pill in the top bar, volume on click (see 8); no music tile unless the GM sends tab video. *Why:* it was shown twice.
4. **No board tabs for players:** only the current tab's name, as a label on the board (see 8); players follow the GM's view by default (PRD §7.3, decided 2026-12-15); a "Back to GM view" button appears only after the player pans or zooms away (Figma/Miro "follow"). *Why:* players can't switch tabs, so the GM's tab list only confused.
5. **Layout choice moved into Settings.** *Why:* almost everyone stays on "Follow GM".
6. **Dice: one "Roll ▾" split button** (for everyone, to GM only, blind roll) and `/r 2d6+1` in the chat box. *Superseded the same day:* the GM dropped the Roll button; rolls are typed as slash commands (see Chat input under 7). *Why:* three roll modes don't fit radios; typing rolls is what VTT users know.
7. **Right panel with two tabs only (GM, 2026-12-15): Chat and Notes** (later the same day: plus Settings, as an icon rail, see 12). No panel buttons in the bottom bar (see 12). When Chat is not the open tab, it shows the number of new messages in an oval: yellow for ordinary messages, **red when at least one of them was sent only to you** (GM, 2026-12-15). **Notes** holds any Markdown files of the player, one or several (a picker plus "+ New note": a player can create any note and write whatever they like in it; a pencil icon ✎ switches the open note to editing); the character sheet is one of them. *Why:* fewer controls; "notes" generalises the sheet without a special screen. **Who sees a player's extra notes (GM's leaning, 2026-12-15, not final):** saved with the game on the GM side so they are never lost, but **not shown to the GM by default**; a "Share with GM" switch per note opens one up. The character sheet is always visible to the GM. **Notes from the GM (GM, 2026-12-15):** the GM can add their own notes to one or more players from the GM side; they appear in the player's Notes under "From the GM" with a GM badge, and the GM marks each one **read-only** or **editable**. The main use is the **character sheet** itself (GM, 2026-12-15: "it's for character sheets, probably"): the GM creates it from the game's template and gives it to the player, usually editable; the same mechanism also covers one-off handouts (PRD §7.16). The picker shows "From the GM" first, then "My notes".
   **Chat input (GM, 2026-12-15):** one plain **Send** button (➤), no Roll button. Typing **/** opens a list of commands: `/r` or `/roll` (roll for everyone), `/gmr` (roll only you and the GM see), `/br` (blind roll), `/w <player>` (private message; a list of players pops up), `/gm` (message the GM), `/me` (action). A **"To" hint** above the box always shows who the message goes to (Everyone, the GM, or one player) and can also be clicked to choose. Private messages are tinted (purple between players, amber with the GM) and labelled "You → Ivan"; they are sent only to the recipient. **Whether the GM sees players' private messages is a GM setting, off by default** (GM, 2026-12-15), but every message, roll and music pick goes into the session log (PRD §7.6a). Board "Player · 2c". *Why:* one button is simpler; slash commands are what Discord and VTT users already know, and the list makes them discoverable for everyone else.
8. **Top bar, calm and two-level (GM, 2026-12-15: "yes. perfect").** Left: the game name small and grey ("SAMOSBOR 2") with the **session's own title** below it in white, cut with "…" when long and shown in full on hover (no scrolling text: motion at the top distracts during play). What is on the board ("Map") is a small label in the board's corner, not in the bar. Right: a quiet outlined music pill (cover, track, 🔈); clicking it opens the volume, like the tiles' ⋮. The bar lines up with the board below. *Why:* the GM felt something was off but could not say what; the earlier one-line bar mixed four items, two fonts, three greys and three separators with no hierarchy, and the music slider was the loudest thing on screen. The session title leads because it is what changes; the game name alone does not say which session this is (PRD §5.10). **Thinner chrome:** no "session 14" or header borders; the board gets the space.
9. **Tiles:** a speaking ring around whoever talks, a red mic icon on muted people, your own tile labelled "You". *Why:* expected from every call app.
10. **Connection status only when something is wrong** ("Reconnecting…"). *Why:* "Connected · 6 at the table" is noise when all is fine.
11. **Resizable panel (GM, 2026-12-15).** Drag the panel's left edge to make it wider or narrower. Width and open/collapsed state are remembered in the browser (a device preference, like volumes). *Why:* different screens need different widths; the GM wants room for the board.
12. **An icon rail that is always there: Chat, Notes, Settings (GM, 2026-12-15).** A narrow vertical strip at the right edge with three icons (speech bubble, page, gear) and tooltips. Clicking an icon opens the panel next to the rail on that tab; **clicking the active icon collapses the panel**, leaving only the rail. No separate close button. Chat carries the yellow/red message badge; Notes gets a dot when the GM sends a new or changed note. **Settings opens in the panel** (devices, layout, name and avatar); the ⚙ in the call bar opens the same tab. Boards "Player · 2b" (open) and "Player · 2d" (collapsed). *Why:* the GM asked for icons and for the panel to shrink to a strip rather than move buttons to the footer; Claude suggested keeping the rail always visible (as in VS Code or Discord) so the icons never move between open and closed, which the GM accepted. The badges stay visible when collapsed, so private messages and GM handouts are not missed. Settings in the panel lets a player fix their mic or volume while still watching the table; the ⚙ stays in the call bar because that is where people look when audio breaks (Meet, Zoom).
13. **Settings at the bottom of the rail, apart from the tabs (GM, 2026-12-15).** Chat and Notes sit at the top; Settings sits alone at the bottom behind a thin divider, as in VS Code. The empty rail between them is where plugin tabs would appear later, but nothing is drawn there until a plugin needs it. *Why:* Settings is a different kind of thing from the content tabs, so it is set apart; the GM tried visible plugin placeholders (a Dice icon and a dashed "plugins" area) and rejected them as clutter, while keeping the idea that the free space is for plugins. *Why invisible (GM):* most tables will run the app "vanilla" most of the time, and plugins are switched on by the GM (PRD §5.9), so players see a plugin's icon only once their GM has turned that plugin on.

## 2e. Split panel and pop-out windows — proposal (2026-12-15)

Mockup board "Player · 2e". The GM asked whether a player can split the side panel into sub-windows and move them. **Not decided yet.**

1. **Split the panel in two:** drag a second rail icon into the panel (or shift-click it) and the two tabs stack, here Chat on top and Notes (the character sheet) below. Each pane has its own header with ⧉ (pop out) and ✕ (close the pane).
2. **Drag the divider** between the panes to change the split.
3. **The rail shows both open tabs** highlighted.
4. **Pop out:** ⧉ opens that pane as a separate browser window ("Clues and names"), which the player can drag to another monitor; "⇥ dock" or closing the window puts it back. It is an ordinary pop-up window from the same page, so it works in every browser, and it is the same mechanism as the GM's pop-outs (PRD §5.8).

*Why this much and no more:* reading a sheet while chatting is the common need (split), and a second monitor is the other (pop-out). A free docking system (drag panels anywhere, IDE-style) was considered and left out: a lot of code and settings for something most players never touch. Chromium's always-on-top mini window (Document Picture-in-Picture) works only in Chromium browsers and allows one window, so at most an extra later.

## 3. GM command center (main window)

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ SAMOSBOR 2 · session 14   Share: [x] Board [ ] Screen  · nothing shared → Grid ▾│
│                                                   [Share screen] [Music source ▾] │
├──────────────────────────────────────────────────────────────────┬──────────────┤
│ [Tavern] [Map*] [Suspects] [+]   [scratch: players may draw ☐]  ⧉│ PEOPLE      ⧉│
│ ┌──────────────────────────────────────────────────────────────┐ │ ● Ivan   ▂▄▆ │
│ │ ✎ ▭ ◯ ↗ T 🖼 ⌫                                              │ │ ● Oksana ▂▄▆ │
│ │                                                              │ │ ● Petro  ▂▄_ │
│ │               BOARD EDITOR (Excalidraw, full tools)          │ │ ○ Maria  📷✕ │
│ │                                                              │ │ ◌ Taras  —   │
│ │                                                              │ │  [mute][kick]│
│ │                                                              │ ├──────────────┤
│ └──────────────────────────────────────────────────────────────┘ │ CHAT · DICE ⧉│
├──────────────────────────────────────────────────────────────────┤ log …        │
│ ┌────┐┌────┐┌────┐┌────┐┌────┐   (people strip, small)          ⧉│ [d20   ][Roll│
│ │ me ││Ivan││Oks.││Petr││🖼Ma│                                  │ (•) open     │
│ └────┘└────┘└────┘└────┘└────┘                                  │ ( ) secret   │
├──────────────────────────────────────────────────────────────────┤ [Reveal last]│
│ ♪ Corridor — Dark Ambient  [⏯ in tab]  vol ━━━○  [x] show name  ⧉│              │
│   [x] send tab video (cover)   source: YouTube Music tab          │ [message… ]  │
├──────────────────────────────────────────────────────────────────┴──────────────┤
│ [🎤][📷][Settings][Plugins ▾]                 ● live · 5 peers · OBS ● · ↑ 4.1 Mb/s │
└─────────────────────────────────────────────────────────────────────────────────┘
```

- **"Share" toggles at the top** (§7.5, §7.13a), revised 2026-12-15: Board and Screen can each be on, or both (side by side in the centre); when both are off the table switches to the fallback layout picked next to them (Grid or Spotlight). *Why:* deciding what players look at is the GM's most frequent action; it must be one click and always visible, and an empty board should never take the middle of the screen.
- **What the GM sees ≠ what players see**: the GM can prepare the next tab while players still look at the current one (`*` marks the live tab). *Why:* scenario C, prepared tabs; no awkward "watch me set this up".
- **Board editor in the centre** with full tools; players get view-only or the scratch tab (§7.3, open).
- **People panel** with connection quality bars and host controls (mute, kick) (§5.10 GM global settings, §7.13). `○` = camera off, `◌` = invited but not connected.
- **Dice: open or secret** right next to the roll box, plus **Reveal last** (§7.7).
- **Music strip** shows source, title, the "show name" and "send tab video" switches (§7.8). Play and pause happen in the music tab itself (source-agnostic), so the strip only reports.
- **Status bar**: live, peer count, OBS view connected, current upload. *Why:* the GM is the one who notices when "something is off"; upload is the first suspect in a full mesh (§5.2).
- **Every panel has ⧉** to pop it into its own window (§5.8).

---

## 3b. GM command center v2 — proposal (2026-12-15)

Mockup board "GM · 3b". The same visual language as the player page v2 (§2c), so the GM and players learn one layout; numbers match the yellow markers. **Not decided yet.**

1. **One drop-down chooses what players see (GM, 2026-12-16).** No tab bar. In a slim row **above** the stage (Claude's suggestion when the GM was unsure whether to keep the row: controls over the board would cover the map and clash with the drawing tools) an amber button says what the table sees ("● Players see: ▦ Map ▾"); its menu lists **Board** (each board, with who can edit it), **Image** (each image), **Screen** ("Share a window or tab…" opens the browser picker) and **∅ Nothing** (people in a grid), plus "⚙ Edit tabs…" which opens the prep screen. In the list, each board has a **"✎ players" checkbox** (players can draw on it) (GM, 2026-12-16: a separate "Who can edit: GM ▾" control looked wrong; "more like a checkbox in the list"). No share controls in the top bar or the call bar. *Why:* the GM asked for just "Image / Screen share / Board / Nothing" as a drop-down; a tab bar repeated the same list, and one drop-down with one current value is the simplest form; the stage itself only carries a small "LIVE · Map" label. History: top-bar segmented Board/Screen → two on/off chips → drop-down on the stage plus a tab bar (duplicate) → tab bar only → this drop-down only (GM: "just a drop-down menu, as it was on the previous version"). **Open:** (a) the GM can no longer prepare a board privately while players see another, since the stage shows what players see; a "preview" could come back later if missed. (b) Showing a board and the screen side by side (PRD §7.13a) is dropped unless wanted.
2. **Music pill with its source** ("YouTube Music tab ▾"); the menu holds Music source, show name, send tab video. *Why:* the old music strip took a full row to report things that rarely change. **Moved (GM, 2026-12-16):** for the GM the music pill sits in the same row as "Players see", at its right end, not in the top bar. *Why:* everything that goes out to the table (what is shown, what is heard) is in one row; the GM's top bar keeps only the title.
3. *(Removed: no board tab bar; the drop-down in 1 lists boards and images.)*
4. **Board in the centre with full Excalidraw tools**, a "LIVE · Map" label, and **"Bring everyone to my view"** (PRD §7.3, decided). The old "players may draw" checkbox moves to the tab's menu (see 11). *Why:* the board is the main work surface; follow-the-GM needs a one-click re-sync.
5. **Tiles like the player's, with a GM section in the ⋮ menu:** volume for you (0–200%), then Mute for everyone, Turn off chat, Spotlight, Open character sheet, Remove from session. A weak connection shows on the tile itself. *Why:* per-player moderation was asked for (PRD §7.1); putting it on the person's own tile is where a GM looks, and replaces the separate People list with its mute and kick buttons.
6. **Chat panel for the GM:** private messages to the GM tinted amber; blind rolls and the GM's own secret rolls show the number with a **Reveal** button; slash commands as for players plus a secret roll. *Why:* rolls and messages are one log (PRD §7.6); revealing belongs next to the roll.
7. **Icon rail as for players:** Chat, Notes (the GM's vault), Characters (all sheets), People (roster, invited but not joined, connection details; a dot when someone joins or drops), and Settings and plugins at the bottom. Plugin tabs appear in the empty space once switched on. *Why:* one pattern on both sides; the GM's extra tools become rail tabs instead of more panels. **Trimmed (variant board "GM · 3e", GM, 2026-12-16: the GM's and players' side panels "should be similar"):** the GM gets the **same rail as players: Chat, Notes, Settings**. No Characters or People tabs. For the GM, **Notes** holds the session's notes, **every character sheet** (one per player), **handouts** sent to players, and the **vault**, each with its kind badge (GM, PLAYER, HANDOUT); a player's sheet also opens from their tile's ⋮ menu. Connection trouble shows on tiles; mute and remove are in the tile ⋮ menu; invites and player links live in Game settings on the prep screen. *Why:* one layout to learn on both sides; sheets and handouts are just notes of other kinds (PRD §5.10), so a separate tab would split one list in two; the People list repeated what the tiles already show; fewer places to look during play; the empty rail stays free for plugins.
8. **Status on the left of the call bar:** people at the table, OBS view on, upload. *Why:* unlike players, the GM is the one who notices when something is off, and upload is the first suspect in a full mesh (PRD §5.2), so it stays visible but small.
9. **Call bar centred:** Mic, Camera, Settings and a red **End session** (no Share screen button: see 1). *Why:* same place as for players; ending the session (and closing the log, PRD §7.6a) is the GM's equivalent of Leave.
10. **Two places for the GM: "🎛 GM cockpit" and "🎲 Table" (GM, 2026-12-16).** A two-button switch in the middle of the GM's top bar, the same on both screens. **GM cockpit** is the management screen (board "GM · 3c": games, game settings, game files, sessions, preparing boards and notes). **Table** is the live session window (boards 3b, 3d, 3e), which looks like the players' page plus GM tools; a green dot on "Table" in the cockpit shows a session is live. Separately, **👁 ⧉** opens exactly what players see in its own window for a second monitor (PRD §5.8). *Why:* the GM's own model is "jump into the cockpit" to manage and "the table" to play; a first draft read "cockpit / player view" as live screen vs. a player preview, which the GM corrected. The switch sits at the top because it changes the whole screen; the call bar stays for the GM's own camera and mic.
11. **Who can edit a board (GM, 2026-12-15/16):** during play, a **"✎ players" checkbox** next to each board in the "Players see" list: ticked = players can draw too; unticked = only the GM edits. The third level, **🔒 locked** (nobody edits, the GM included, so a finished map cannot be changed by accident), is set per board on the prep screen. History: "Only… chosen players" was dropped; then View only / Editable; then View only / Editable by GM / Editable by everyone; then the GM found a separate "Who can edit" control odd and asked for a checkbox in the list. **Players must notice when a tab becomes editable:** on their screen the board gets a dashed amber edge, a "✎ You can draw here" chip next to the tab name, a few drawing tools, and a one-time note "The GM made Map editable" (board "Player · 2d"). The GM's tab bar shows ✎ on such tabs too. History: a first draft had "Only… chosen players"; the GM simplified it to View only / Editable, then asked to split Editable into "by GM" and "by everyone". *Why:* answers the open question of player drawing (PRD §7.3) per tab rather than with a separate scratch mode: any tab can be opened up (a battle map for tokens, a shared scratch tab) and closed again. *How (to verify):* a player's strokes go to the GM page over the data channel, which merges them (Excalidraw has a function for merging element lists) and sends the result to everyone, so the GM page stays the authority; the GM can undo or clear.
12. **GM cockpit: "Games, files and sessions" (GM, 2026-12-16; board "GM · 3c").** During play the tab bar only switches tabs; each tab's ▾ menu has only who-can-edit and Show to players; "⚙ Edit tabs…" opens this screen. Left: **game picker** (SAMOSBOR 2 ▾), **Game settings** (room, password, players, logging), **Game files** (the campaign's notes and boards), then the game's **sessions** (next as a draft, live, past). Right, for the selected session: its **title**, a **Log this session** switch (game default: on), **Start this session**; its **boards** as cards (drag to reorder; ⋮ Rename, Duplicate, who can edit, Make a session copy, Download, Delete) with **+ New**, **⬆ Upload .excalidraw** (or drop), **🔗 Add from game files**; its **notes** (with a drop zone for .md files, like the one for boards and images: GM, 2026-12-16, for consistency), each with a kind badge (**GM**, **HANDOUT**, **PLAYER**) and who sees it. Every file shows where it lives: **🔗 GAME** (linked from the game files) or **SESSION** (only here). *Why:* this follows the GM's own outline of games, game files, sessions and note kinds (PRD §5.10); tabs are prepared before play, and keeping list editing out of the live bar avoids accidental deletes mid-game.
13. **Music menu (GM, 2026-12-16; marker 12 on board 3b).** The music pill opens a menu with two sources: **♪ Game music** (the app plays audio files from the game files) and **🌐 Browser tab** (capture, as before). For game music: now playing with progress, ⏮ ⏸ ⏭, volume, **"When it ends: 🔁 Loop / ⏹ Stop / ⏭ Next"**, and the session's **playlist** (drag to reorder; each track shows its own end mode) with "+ Add from game files · drop audio files". The pill shows the current mode ("🔁 loop"). *Why:* the GM wants to change music and choose loop, finish or next per track, which only the app's own player can do (PRD §7.8).

## 4. GM on several monitors

Example layout for two screens. Each box is a separate window; the layout is remembered per game (§5.8, principle 11).

```
 Monitor 1 (main)                                  Monitor 2
┌──────────────────────────────────────────┐    ┌──────────────────────────┐
│ COMMAND CENTER                           │    │ NOTES (Obsidian vault) ⧉ │
│  players-see switch · board editor       │    │  [search…            ]   │
│  people strip                            │    │  # Elder of block 7      │
│                                          │    │  knows about the cellar… │
│                                          │    │  ![[elder.png]] [→board] │
│                                          │    │  [open in Obsidian]      │
│                                          │    ├──────────────────────────┤
│                                          │    │ CHAT · DICE ⧉            │
│                                          │    │  log … [d20][Roll]       │
└──────────────────────────────────────────┘    ├──────────────────────────┤
                                                │ MUSIC TAB (YouTube Music)│
                                                │ (an ordinary browser tab,│
                                                │  captured as music)      │
                                                └──────────────────────────┘
```

- *Why notes and dice on the second screen:* the main screen stays what the GM shows; reference material sits beside it, like a physical GM screen.
- The **music tab is an ordinary browser tab**, not part of the app (§7.8). It must be a different tab from the command center, so players' voices are never captured as music.
- **[→board]** sends a note's image to the current board tab in one click (§5.6).
- Closing the command center (the hub window) disconnects the session; the other windows show "reconnect" (§5.8).

---

## 5. Games and player links (GM)

```
┌────────────────────────────────────────────────────────────────────────┐
│ GAMES                                              [+ New game]        │
│  ▸ Frostpunk                                                           │
│  ▾ Samosbor 2                                       [Start session ▶]  │
│     Room: ●●●●●●●● (stored in the game folder)                         │
│     Plugins: [x] Dice [x] Chat [x] Board [x] Music [ ] Notes [ ] LLM   │
│     Defaults: players = Talk · GM = GM · music = Music                 │
│     Character sheet template: [Edit template]  (Markdown, per game)    │
│     Nothing shared → [Grid ▾]                                          │
│                                                                        │
│     PLAYERS                       link                                 │
│     Ivan     🖼  Talk             [Copy link] [New link]               │
│     Oksana   🖼  Talk             [Copy link] [New link]               │
│     Petro    🖼  Low bandwidth    [Copy link] [New link]               │
│     Maria    —   Audio only       [Copy link] [New link]               │
│     [+ Add player]                                                     │
│                                                                        │
│     Watch-only links:  [Copy OBS combined] [Copy per-person ▾]         │
│                        [Copy spectator link]                           │
│     ▸ Sessions (open question, §5.10)                                  │
└────────────────────────────────────────────────────────────────────────┘
```

- *Why "Copy link" per player:* each player keeps one link for the whole campaign (principle 6); the GM sends it once.
- **Guests** (added 2026-12-15): *Create guest link* with "joins as" (player or watch only) and "valid" (this session or until revoked); each guest link can be copied or revoked. Guests are approved by the GM at the door.
- **[New link]** replaces one player's link without changing anyone else's (§12 gap: revoking one link).
- Player records (name, avatar, preset) are **edited here or by the player**, and stored with the game (§5.10).
- **Character sheet template** per game (§7.11a): new sheets start from it. *Why:* each game tracks different things.
- **Plugins switched per game** (§5.9). *Why per game:* a campaign without LLM use never loads it.
- Watch-only links for OBS and spectators come from the same place (§7.10).

---

## 6. Watch-only views (OBS and spectators)

### 6a. Combined view (one OBS browser source, 1920×1080)

```
┌──────────────────────────────────────────────────────────────────┐
│ ♪ Corridor — Dark Ambient                                        │
│ ┌──────────────────────────────────────────────┐ ┌─────┐┌─────┐  │
│ │                                              │ │ GM  ││Ivan │  │
│ │          what players see right now          │ └─────┘└─────┘  │
│ │          (board / stage / shared screen)     │ ┌─────┐┌─────┐  │
│ │                                              │ │Oks. ││Petro│  │
│ │                                              │ └─────┘└─────┘  │
│ │                                              │ ┌─────┐         │
│ └──────────────────────────────────────────────┘ │🖼Mar│         │
│  🎲 Oksana 2d6+1 = 9                             └─────┘         │
└──────────────────────────────────────────────────────────────────┘
```

- No controls, no chat input; recent open rolls fade in at the bottom. Hidden rolls never appear (§7.14).
- *Why our own page and not a VDO.Ninja scene link:* only our page knows about the board, the banner and the rolls (§7.10).

### 6b. Single stream (one OBS source per person, for editing)

```
┌──────────────────────────┐
│                          │   just one person's video and audio,
│          Ivan            │   full frame, no overlays;
│                          │   or a plain VDO.Ninja view link (§7.10)
└──────────────────────────┘
```

- *Why no overlays:* these are raw material for editing later; overlays would get in the way.

---

## 6c. Table layouts (added 2026-12-15)

Four built-in layouts: **Board + strip** (default), **Spotlight**, **Grid**, **Side by side**. The GM picks one for the table (Layout menu next to "Players see"); each player can override it for themselves (Layout menu in their top bar, "Follow GM" by default); the GM can lock it for a scene. See mockup board 6. Why: different moments (art, monologue, table talk) and different screens need different layouts.

**Automatic (2026-12-15):** whatever the GM shares (board, screen or both) takes the centre; when nothing is shared the table moves to Grid or Spotlight, as set in the cockpit, and moves back when the GM shares again. Why: no empty board during talk, and nothing to switch by hand.

## 6d. Character sheets (added 2026-12-15)

A player presses **My character** in the footer and gets their own sheet: Markdown with tables, in Read, Split or Edit view. The GM gets the same screen with a list of all characters on the left and a **GM notes** box under each sheet that the player never receives. It can be popped out to another monitor. New sheets start from the game's template (set on the Games screen). See mockup board 7. **Player side (board 9):** the sheet opens as a "My character" tab in the right-hand panel beside "Chat · Dice" (new-message badge, small dice box kept), Read by default, so the board and faces stay visible. Why: the GM plays without a fixed game system, so the sheet is free-form text; tables cover stats and inventory; the list and hidden notes are what the GM needs during play.

## 6e. GM settings: plugins (added 2026-12-15)

A Plugins page in GM settings lists every plugin: an installed switch, name (built in or mine), runs on (table or GM only), what it does, on by default for new games, and a Settings link. The selected plugin's settings open below (for the LLM: model and API key). Tiers (decided 2026-12-15, PRD §5.11): call, screen share, chat and music are core and not listed; dice, board, sheets and notes are core plugins; LLM, voice effects and others are community plugins. See mockup board 8. Why: one place to see and manage plugins; the per-game switch stays on the Games screen and the live switch in the cockpit.

## 7. Open UI questions

- Visual style (dark theme by default? Game-specific accent colour?).
- Phone and tablet layout for players.
- What "reconnecting" and "GM is away" look like on the player page (§12 gaps).
- Where the stage mode (§7.4) fits in the "Players see" switch if it stays.
