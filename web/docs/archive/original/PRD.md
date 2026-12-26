# TTRPG Web Table — Product Requirements Document

**Status:** Proposed. Base technology decided on 2026-12-15; nothing built yet
**Version:** 0.2
**Date:** 2026-12-15 (v0.1: 2026-12-13)
**Product type:** Browser app for running online tabletop RPG sessions, built on the VDO.Ninja SDK
**Primary user:** Game Master (GM). Players join by link in a browser.

> **Document intent:** Describe **what** the web tool should do, and above all **why**. Every decision carries its reasons, so that a later change can be judged against them instead of guessed at. Items labelled **Decided** were agreed with the GM; **Proposed** items need validation; **Open** items are unknowns. Technical findings that have not been tried yet are marked **To verify**. The full list of decisions with their reasons is in §13; what changed since v0.1 is in §14.
>
> **No real links or passwords belong in this document.** Room names and passwords stay in the GM's private configuration, as they do for the launcher.

---

## 1. Summary

The [launcher](../launcher/PRD.md) starts the applications a session needs. It cannot help *during* the session: showing art, rolling dice, playing music and telling players what is playing all still happen in separate tools (a shared Draw.io or Excalidraw tab, a Discord dice bot, a YouTube tab shared through a second VDO.Ninja link).

The web tool brings those into one place: one browser app with

- a **GM side** (console, possibly split over several windows and screens),
- a **player page** each player opens from a link, with no install and no account, and
- **output views** for OBS and for spectators or someone recording.

Video, voice and data travel **peer to peer** between the browsers, through the **VDO.Ninja SDK** ([`@vdoninja/sdk`](https://github.com/steveseguin/ninjasdk), MPL-2.0). The app draws its own call UI (grid, avatars, volume sliders) instead of embedding the VDO.Ninja web app. There is no server of our own: the pages are static files, and the only outside services are VDO.Ninja's signalling server (to introduce peers) and its relay (TURN) servers when a direct connection is impossible.

Version 0.1 planned to embed VDO.Ninja's own app in an iframe. Version 0.2 switches to the SDK; the reasons are in §5.1 and §13.

The launcher is kept. The two can be used together (the launcher opens the GM console and OBS) or separately. Which one the GM ends up relying on is **Open** (§12).

## 2. Problem and wishes

### 2.1 Today's problems — confirmed by the GM (2026-12-13)

- **Art.** Art and maps are shown by streaming a Draw.io or Excalidraw tab. Players see a video of the tab, not the images themselves, and often several images are needed at once.
- **Dice.** Rolls happen in Discord, a separate app players must keep open. The GM also needs **hidden rolls** that players do not see.
- **Music.** Music comes from YouTube Music (YouTube in earlier notes) and reaches players through a second VDO.Ninja link that shares the YouTube tab. Players cannot see what is playing; the GM wants to show the current song.
- **Voice.** The GM would like to change their voice for NPCs.

### 2.2 What the GM wants — stated on 2026-12-15

In the GM's words, condensed. These are the goals the rest of the document serves.

**Setup.** Easy for the GM and for players, with **presets** for the common cases: good video, good audio, "no audio" for a feed that is only for watching. Most of the time nobody should have to think about them, but the GM can change any detail and add their own presets. Good defaults, simple UI, but expandable, possibly through **plugins**.

**Serverless.** Peer to peer, or hosted by the GM, or a mix. No server to run.

**Players** join **by link in a browser**, plug and play, and can:

- see and hear the other players and the GM;
- hear the music the GM plays and **set its loudness for themselves**;
- **type in a chat** and **roll dice**;
- see the **board** with art or schematic drawings;
- optionally **draw on the board** themselves (the GM is not sure about this one);
- set an **avatar image** that shows when their camera is off.

**The GM** has everything players have, plus:

- picks the music and **optionally shows its title** to players;
- **streams everything to OBS**, either as one combined video and audio stream or as **separate per-person streams** for editing later;
- can give someone else a **link to record or to watch** (spectator or recorder);
- adds art and drawings to the same board players see;
- **shares a screen, window or tab** when needed;
- optionally **sees and edits their Markdown notes**;
- optionally **chats with those notes** through an LLM, and even has the system **listen to the players** and give what they say to the LLM as context. The GM calls these advanced features.

### 2.3 Carried over from today's setup and v0.1, not in the 2026-12-15 list

The GM asked whether anything they use today was missing from their list. These are kept as requirements unless the GM drops them:

| Item | Where it comes from | Kept as |
|---|---|---|
| **Hidden GM rolls**, reveal later, and **roll to GM** | v0.1, the GM's own request (2026-12-13) | Decided, §7.7 |
| **Board tabs** prepared per scene | v0.1 scenario C | Decided, §7.3 |
| **NPC voice effects** (EasyEffects planned) | Launcher PRD §17.1 | Open, §7.9 |
| **Fixed personal link per player** | Launcher PRD §17.1 | Decided, principle 6 |
| **Obsidian vault** with the campaign notes, used live during sessions | Discussion of 2026-12-13 | Notes panel, §5.6 and §7.11 |
| **Multi-monitor GM layout** | v0.1 principle 11 | Decided, §5.8 |
| **Late joiners and reloads get the current state** | v0.1 principle 10 | Decided, §5.3 |
| **YouTube Music as the GM's music source** (without tying the app to it) | Launcher PRD §17.1; GM, 2026-12-15 | Decided, §7.8 |
| **OBS recording per game**, own OBS scene per game | Launcher PRD §17.4 | §7.10 |
| **Discord** (dice bot today; the GM uses the desktop app) | Launcher PRD §3.2 | Stays as a fallback until the dice and chat are trusted in real sessions |

## 3. Principles

1. **Built on the VDO.Ninja SDK, not on the VDO.Ninja app.** Calls, video, audio and data go through the SDK; the app draws its own UI. *Why:* see §5.1. Streams published by the SDK can still be watched with ordinary VDO.Ninja links (§5.4), so VDO.Ninja's own viewer, scene and OBS features remain available where they help.
2. **No server of our own.** Static files only. State travels between browsers over WebRTC data channels. The hosted signalling and relay servers are accepted (§5.2), and can be replaced by self-hosted ones later. *Why:* the GM asked for serverless (2026-12-15), and a server is one more thing to run, pay for and keep alive (principle 9).
3. **Reuse before building, but only when it simplifies.** Don't reinvent the wheel: use an existing project when it is (a) good and mature, (b) fully open, so the GM can fork and tweak it if really needed (an OSI licence such as MIT, Apache or MPL, no licence keys, watermarks or closed parts), and (c) a true fit that makes this project *simpler*. If adopting it adds more glue, configuration or moving parts than it saves, write the small thing instead. Excalidraw for the board passes this test; tldraw fails (b) (§7.3). *Stated by the GM on 2026-12-13; applies to every choice of library or tool.* One accepted exception: Obsidian itself is closed source; the GM keeps using it as the notes editor and would accept it as a host application (§5.7). Anything built into this project must still be open.
4. **Simplicity over power.** Same preference as the launcher (launcher PRD §17.1): fewer moving parts, even if a manual step remains.
5. **GM-only stays GM-only.** Director-level controls, room passwords, hidden rolls and GM notes never reach a player's page.
6. **Each player keeps a fixed personal link.** As today; the link now opens the player page.
7. **Nothing is lost.** Screen and tab sharing remain available as a fallback for anything the board cannot do.
8. **Rich for the GM, light for players.** The GM side carries the features (board editing, art, hidden rolls, music, voice, notes). Players get a simple page.
9. **As few moving parts as possible.** Count every app, plugin, server, window and manual step the GM must start or keep alive. Prefer the option with fewer of them, even at some cost in features.
10. **Smooth experience.** No per-session setup prompts once configured; a reload or late join restores the current state; switching what players see is one action.
11. **Multi-monitor GM UI.** The GM side can be split across several windows on several screens, and the layout is remembered between sessions.
12. **Extendable without touching the core.** New capabilities are added as plugins; the core does not change (§5.9). Promoted from "soft goal" in v0.1 because the GM asked for plugins on 2026-12-15.
13. **Good defaults, everything tweakable.** *(Added 2026-12-15.)* Every setting has a default that works for a normal session, grouped into presets (§7.2). Advanced settings are one click away, never in the way.
14. **Plug and play for players.** *(Added 2026-12-15.)* A player opens a link, allows camera and microphone, and is in. No install, no account, no settings they must understand.
15. **Write down the reason with every decision.** *(Added 2026-12-15 at the GM's request.)* A decision without its reason cannot be revisited safely.

## 4. Users and scenarios

**GM.** Opens the GM side before the session, controls what players see, rolls dice openly or in secret, runs music, streams to OBS.

**Players.** Open their personal link, see and hear everyone, see the board, chat, roll dice, see what music is playing and set its volume.

**OBS.** Captures a combined view, or each person separately (§7.10).

**Spectator or recorder.** Someone the GM gives a watch-only link to (§7.10).

Core scenarios:

- **A. Show art.** The GM drops three images on a board tab and arranges them; every player sees exactly that arrangement, sharp, within a second.
- **B. Explain with a sketch.** The GM draws a quick map with a brush on a tab; players watch it appear.
- **C. Prepare tabs.** The GM has tabs prepared per scene ("Tavern", "Map", "Suspects") and switches between them during the game.
- **D. Roll in the open.** A player rolls 2d6+1; everyone sees the result in the log.
- **E. Roll in secret.** The GM rolls a hidden check. Players see nothing, or only that the GM rolled. The GM may reveal the result later.
- **F. Roll to the GM.** A player rolls something only the GM should see.
- **G. Music.** The GM starts a track in YouTube Music (or any music site); players hear it and see "Now playing: <title>". *(2026-12-15)* A player finds it too loud and turns the music down for themselves only.
- **H. Join.** *(2026-12-15)* A new player gets a link, opens it, picks a name and avatar, allows the microphone and is in the session. Defaults are right; they change nothing.
- **I. Camera off.** *(2026-12-15)* A player turns the camera off; the others see the player's avatar image in that tile.
- **J. Chat.** *(2026-12-15)* A player posts a link or a note in the chat; everyone sees it, including people who joined later.
- **K. Record for editing.** *(2026-12-15)* The GM records a combined view and, separately, each person's video and audio, to edit later.
- **L. Spectator.** *(2026-12-15)* The GM sends a friend a watch-only link; the friend sees and hears the session but is not seen or heard.
- **M. Share a window.** *(2026-12-15)* The GM shares a PDF or a website window; players see it large in place of the board.

## 5. Architecture

### 5.1 Base: the VDO.Ninja SDK — **Decided 2026-12-15**

**Decision.** The app is built directly on the VDO.Ninja SDK ([`@vdoninja/sdk`](https://www.npmjs.com/package/@vdoninja/sdk), MPL-2.0; repository <https://github.com/steveseguin/ninjasdk>, API at `docs/api-reference.md`). It does **not** embed the VDO.Ninja web app in an iframe, as v0.1 planned.

**Reasons** (from the discussion of 2026-12-15):

- **The wishlist is mostly UI the iframe would fight.** Avatar images when the camera is off, a per-player music volume slider, the app's own layout around the board, quality presets, and plugins all need control over how each stream is shown and what is published. With the iframe that control is indirect: URL flags and `postMessage` commands to an app whose layout and behaviour belong to someone else. The GM called that approach "hacky".
- **The SDK gives the needed parts directly:** join a room, publish a `MediaStream` the page builds (so the page owns the camera, microphone, music and processed-voice tracks), receive each remote track separately (so each gets its own `<video>`/`<audio>` element, volume and avatar fallback), send data to everyone or one peer (chat, dice, board, hidden-roll routing), set bitrate, codec, resolution and frame rate per publish (presets), and replace tracks mid-session (camera on/off, voice effects).
- **Nothing that depends on VDO.Ninja's own features is lost.** Streams published by the SDK can be watched with ordinary VDO.Ninja viewer and scene links when room, password, salt and signalling host match (SDK README, "Audio/video" example). So VDO.Ninja's OBS scene links, per-stream views and spectator links remain available (§7.10).
- **Licence fits principle 3.** MPL-2.0 is an OSI licence; changes to the SDK's own files must stay open, the app's own code is unaffected.

**Accepted costs** — the GM accepts these knowingly:

- **The call UI and its robustness must be rebuilt.** VDO.Ninja's app has years of handling for device selection, reconnects, bandwidth adaptation, echo problems and odd browsers. The SDK has no UI; everything a player clicks is this project's code. *Why accepted:* the GM prefers more boilerplate to more hackiness ("more complicated, more boilerplate, but less hacky"), and the UI needed is small (a grid, a few buttons).
- **A young library with one maintainer.** First npm release 2025-08-18, version 1.6.2 on 2026-12-15, maintained by Steve Seguin (who also maintains VDO.Ninja). APIs may change between versions. *Mitigation:* pin the version; keep all SDK calls behind one small module of our own (§5.9 core) so an API change is fixed in one place; MPL allows forking.
- **Hosted signalling with limits.** The SDK uses VDO.Ninja's signalling server by default. Its README states rate limits ("excessive requests are throttled/blocked"), about **80 connections per room**, and that direct WebSocket access to the handshake server is not approved (use the SDK). The service is run by one person under VDO.Ninja's terms. *Why accepted:* it is the same dependency the group already has on VDO.Ninja today; a session is about 6 people, far under the limits; the server only introduces peers and never carries media or game state. *Escape hatch:* the native SDKs ship a small compatible signalling server for LAN and offline use, so self-hosting is possible later (**to verify** for browser use).
- **Full-mesh upload cost** (§5.2). *Why accepted:* VDO.Ninja rooms work the same way today, so it is not a new cost, and presets (§7.2) keep it in check.

**Rejected: embedding the VDO.Ninja app (v0.1 plan).** Less code for the call itself, but every wish in §2.2 that touches the call would be a workaround through URL flags and `postMessage`. **Rejected: a separate throwaway spike to compare both.** The GM chose to "try the SDK route and see where it goes" instead; if the SDK fails, §10 lists what would trigger a rethink.

### 5.2 Topology: who connects to whom — **Decided at the level of shape**

- **Full mesh for media.** Each participant publishes one stream (camera and microphone) and views every other participant's stream. With the GM, five players and one OBS view, each person uploads their stream about six times. *Why:* no server can mix or forward streams (principle 2), and VDO.Ninja rooms already work this way today, at the same cost. Presets (§7.2) set the bitrate so the total fits a home upload.
- **Extra streams are separate publishes.** Music, screen share and (later) a processed NPC voice are their own streams with their own IDs, not extra tracks mixed into the camera. *Why:* a separate stream gets its own volume slider on every player's side (the per-player music volume of §2.2), can be shown or hidden on its own, and can be recorded on its own (§7.10).
- **Data over the same connections.** Chat, dice, board and music titles go over the SDK's data channels: to everyone, or to one peer by its ID (roll to GM, hidden information). *Why:* no extra transport, and peer-targeted sending is what the privacy rules (§7.14) need.
- **Signalling and relay — Decided 2026-12-15: use VDO.Ninja's hosted servers.** Browsers cannot find each other on their own: before a peer-to-peer connection exists, something must pass the first connection offers between them (signalling), STUN tells each browser its public address, and TURN relays traffic when two home networks cannot connect directly. VDO.Ninja runs all three for free, and the SDK uses them by default. They only introduce peers (and relay encrypted traffic when needed); media and game state never go through a server of ours. Options considered with the GM:

  | Option | What it means | Verdict |
  |---|---|---|
  | **1. VDO.Ninja's hosted servers** | Nothing to run. Same dependency the group already has today. | **Chosen.** |
  | **2. Self-hosted signalling** (a small server, or on the GM's PC) | Players must reach it: a port forward or a tunnel such as Tailscale, plus own STUN/TURN for hard networks. | **Fallback**, if VDO.Ninja changes its rules or limits. The native SDKs ship a compatible signalling server (**to verify** for browser use). |
  | **3. No server at all** (manual copy-paste of connection codes between people) | Truly serverless WebRTC. | **Rejected:** every player would have to exchange codes with every other player each session; breaks principle 14 (plug and play). |

  **What the SDK uses by default, and the rules that come with it** (SDK README, "Usage Guidelines", checked 2026-12-15):

  - *Signalling:* VDO.Ninja's handshake server, reached only through the SDK.
  - *STUN:* public servers, Google's and Cloudflare's by default (not VDO.Ninja's own); configurable with `stunServers`.
  - *TURN:* VDO.Ninja's relays, fetched automatically (`turnServers: null`); can be disabled, forced, or replaced with our own.
  - *Rules:* connect only through the SDK (direct WebSocket connections to the handshake server are blocked, and its protocol may change without notice); **only WebRTC handshake data may pass through their server**, so chat, dice, board and every other app message must go over the peer-to-peer data channels (which is already the design, §5.2–§5.3); excessive requests are throttled (higher limits on request); about 80 connections per room, viewer limits may apply; VDO.Ninja's terms of service apply.
  - *Design consequence:* the app must never use the signalling connection as a message bus, and must not reconnect in a tight loop (rate limits). Keep this in the core's SDK wrapper (§5.9).

  *Why option 1 (GM, 2026-12-15):* "I like this idea, so I shouldn't worry about this part" — it removes networking from the GM's concerns entirely, it adds no moving part (principle 9), and VDO.Ninja is already relied on today. *Accepted cost:* the hosted-signalling limits listed in §5.1.
- **"P2P, GM-hosted, or hybrid" (GM's question of 2026-12-15).** **Proposed answer: hybrid.** Media and data are peer to peer; the GM's browser is the **authority for shared state** (§5.3). The GM does not run a server, but the GM's page is the one source of truth while the session runs.
- **Later, only if upload becomes a problem:** route video through a forwarding service (the SDK supports WHIP/WHEP, for example to Meshcast), at the cost of a hosted dependency. Not planned.

### 5.3 Shared state and late joiners — **Proposed**

- **The GM's page holds the current state** of everything shared: board tabs and the active tab, what is on screen (board, stage, shared window), now-playing title, recent chat and open rolls, player names and avatars it has seen.
- A peer that connects or reloads asks the GM for a **snapshot**; each plugin supplies its part (§5.9).
- Players' own changes (a chat message, a roll, a drawing if allowed) are sent to everyone; the GM's copy is what late joiners receive.

*Why the GM and not a shared, merged state (for example a CRDT library such as Yjs):* the GM is present for the whole session by definition, there is one editor of most state (the board), and a single authority is far less code and fewer libraries (principles 3 and 4). *Accepted cost:* if the GM's page is closed, late joiners get no state until it is back. **Revisit if** players get real editing rights on the board (§7.3), where concurrent edits would need merging.

### 5.4 Links, configuration and hosting — **Proposed**

- **Room settings in the link.** Room name, password and the player's identity are carried in the link (in the fragment after `#`, which browsers do not send to the web host). They are never stored in the repository. *Why:* same rule as the launcher (launcher PRD §17.3), and the fragment keeps the room password off the host's logs.
- **Password on the join screen.** If the room needs a password and the link does not carry it (or carries a wrong one), the join screen asks for it (UI.md §1). *Why:* lets the GM share a link without the password and give it separately.
- **One personal link per player** with a fixed stream ID, so OBS and the GM can address each person by the same ID every session (scenario K, principle 6).
- **Encryption key.** The SDK encrypts signalling with the room password (and a salt). The VDO.Ninja links that view the same streams (§7.10) must use the same password, salt and signalling host. **To verify:** exact salt and host values so VDO.Ninja links and the app see each other.
- **Hosting.** A static site served over HTTPS (browsers allow camera and microphone only on HTTPS or `localhost`). **Open:** where (§12).
- **Launcher.** Its invitations carry the player-page links instead of plain VDO.Ninja links; nothing else changes (§9).

### 5.5 Shape of the GM side — **Lead option chosen; details open**

The player page is a static web page in every option below: players never need Obsidian or an install. The options differ only in where the GM works.

**Lead (GM's preference, 2026-12-13): the GM's own app that shows the Obsidian notes** (option 1 below, §5.6). Obsidian's window cannot be embedded in another app, so the app reads the vault's Markdown itself and renders it; Obsidian stays the editor.

| Option | What it is | Status |
|---|---|---|
| **1. Own GM app** | One app with board, dice, music, voice and a notes panel, split across windows as the GM likes. Notes are read from the vault and rendered with wikilinks, images and search, with an "open in Obsidian" (`obsidian://`) button for editing. | **Lead.** §5.6 |
| **2. Own app beside Obsidian** | The same app without a notes panel; Obsidian open next to it. | Stepping stone: the notes panel can come after the other features. |
| **3. Inside Obsidian** | Obsidian is the console, extended by a bridge plugin. | Alternative. §5.7 |
| **4. Desktop wrapper** | Option 1 wrapped as a native app. | Only if the browser falls short; see §5.6 on Tauri. |

### 5.6 Lead: the GM's own app

**Where it runs. Proposed: an installed Chromium web app** (Chromium's "Install app", which gives it its own windows with no browser tabs or address bar). Reasons:

- Chromium has the best WebRTC, which the SDK needs.
- An installed app keeps folder access between sessions: once the GM picks the vault folder, Chromium's File System Access API remembers it with no prompt each time (Chrome 122 and later; <https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api>).
- No install step beyond Chromium, which is already used. Still a static site, no server (principle 2).

**Desktop wrappers.** Tauri uses WebKitGTK on Linux, where WebRTC is off by default and needs a custom build (**to verify**, as of 2026; <https://github.com/tauri-apps/tauri/discussions/8426>), so WebRTC inside a Tauri app is a real risk. If a wrapper is ever needed, Electron (bundles Chromium, MIT) avoids that, at the cost of size. Neither is planned.

**Notes panel.**

- Reads the vault folder (read-only). Builds an index of note names so `[[wikilinks]]` resolve the way Obsidian resolves them (by note name, anywhere in the vault).
- Renders Obsidian-flavoured Markdown: wikilinks, embedded images (`![[image.png]]`), embedded notes, callouts, tables, frontmatter hidden or shown as properties.
- Search across notes in the browser.
- "Open in Obsidian" button per note (`obsidian://open?vault=…&file=…`).
- A note's image can be sent to the board or stage in one action (scenario A).
- Read-only by design: Obsidian stays the only editor, so there is no risk of two programs writing the same files.

**Renderer. Proposed, under principle 3:**

| Piece | Choice | Why |
|---|---|---|
| Markdown core | [unified / remark](https://github.com/remarkjs/remark) with remark-gfm and rehype (MIT) | Mature, widely used, plugin-based; Obsidian syntax is added as plugins rather than a fork. |
| Obsidian syntax | One of [remark-obsidian-md](https://www.pkgstats.com/pkg:remark-obsidian-md) (wikilinks, embeds, callouts, highlights) or [remark-obsidian](https://awesome.ecosyste.ms/projects/github.com%2Fheavycircle%2Fremark-obsidian) (callouts, links, embeds), plus [remark-obsidian-callout](https://www.github.com/escwxyz/remark-obsidian-callout) if callouts need more | Small packages, single maintainers: **to verify** licence, maintenance and output on the GM's real notes before choosing. If none fits, a small own plugin for wikilinks and embeds (link resolution against the vault index is the app's job anyway). |
| Search | [MiniSearch](https://github.com/lucaong/minisearch) (MIT) | Small, in-browser full-text search; no server. |

Rejected: full Obsidian publishing tools such as Quartz (a whole static-site generator; too much for a panel) and Obsidian itself (cannot be embedded).

**Multiple windows.** Own work in this option (§5.8): one hub window holds the SDK connection, panel windows talk to it through `BroadcastChannel`, and Chromium's Window Management API places them on screens and restores the layout.

### 5.7 Alternative: inside Obsidian

Was the leading candidate until the GM chose their own app (2026-12-13). Kept as the fallback if the own app proves too much work. Items marked **to verify** are from documentation or forum reports, not tried.

**What is reused.** The GM vault (`remote_notes/`) already holds the campaign notes and art. It does not have the Excalidraw or dice plugins installed yet.

| Need | How it would work | Notes |
|---|---|---|
| Board | The [Obsidian Excalidraw plugin](https://github.com/zsviczian/obsidian-excalidraw-plugin) (MIT). Each prepared board is an Excalidraw file in the campaign folder; **switching files is switching tabs**, so tabs come for free and live with the notes. | Since plugin version 2.25 a script or plugin can subscribe to scene changes in a view through ExcalidrawAutomate (**to verify**: exact API). The bridge forwards changed elements; the player page renders them with plain Excalidraw in view mode. Obsidian-only elements (embedded notes, links to vault files) would not render for players. |
| Images on the board | Images are vault files, so players' browsers cannot load them by link. The bridge must send image files over the data channel in chunks, once per session or on first use. | This moves "images over the data channel" (§7.3, later step) into the first board step. |
| Dice | An open dice plugin with an API for other plugins, for example [Dice+](https://community.obsidian.md/plugins/dice-plus) (MIT, emits an event per roll), or a few lines of own code. | **Hidden GM rolls are the natural default:** a roll in Obsidian stays local unless the GM sends it. The bridge offers "roll for everyone", "roll in secret" (optional notice) and "reveal". Players still roll on the player page; roll-to-GM results show in the bridge's log. |
| VDO.Ninja | The bridge joins the room as a **data-only peer** (the SDK's `announce()` with no media; it also runs in Node, so it should run inside Obsidian, **to verify**). The GM's camera, microphone and screen sharing stay in Chromium as today. | Avoids media in Obsidian: forum reports say `getDisplayMedia` (screen sharing) fails inside Obsidian, and camera or microphone in embedded pages is unreliable. |
| Music | YouTube can play in an Obsidian pane, but its sound cannot be shared to VDO.Ninja from there. So either music stays in Chromium as today (now-playing then comes from a small Chromium page or a field the GM types), or Obsidian's sound is routed to VDO.Ninja through a PipeWire virtual device (launcher PRD §17.8, untested). | Weakest point of option 3. |
| Voice | A plugin runs with Node access, so the bridge can start EasyEffects and load presets directly (`easyeffects -l <preset>`, **to verify**). | Option A of §7.9 without a separate helper or localhost server. |
| Tab-share fallback | Stays in Chromium. | Unchanged. |

**Work.** The player page is the same as in the other options. The GM side is one TypeScript Obsidian plugin (the bridge) instead of a whole console, plus image transfer. Board editing, tabs, note-taking and dice UI come from Obsidian and its plugins.

**Risks.** Depends on two third-party plugins' APIs staying stable; Excalidraw element compatibility between the plugin's fork and the plain Excalidraw on the player page (**to verify**); music path.

**Suggested next step, not decided:** a spike in a test vault: the bridge joins the room data-only and sends one Excalidraw change and one dice roll to a bare player page.

### 5.8 Multiple windows and screens per option

Requirement: principle 11. Assessment as of 2026-12-13.

| Option | How the GM UI splits across windows | Effort and moving parts |
|---|---|---|
| **1. Own GM app (lead)** | Each panel can be opened as its own browser window. One window (the hub) holds the SDK connection; the others talk to it through `BroadcastChannel`, which works between same-origin windows with no server. Chromium's Window Management API can place windows on chosen screens and restore the layout, after a one-time permission. | Own code for the hub, panel windows and layout memory. If the hub window is closed, the others lose the room until it is reopened. Few moving parts: one browser, one site. |
| **2. Own app beside Obsidian** | Obsidian on one screen, the app on another. Splitting the console further needs the same work as option 1. | Covers two screens for free; more needs option 1's work. |
| **3. Inside Obsidian** | Built in: any Obsidian tab can be popped out into its own window and placed on another screen, and the core Workspaces plugin saves and restores layouts. The bridge's own panels (dice log, now playing) are normal Obsidian views and pop out the same way, as long as the plugin is written for pop-out windows. | Multi-window costs almost nothing. Moving parts: Obsidian, the Excalidraw plugin, a dice plugin or own dice code, the bridge, and Chromium for camera, microphone, music and screen sharing. |
| **4. Desktop app (Tauri)** | Native multi-window with full control of placement. | Most work. |

**Effect on the comparison.** Multi-window support is free in option 3 and is real work in option 1. Option 1 has fewer moving parts (one browser and one site); option 3 adds Obsidian plugins but no servers. The GM chose option 1 (2026-12-13) and accepts building the multi-window part.

**Player view window — Decided 2026-12-15 (GM: "I want to check sometimes what players see exactly").** An option, not always on: a "Player view" button in the cockpit opens it, and closing it changes nothing. The GM's wish: "notes on one monitor, player view on the other". Besides the panel windows above, the GM can open a **player view**: exactly what players see right now (board or screen in the centre, the faces, the music banner), view only. It shows the table layout set by the GM ("Follow GM"); a player who overrides the layout for themselves sees the same content arranged differently. It is the same watch-only page as the OBS combined view (§7.10), opened from the cockpit and fed by the hub window, so it costs almost nothing extra. *Why:* the GM's own cockpit shows the editor and prepared tabs, not what players see; a second screen with the real player view removes the guesswork, the way a physical GM screen keeps notes on one side and the table on the other. *How it works in a browser:* each window is an ordinary browser window that the GM drags to a monitor once; Chromium's Window Management API can then remember and restore the placement after a one-time permission. No desktop app is needed.


### 5.9 Plugins — **Decided 2026-12-15** (was "modules, tentative" in v0.1)

The GM asked for plugins on 2026-12-15 and confirmed the overall shape the same day: **the SDK for chat, video and audio; a plugin system for features such as dice; embedded Excalidraw for art and as a playground for players.** The v0.1 sketch is now the plan. It stays as small as below until there is a reason to grow it.

**Core.** The core does four things and nothing else:

1. holds the SDK connection (the only code that calls the SDK, so an SDK API change is fixed in one place; see §5.1 accepted costs);
2. shows the call: the grid of people with avatars and volume (§7.1);
3. routes messages between plugins and peers;
4. collects snapshots for late joiners (§5.3).

It knows no feature by name.

**Plugin.** Each feature (board, dice, chat, now playing, stage, later voice, notes, LLM tools) is one plain JavaScript module that registers:

- its **message types**, namespaced (`dice.roll`, `dice.reveal`, `board.update`, `music.nowPlaying`), with a handler for each;
- its **UI**: a panel for the GM side and, if players need one, a panel for the player page;
- optionally a **snapshot** function, so the core can hand its current state to a late joiner;
- optionally **settings** with defaults, shown in the settings screen (principle 13).

Sketch of the whole interface:

```js
export default {
  id: "dice",
  messages: {
    "dice.roll":   (msg, ctx) => { /* add to the log */ },
    "dice.reveal": (msg, ctx) => { /* show a hidden roll */ },
  },
  gmPanel(el, ctx) { /* build the GM controls */ },
  playerPanel(el, ctx) { /* build the player view */ },
  snapshot(ctx) { return { recentRolls: [] }; },
};
// ctx.send(type, payload, {to}) sends to everyone or one peer;
// ctx.isGM says which side the plugin runs on;
// ctx.streams gives access to local and remote media (for voice, recording, transcription plugins).
```

**Turning plugins on and off — Decided 2026-12-15.** The GM can switch each plugin on or off from a settings screen on the GM side, without editing code: for example their own LLM plugins, notes plugins, a dice plugin, and later others. The choice is remembered between sessions (**Proposed:** per game, so a campaign without LLM use never loads it). Plugins that have a player part are switched for the whole table: when the GM turns one off, it disappears from the player pages too (the GM sends the list of active plugins as part of the snapshot, §5.3). *Why (GM, 2026-12-15):* "so I can turn on/off my own LLM plugins, plugins for my notes, plugins for dice-bot and stuff" — the GM wants to run only what a given session needs, which also keeps the session's moving parts to what is in use (principle 9) and keeps GM-only experiments out of the way of normal play. *Consequence for the core:* a plugin must work, and must not break others, whether it is on or off; nothing in the core may depend on a specific plugin.

**Where the switches live — Proposed 2026-12-15 (GM asked for a plugin view in the GM settings).** Three places, each with one job:
- **GM settings → Plugins:** the full list of plugins the app knows about, each with a one-line description, where it runs (table or GM only), whether it is built in or the GM's own, an *installed* switch (off = never loaded anywhere), a *new games* default, and the plugin's own settings (for example the LLM's model choice and API key, kept on the GM's computer only).
- **Games screen:** on or off for one game, saved with the game (above).
- **Cockpit "Plugins" menu:** on or off right now, for this session only.
*Why:* the GM wants one place to see and manage every plugin; separating "available at all", "used in this game" and "used right now" means a campaign that never uses the LLM never loads it, while a quick experiment mid-session doesn't change the saved game. Plugin settings live with the plugin, not scattered over other screens. Plugins that touch players' data (listening) still ask every player to agree before they start (§7.12).
Sketch: [mockups/](mockups/README.md), board 8.

**Loading.** The core loads a fixed list of plugins (one line per plugin), like the launcher's `components/__init__.py`. GM-only plugins are loaded only on the GM side and never shipped in the player page's list. No dynamic loading from outside the repository, no versioning scheme until a second author needs one. *Why:* the GM wants plugins to keep the core clean and to add advanced features (notes, LLM) without touching it; a fixed list is the smallest thing that does that (principle 4), and keeping third-party code out avoids a security surface on a page that has camera and microphone access.

**If the GM side moves into Obsidian (§5.7).** Obsidian is already a plugin system, so the GM-side split can be either one bridge plugin containing these plugins (simplest; one thing to install), or the bridge as a core Obsidian plugin exposing `register(plugin)` to other small Obsidian plugins (more moving parts). The first is the default. The player page uses the same plugins in either case, so a feature is written once for both sides.

**Open:** whether plugins exist from the first slice or after three or more features. Leaning: from the start, because chat and dice are two plugins already in the first slice.

### 5.10 Games, sessions and GM settings — **Requirement decided 2026-12-15; storage and session details Open**

The GM asked (2026-12-15) to create and store **games**, with **sessions** inside them, and to have **global GM settings** "similar to VDO.Ninja host settings".

**Game — Decided as a requirement.** A stored object the GM creates once per campaign, holding:

- the **room** (name and password) and the **player list**, each player with a fixed, more or less permanent personal link (principle 6);
- **per-game settings**: default presets for players and the GM (§7.2), which plugins are on (§5.9), music defaults, the OBS layout;
- the game's **boards** that outlive a single session (maps, recurring art), and a pointer to the campaign's notes folder in the vault (§5.6).

*Why:* the GM runs several campaigns (Samosbor, Frostpunk) with different players and setups, and players should keep the same link for the whole campaign, so nothing about a game should be re-entered each session. The launcher models the same idea with one private preset file per game (launcher PRD §17.3), but the web app keeps its own game files (see "Not connected to the launcher" below).

**Games, files and sessions: the GM's structure — Proposed by the GM, 2026-12-16** (GM's own outline, wording tidied; "Dunno" on logging noted below):

- **Choose a game.** The GM side opens on a list of games; everything below belongs to one game. *Why:* several campaigns with different players and setups (above).
- **Game settings:** general settings for the whole game, for example the **room password**, plus the players and per-game settings listed above.
- **A game has one or more sessions.**
- **A game has its own files:** text files (Markdown notes), Excalidraw boards and **images** (GM, 2026-12-16: "mb also images"), a library for the whole campaign. In the live view the GM chooses what to show with **one drop-down: Board / Image / Screen / Nothing** (GM, 2026-12-16; UI.md §3b item 1). **Open:** whether the earlier "board and screen side by side" (§7.13a) stays as an extra option. *Why:* maps, NPCs and handouts recur across sessions.
- **A session has its own files, or files taken from the game's list.** **Open:** "taken from the game" = a **link** (edit it once, every session sees the change) or a **copy** (the session keeps its own version)? Claude's recommendation: **link by default, with "Make a session copy"** when a session needs its own variant (for example the map after the building burned). *Why:* most reused files (NPC notes, the city map) should stay in one place; a copy is the exception.
- **Each note has a kind / audience:** a **GM note** (only the GM), a **player note** (a player's own, PRD notes model in UI.md §2c), a **handout / shared note** (sent by the GM to one player or all, read-only or editable), "or something" (GM). **Open:** the exact list.
- **Logging:** each session saves a log of what happened **if the game's or session's settings say so** (GM: "Dunno"). This qualifies the earlier decision that everything is logged (§7.6a). Claude's recommendation: **on by default** in the game settings, with a per-session switch to turn it off (for example a session zero or a test call). *Why:* the GM wanted exact replay, which only works if the log is there before anyone thinks to turn it on; an off switch covers sessions nobody wants recorded.
- Mockup: board "GM · 3c · Games, files and sessions" (UI.md §3b item 12).

**Session — Open (GM: "dunno"); partly decided 2026-12-15: each session has its own, unique title, and its board tabs are prepared in the session settings** (GM, 2026-12-16: a GM screen with all sessions of the game, where tabs are added, renamed, deleted and .excalidraw files uploaded; not in the live tab bar; UI.md §3b item 12, board "GM · 3c"). Board tabs have three edit levels: locked (nobody), GM edits (default), players edit too; during play a "✎ players" checkbox per board in the drop-down, locked set on the prep screen (UI.md §3b item 11); this settles the open question of player drawing per tab. The top bar shows the game's name and the session's title, for example "SAMOSBOR 2 · Session 14: The Knock Below the Stairs" (UI.md §2c). *Why (GM):* the game name alone does not say which evening this is; a session title helps players orient and labels the session's log and recordings (§7.6a, §7.10). A dated entry inside a game. Proposed content: its own **board file(s)** (Excalidraw scenes prepared for that session, plus what was drawn during it), the session's chat and roll log, and notes such as the tracks played. *Why it might be worth having:* prepared scenes per session ("Tavern", "Map", "Suspects", scenario C) and a record of what happened, for recaps and video editing. *Why it might not:* it adds a layer the GM must manage; game-level board tabs may be enough. Questions for the GM: is a session just "a set of board tabs plus a log", or more? Are boards copied from the game into each session, or shared?

**GM global settings — Decided as a requirement.** Settings that apply to every game, kept on the GM's machine: devices (camera, microphone, speakers), the GM's own default preset, the plugin list and their settings (LLM keys, notes vault location), window layout across screens (§5.8), and host-level controls in the spirit of VDO.Ninja's director page: who may share screen, mute or remove a player, whether players may draw (§7.3), whether "GM rolled in secret" notices are shown (§7.7). *Why:* VDO.Ninja's host settings are what the GM uses today to control the room; the app needs the same controls in its own UI because there is no director page in the SDK model (§14). Private values (keys, passwords) never go into the repository.

**Player settings — Decided as a requirement 2026-12-15.** Each player has a few settings of their own, kept small (principle 14):

- **display name** (pre-filled from the link if the GM set one, editable);
- **avatar image** shown when the camera is off (§7.1);
- **basic audio and video:** camera, microphone and speaker choice, camera and microphone on or off at join, and a quality preset from the built-in list (§7.2), for example Low bandwidth on a weak connection;
- their own **volume levels** for each person and for the music (§7.1).

**Stored on the GM's side, in the game — Proposed 2026-12-15 (revised the same day).** The game's settings (above) hold a record per player: name, avatar image, quality preset, whether camera and microphone start on or off. When a player changes one of these, the change is sent to the GM's page over the data channel and saved in the game; when the player joins, the GM's page sends their record back. So a player's settings survive a new device or a cleared browser, and the GM can see and fix them before a session.

Only two things stay in the **player's own browser**:

- **device choices** (which camera, microphone and speakers), because device IDs only mean something on that one machine;
- **their own volume levels** for each person and for the music, because they depend on the player's speakers and room. (**Open:** these could also be saved in the game, keyed by player, if that turns out more convenient.)

*Why (GM, 2026-12-15):* a first draft kept everything in the player's browser; the GM did not like settings living only there ("not sure that I like that. Mb settings could be saved on host side, in the related to the game settings"). Keeping them with the game also matches the rest of the design: the GM's page is the authority for shared state (§5.3) and the game is the one place that describes the table. *Accepted costs:* the GM's page must be online for a player's change to be saved (until then the player's page keeps it and resends on the next connection); avatar images make the game folder somewhat larger. *Defaults and overrides:* the GM's game defaults apply until a player changes something; the GM can still force some settings for everyone (for example audio only) through host settings.

**Where it is stored — Decided 2026-12-16: a folder on the GM's machine, chosen in Game settings** (option B below; details Proposed). There is no server (principle 2), so games and sessions live on the GM's machine.

- **What goes in the folder (GM, 2026-12-16):** the GM's settings, every game (password, players, links, guest links, room video quality), the part of each player's settings that is kept on the GM's side (name, avatar and the like, see "Player settings" above), and the logs. Device choices and a player's own volume levels stay in that player's browser, as before.
- **Configured in Game settings (GM cockpit).** The page shows the current folder and a "Change folder…" button (mockup `V1Players.dc.html`, marker 15). On first run the app asks for a folder before the first game can be created. **Proposed:** one folder for the whole app, with one sub-folder per game, so the game picker simply lists what is in it; "Change folder…" switches to another folder and does not move files by itself.
- **The folder records its format version (GM, 2026-12-16: "save a version of a project, in case there would be breaking changes in the future").** Each settings file carries a `formatVersion` number and the app version that last wrote it. **Proposed behaviour:** an older format is upgraded on opening, after a copy of the old files is put aside; a format newer than the app is opened read-only with a clear message, never overwritten. *Why:* the file layout will change as features arrive (sessions, boards, notes); without a version number the app cannot tell an old game from a broken one, and a silent overwrite could destroy a campaign's links and passwords.
- **Remove game (GM, 2026-12-16).** Game settings has a "🗑 Remove game…" button (marker 14). It always asks first ("Are you sure?"): the dialog names the game and says what goes with it (its players, their links, guest links and the OBS link stop working; its logs). **Proposed:** the GM confirms by typing the game's name, and the game's sub-folder is moved to a `removed/` sub-folder instead of being erased, so a mistake can be undone by hand. *Why a confirmation:* removing a game cannot be taken back from inside the app, and players' links die with it. *Why not erase:* disk space is cheap, a lost campaign is not.
- *Why a folder and not browser storage (GM's requirement, with the reasons from the table below):* plain files can be backed up, synced, put under git and moved to another machine; they do not disappear when a browser profile is cleared; and settings living "on the GM's side, with the game" is what the GM asked for on 2026-12-15. *Accepted costs:* the GM side must run in Chromium (it already does, §5.6); one folder prompt on first run; the folder holds room passwords, so it must stay private and out of this repository.

Options that were considered:

| Option | For | Against |
|---|---|---|
| **A. GM's browser storage** (IndexedDB) | Nothing to set up. | Tied to one browser profile; lost if cleared; hard to back up or move between machines. |
| **B. A folder on disk**, opened once through the File System Access API and remembered (as for the vault, §5.6): one folder per game, JSON settings, `.excalidraw` board files | Plain files: easy to back up, sync, version with git, and open in Excalidraw itself. | Chromium only (the GM side already is); one permission prompt the first time. |
| **C. Inside the Obsidian vault** (B, with the folder in the vault) | Games, boards and notes in one place; the Obsidian Excalidraw plugin can open the boards. | Mixes app data into notes; vault sync carries it everywhere. |
| ~~**D. The launcher's private presets repository**~~ (`presets/`, TOML) | Already holds games, player links and room settings; already private and under git. | **Ruled out 2026-12-15:** the web app and the launcher are not connected (below). |

*Chosen 2026-12-16:* **B**, a folder on disk (which may sit inside the vault, option C; that is the GM's choice of folder). *Why:* plain files the GM can back up, sync and version with git; boards stay ordinary Excalidraw files; no dependence on one browser profile. The folder holds room passwords, so it must stay private and out of this repository, like the launcher's presets.

**Not connected to the launcher — Decided 2026-12-15.** The web app has its **own game files** and does not read the launcher's presets; the GM has "no such plans" to connect the two tools for now. *Why:* the two tools stay independent, so either can change or be dropped without breaking the other, and the web app needs no TOML reader or knowledge of the launcher's layout (principle 4). *Accepted cost:* while both tools are used, a game's room and player links exist in two places and must be kept in step by hand. **Revisit if** the GM keeps using both and the duplication becomes annoying.

**Guest links — Decided 2026-12-15 as a requirement (GM: "there should be ability to add guest link"); details Proposed.** Besides the fixed player links, the GM can create a **guest link** for someone who is not on the player list (a one-off player, a friend sitting in).

- Created from the game in one click; the GM chooses **joins as** (player who talks and rolls, or watch only) and **valid for** (this session only, or until revoked).
- A guest picks a name and avatar on the join screen; nothing is saved to the game unless the GM turns the guest into a player.
- **Proposed:** the GM approves a guest "at the door" (a knock in the People panel) before they see or hear anything. *Why:* guest links get forwarded more easily than personal ones.
- The GM can **revoke** a guest link at any time.
- *Why:* the GM's request; fixed personal links (principle 6) don't cover occasional people, and a spectator link (§7.10) can't talk or roll.
- With signed GM messages (§7.14) a guest link carries the same public key, so nothing changes there.

**Player links from a game.** The GM side generates each player's link from the game (room, password, player ID, optional preset) and copies it, like the launcher's invitations. The link stays the same for the whole game unless the GM regenerates it (for example to remove a player).

### 5.11 How big is this; core, core plugins, community plugins — **Tiers decided 2026-12-15; sizes are guesses** (GM asked: "assess how humongous this project is; make the core compact and move complexity to plugins")

**Honest size.** Everything in this PRD together is a large hobby project: very roughly **15–25 thousand lines** of TypeScript, by comparison with similar apps (a guess, not a measurement). The size comes mostly from a few features, not from the number of features:

| Part | Rough size | Hard because | Where |
|---|---|---|---|
| Call: join, publish, mesh, mute, devices, reconnect | 2–3k | Real-world WebRTC: devices, drops, rejoin, browsers | **Core** |
| Plugin host: register, UI slots, messages, on/off | 0.5–1k | Getting the interface right early | **Core** |
| Stage shell: centre slot, people strip, layouts, auto fallback | ~1k | Many layout cases | **Core** |
| Links, roles, GM authority, state snapshot | ~1k | Late joiners, GM page closed | **Core** |
| Game file: players, links, settings, plugin choices | ~1k | Storage choice (§5.10) | **Core** |
| Watch-only page (OBS combined, player view) | ~0.3k | Reuses the stage shell | **Core** |
| Chat; dice | 0.3k; 0.5k | Little; dice notation is a library | Core; core plugin |
| Screen share | ~0.3k | Little; the SDK publishes it | Core |
| Music (tab or input device, banner, tab video) | 0.5–1k | Capture quirks per OS | Core |
| Board (Excalidraw, tabs, live sync, images) | 2–3k | Sync and images over data channels | Core plugin |
| Character sheets | 0.5–1k | Concurrent edits | Core plugin |
| Notes (Obsidian vault rendering, search) | 1.5–3k | Wikilinks, embeds, callouts, folder access | Core plugin |
| LLM chat with notes; listening | 1k; 1.5k+ | Models, keys, transcription, consent | Community plugins |
| Multi-window GM side | ~1k | Hub window, window placement | Core (later) |
| Guests, signed GM messages, OBS per-person | ~0.3k each | Little | Small core additions |

**Three tiers — Decided 2026-12-15 by the GM** (replacing an earlier proposal of the same day that made everything except the call a plugin). The GM: "some features are core features: chat, music, video/audio streaming. Character sheets, notes and dice could be core plugins. Other: something like community plugins."

| Tier | What | Rough size | Ships | Can be switched off |
|---|---|---|---|---|
| **Core** | Call (video, audio, mute, devices, reconnect), **screen share**, **chat**, **music stream**; stage shell with layouts and automatic fallback; links, roles, GM authority and state; game file; watch-only page (OBS, player view); the plugin host itself | ~7–9k | Always | No |
| **Core plugins** | **Dice**, **character sheets**, **notes**; also the **board** (Excalidraw) | ~5–8k | With the app, maintained with the core | Yes, per game and live |
| **Community plugins** | LLM chat with notes, LLM listening, voice effects, music-name extension helpers, dice-bot variants, anything else (the GM's own included) | open | Separately; added by the GM | Yes |

- *Screen share counted as core* because it is part of "video/audio streaming" and uses the same publish path as the camera. *Board counted as a core plugin* because the GM did not name it; it is the biggest single feature and some sessions run fine on a shared screen. **To confirm** with the GM.
- *Why chat, music and streaming are core (GM's reasons as understood):* every session uses them; they are what "a table" is; making them optional adds switches nobody uses. They are also tightly tied to the call (music is an extra stream with per-player volume; chat shares the data channel and the log with GM messages).
- *Why dice, sheets and notes are core plugins:* useful to most games but not all (some groups roll physical dice; some games have no sheets; notes are GM-only and need a vault). Shipping them with the app keeps setup zero-effort; being plugins keeps them removable and proves the plugin interface on real features.
- *Why a community tier:* features that need outside services, keys, models or extensions, or that only this GM wants, stay out of what every user installs (principles 2 and 9), and others can write their own without changing the app.

**Plugin interface (what the core gives plugins).** Places to put things (slots): **centre sources** (the board; the core does the board-and-screen split and the Grid/Spotlight fallback, §7.13a), **side panels** (dice log beside chat, sheets, notes), each with its own **icon in the player's right-hand rail**, in the empty space between the core tabs and Settings, shown only when a plugin uses it (GM, 2026-12-15; UI.md §2c item 13), **strip tiles**, **footer buttons**, **a settings page** (board 8); **extra streams** a plugin may publish, with per-player volume handled by the core; **namespaced messages** over the data channel with "GM only" and "signed by the GM" flags; **per-plugin shared state** kept by the GM page and sent to late joiners; **per-plugin storage** in the game file; **hooks into chat** (so dice results can appear in the chat log). *Proposed:* grow the interface from the first core plugins (dice first, then sheets) rather than designing it up front; keep it internal until community plugins actually exist. *Open:* how community plugins are added (a folder of files the GM points the app at, or a URL), and how much they are trusted on a page with camera and microphone access (§5.9 "Loading" currently allows only a fixed list in the repository).

*Why a small core still matters:* the call is the hardest part and must never break; a broken plugin must not take the table down; cutting a feature should mean switching a plugin off.

**First candidates to cut or postpone** if the project feels too big (largest effort for least table value first), all outside the core: LLM listening; notes rendering (Obsidian stays open beside the app instead); multi-window beyond the player view; board live sync (share the Excalidraw tab as a screen instead, as today); players overriding the layout; signed GM messages (accept the risk, as the GM already allows). Each is already a plugin or a small optional part, so cutting it leaves the rest intact.

## 6. Scope

**Status: still collecting ideas (GM, 2026-12-15: "I am just ideating. Maybe we'll cut features in the future").** Everything after §6.1 is a wishlist captured with its reasons, not a commitment. Before building starts, features will be cut or deferred by priority. *Why:* writing ideas down with reasons now is cheap and keeps them from being lost; deciding what fits is easier once the whole list is visible and the first slice shows what the SDK can do.

### 6.1 MVP

1. **Call:** GM and players join by link, see and hear each other in a grid; names, avatars when the camera is off, mute, camera off, per-person volume (§7.1).
2. **Presets:** a few built-in quality presets with good defaults, advanced settings behind a button (§7.2).
3. **Chat and dice:** shared chat; dice with shared log, hidden GM rolls, reveal, roll-to-GM (§7.6, §7.7).
4. **Board** with tabs, images and brush, view-only for players (§7.3).
5. **Screen, window and tab share** (§7.5).
6. **Music:** any tab the GM picks, captured as its own stream with a per-player volume slider; optional "now playing" banner (§7.8).
7. **OBS:** a combined view and per-person views (§7.10).

The order is the build order (§11).

### 6.2 Later

- Saving and sharing custom presets (§7.2).
- Spectator and recorder links (§7.10), if VDO.Ninja's own links do not already cover them.
- Optional player drawing on the board (§7.3).
- Stage layouts (§7.4).
- GM notes panel, then editing (§7.11).
- Voice effects (§7.9).
- LLM plugins: chat with notes, then listening to the session (§7.12).
- Session replay from the log (§7.6a); the log itself is recorded from the start.

### 6.3 Out of scope

- A full virtual tabletop (tokens, fog of war, character sheets, rules automation). *Why:* the GM's games are theatre-of-the-mind with art; a VTT is a different, much larger product.
- Running a server or accounts. *Why:* principle 2.
- Replacing OBS or EasyEffects. *Why:* both work and are not the problem.

## 7. Functional requirements

### 7.1 Call — **Decided 2026-12-15**

- **Join by link.** The link opens the page; the person confirms or types a display name, may pick an avatar image, allows camera and microphone, and is in. Name, avatar and device choices are remembered in the browser for next time. *Why:* principle 14, scenario H.
- **Grid.** Every person's video in a tile with their name. Layout adapts to the number of people and to the board being shown (board large, people in a strip).
- **Avatar when the camera is off.** Each person can set an image; when their camera is off or no video arrives, others see the image in the tile. The image is sent once over the data channel when a peer connects (the SDK has file transfer) and cached. *Why:* the GM's wish (§2.2); cheaper than sending a still image as video.
- **Mute, camera off, leave.** For oneself.
- **Per-person and per-stream volume.** Each listener can set the volume of each person and of the music for themselves only. *Why:* the GM's wish for music volume; it costs nothing more to offer it for each voice too, and loud and quiet players are a common problem.
- **GM controls.** The GM can mute a player for everyone or remove them (**Proposed**, needs a "please mute" message that the player's page obeys, since the GM cannot stop another browser's stream).
- **GM moderation per player — Wanted, for later (GM, 2026-12-15):** the GM can **mute a specific player**, **disable chat for a specific player** (they can read but not write), or both. *Why:* to handle a disruptive or noisy player without removing them from the game. *How (proposed):* a GM-signed message (§7.14) that the player's page obeys: mute stops their microphone and locks the button; chat-off greys out the input with a short "The GM has turned off your chat" line. As a fallback that does not depend on the player's page, every other page also stops playing that player's audio and ignores their chat messages. Both actions go into the session log (§7.6a).
- **Device selection.** Camera, microphone and speaker choice in settings. Speaker choice depends on the browser (`setSinkId`; **to verify** in Firefox).

### 7.2 Quality presets — **Decided 2026-12-15 in principle; contents Proposed**

A preset is a named set of media settings applied when publishing. Most people never open the settings; they get the default for their role.

| Built-in preset | For | Proposed settings |
|---|---|---|
| **Talk** (default for players) | A normal participant | Camera 720p, 30 fps, moderate bitrate; microphone with echo cancellation, noise suppression and auto gain on; voice bitrate. |
| **GM** (default for the GM) | The GM's own camera and microphone | As Talk, possibly higher bitrate; processing on unless voice effects are in use (§7.9). |
| **Music** | The music stream | No video; audio processing **off** (echo cancellation, noise suppression and auto gain ruin music), stereo, high audio bitrate. |
| **Screen** | Screen or tab share | Resolution kept high, frame rate low (5–15 fps) for text and art; audio optional. |
| **Low bandwidth** | A player on a weak connection | Camera 360p or lower, low frame rate; audio unchanged. |
| **Audio only** | Camera never on | No video; avatar shown. |
| **Watch only** | Spectator, recorder, OBS view | Publishes nothing; receives everything. |

- **Tweakable.** Every field of a preset can be changed in an advanced panel: resolution, frame rate, video codec and bitrate, audio bitrate, stereo, and each of the three microphone processing switches. These map onto `getUserMedia` constraints and the SDK's publish options (`media.video.maxBitrate`, `codec`, `resolution`, `frameRate`; `media.audio.maxBitrate`) and can be re-applied mid-session (`updatePublisherMedia`).
- **Addable.** The GM (and players, if they want) can save a modified preset under a new name. Presets are stored in the browser and can be exported and imported as a small JSON file. **Proposed:** the GM can put a preset name in a player's link so that player starts with it.
- **Defaults chosen by role,** never by asking. *Why:* the GM's words, "most of the time I shouldn't think of" presets; and VDO.Ninja's many URL options are what made today's links hard to manage (launcher PRD §3.3).
- *Why presets matter more with the SDK:* the full mesh (§5.2) multiplies each person's upload by the number of viewers, so a sensible default bitrate is what keeps a six-person session working.

### 7.3 Board — **Decided: embedded Excalidraw**

The GM draws on an embedded [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT licence, published as a React component).

- **Tools:** images, freehand brush, eraser, select/move/resize, pan and zoom, undo. Other tools hidden by default to keep it simple. **Proposed:** allow text and arrows as an option.
- **Tabs:** several boards per session. Excalidraw has no pages of its own, so the GM side adds a tab bar; each tab is its own scene. The GM switches tabs; players follow the GM's current tab.
- **Players:** see the same board in Excalidraw's view mode, updated live. They can pan and zoom locally. **Proposed:** a "follow GM view" toggle that keeps their viewport on what the GM sees.
- **Optional player drawing ("playground for players") — Open, question with the GM (2026-12-15).** The GM described Excalidraw as being "for arts and playground for players"; whether players draw on the GM's boards, only on a separate scratch tab, or not at all is being asked. One option under discussion: a **scratch tab** where players may draw freely, while the GM's prepared tabs stay view-only for them. A per-tab switch the GM turns on to let players draw. *Proposed shape if wanted:* players get only the brush and a pointer, their strokes are sent to the GM, and the GM's page applies them and rebroadcasts, so the GM stays the single authority (§5.3) and can clear player marks in one action. *Why this shape:* real shared editing needs merging of concurrent edits (Excalidraw's own collaboration or a CRDT), which is much more work; a brush-and-pointer layer covers "point at the map" and "sketch a plan", which is likely what players need.
- **Sync:** Excalidraw reports changes and accepts changes from outside; the GM side sends changed elements over the data channel and the player page applies them. Updates are throttled while drawing. A late joiner receives the full current tab on connect.
- **Images:** large for a data channel. **Proposed first step:** images are referenced by link (a folder of game art the players' browsers can load). **Later:** send image files in chunks once per session; the SDK has file transfer with backpressure, which makes this easier than in v0.1 (**to verify** speed for a few MB). **Open:** where the art lives (§12).
- **Preparation:** tabs can be prepared before the session and saved to a file (Excalidraw's own format), then loaded on the GM side.

Rejected:

- **tldraw.** Has pages built in, but since SDK 4.0 production use needs a licence key; the free hobby key is granted case by case and keeps a "made with tldraw" watermark (<https://tldraw.dev/sdk-features/license-key>). Fails principle 3 (b).
- **Own editor.** Brush and images are quick, but pan, zoom, move, resize and undo are where the work is; Excalidraw already has them.

**Follow the GM's view — Decided 2026-12-15 (GM: "yes, that's a good thing").**
- By default every player's board **follows the GM's pan and zoom**.
- A player who pans or zooms on their own **stops following**; a "↺ Back to GM view" button appears and rejoins in one click.
- The GM has **"Bring everyone to my view"** in the cockpit, which re-attaches all players at once (as in Owlbear Rodeo and Roll20).
- "Follow" means **the same area of the board, fitted to each player's screen**, not the same pixels.
- No on/off setting.
- *Why:* almost always the GM wants everyone looking at the same place ("look at this room"), but a player should be able to look closer at a detail without asking; the button makes a setting unnecessary; fitting the area matters because players' screens differ from the GM's.

### 7.4 Stage — **Proposed**

A simpler mode for "show these images now": the GM picks several images and a layout (one large, side by side, grid, one large with small ones). Players see that arrangement full screen. Images can be swapped or hidden one by one.

**Open:** whether Stage is still needed once the board exists, or becomes a "layout" helper inside a board tab.

### 7.5 Screen, window and tab share — **Decided**

- The GM (and **Proposed:** players, if the GM allows) can share a screen, window or tab, with or without its sound. It is published as its own stream with the Screen preset (§7.2).
- Players see it large in the centre, **instead of the board or next to it** (both at once, side by side, decided 2026-12-15, see §7.13a); the GM switches what is shared in one action.
- *Why kept:* principle 7. The board cannot show everything (a PDF, a website, a game tool), and sharing is what the GM does today.

### 7.6 Chat — **Decided 2026-12-15**

- Plain-text chat for everyone, with links made clickable. Dice results appear in the same log, marked as rolls.
- **Proposed:** a direct message to the GM (same routing as roll to GM).
- Recent messages are part of the GM's snapshot, so late joiners see them (scenario J).
- **Private messages — Decided 2026-12-15 (GM):** a player can message one player, the GM, or everyone (`/w`, `/gm`, the "To" chip; UI.md §2c). **Whether the GM sees private messages between players is a GM setting, off by default** (GM: "no, shouldn't", then "it's a GM setting"). *Why off by default:* players should be able to talk privately as they would at a real table; a GM reading over shoulders changes how people talk. *Why a setting:* some tables want the GM to see everything; that is the group's choice, so players should be told when it is on.

### 7.6a Full session log, for exact replay — **Decided 2026-12-15 (GM)**

- **Everything is saved to a log:** all chat messages (private ones too), every roll (hidden and blind ones too), every interaction (board changes, what was shown or shared and when, who joined and left, sheet and note edits) and every music pick (track, source, start and stop, volume changes on the GM side).
- **Switchable (GM, 2026-12-16, unsure):** whether a session is logged is a setting of the game, with a per-session override (§5.10). Proposed default: on.
- *Why (GM's words):* "so you are able to reproduce the game exactly if needed": for recaps, for editing recordings, for settling "what happened" later.
- **Proposed:** an append-only, timestamped event log in the game folder, one file per session (for example JSON Lines). *Why:* the GM page already sees almost every event as the authority for shared state; append-only is simple and survives a crash; one file per session matches the Session idea (§5.10).
- **Open:** private player-to-player messages travel directly between players, so the GM page does not see them. To log them, the sender's page would also send a copy to the GM page, which saves it without showing it. That makes their privacy a promise of the UI, not encryption (the same as players' notes). Players may need to be told that everything is logged.
- **Open:** whether replay means only reading the log, or an actual player that plays the session back (board, chat, music cues) in time.
- *Why in the app, not left in Discord:* players should not need a second app open (§2.1), and chat and dice share one log.

### 7.7 Dice — **Decided**

- **A plugin,** like every other feature (§5.9), so it can be turned off or replaced (for example by a game-specific dice plugin).
- **Notation:** standard dice notation (`2d6+1`, `d20`, `4dF`, keep/drop highest, exploding dice).
- **Library — Proposed (2026-12-15):** parse and roll with [`@dice-roller/rpg-dice-roller`](https://github.com/dice-roller/rpg-dice-roller) (MIT, v5.5.4, last release 2026-11-21): full notation including keep/drop, exploding, rerolls and Fudge dice, and it reports each die, which the shared log needs. *Why:* principle 3; dice notation has many edge cases and this library is the widely used, maintained, open one. **Later, optional:** 3D dice animation with [`@3d-dice/dice-box`](https://github.com/3d-dice/dice-box) (MIT, v1.1.4, last release 2024-08: older, **to verify** it still works). *Why only optional:* nice to look at but heavy (3D engine) and not needed to play; it is a separate plugin the GM can switch off. **To verify** both before use.
- **Shared log:** every open roll appears in everyone's log with who rolled, the expression, each die and the total.
- **GM roll (hidden):** stays on the GM side and is never sent. By default players see "GM rolled in secret" without the result; the GM can turn that notice off. A **Reveal** button later publishes the result to everyone.
- **Roll to GM:** a player's roll sent only to the GM (peer-targeted message). The player sees their own result; the GM sees it in their log.
- **Blind roll — Decided 2026-12-15 (GM: "Ye - a part of rolls plugin").** A player asks for a roll (for example a perception check), but only the GM sees the result; the player and the table see "Oksana made a blind roll". The roll is made on the **GM's page**, not in the player's browser, so the result never reaches the player's machine at all. The GM can **Reveal** it later like a hidden GM roll. *Why:* common for checks where knowing the number spoils the scene (perception, insight, noticing a trap); part of the dice plugin because it is nearly free next to hidden GM rolls and roll-to-GM, which already exist; rolling on the GM side follows "private by never sending" (§7.14) instead of only hiding the number on screen.
- **Trust:** rolls are made in each person's browser. Fine for a group of friends; not cheat-proof. **Decided** as acceptable. *Why:* cheat-proof rolls need a trusted third party (a server), which principle 2 rules out, and the group is friends.
- Discord stays available until the roller is trusted in real sessions.

### 7.8 Music and "now playing" — **Decided 2026-12-15: capture any tab the GM picks; track names and thumbnails wanted, mechanism Proposed**


**Music the app plays itself, with end-of-track modes — Requested by the GM, 2026-12-16; Proposed.** The GM wants to change the music and pick, per track, whether it **loops, stops (finishes), or moves to the next**. That needs control over playback, which tab capture cannot give (the app only receives the tab's sound; play, pause and skip stay in that tab). So, proposed: **two sources in the music menu** (UI.md §3b item 12):
- **♪ Game music (new, proposed default):** audio files from the game files (dropped in like boards and images), arranged in a **playlist per session**. The GM's page plays them and publishes the sound as the music stream (same separate stream, same per-player volume, §5.2). Controls: previous, play/pause, next, volume, progress; **"When it ends: Loop / Stop / Next"** for the current track, remembered per track (for example a drone loops, a sting stops, a scene's music moves on). Every pick and change goes into the session log (§7.6a).
- **🌐 Browser tab (as decided 2026-12-15):** capture YouTube Music or any tab; playback is controlled in that tab, so loop/next are not available there.
- *Why both:* the GM's own words ask for loop/stop/next, which only the app's own player can do; tab capture stays because the GM uses YouTube Music today and it costs nothing extra. *Why a playlist per session:* music is prepared with the session's boards and notes (§5.10). This revises "other sources deferred as plugins" (above): local files move into core, because music is a core feature (§5.11). **Open:** crossfade between tracks; whether streaming services other than tab capture are ever needed.

**What the GM asked for (2026-12-15).** "I am using youtube music. Don't use files. But I don't want the project to be nailed to yt music, since other GMs might use different sources. Anyway, I want it to be more or less seamless. Be a different stream and show names (as an option)."

So the requirements are:

1. **Source-agnostic.** Whatever the GM plays in a browser tab (YouTube Music today; plain YouTube, Bandcamp, a radio site or anything else for another GM) can be the music. Nothing in the core knows about a particular service.
2. **A separate stream,** not mixed into the GM's microphone. *Why:* every player gets their own music volume (§5.2, §7.1), and OBS can record music on its own (§7.10).
3. **Track names and, optionally, thumbnails** (cover art) shown to players in a "now playing" banner, switchable on the GM side. The GM confirmed both as "best to have" (2026-12-15).
4. **Seamless:** after a one-time setup, starting music in a session is at most one click; players do nothing.

**Not doing now: local files.** The GM does not use music files ("don't use files"). Deferred (see "Considered and deferred" below); it can come back as a source in the music plugin. **Not doing: an embedded player as the music source** (the earlier v0.2 plan of an embedded YouTube player): YouTube Music cannot be embedded, and an embedded player would tie the app to one service, against requirement 1.

**Audio — Decided 2026-12-15: capture the tab the GM picks, the same for every source.** The GM plays music wherever they like (a YouTube Music tab, Tabletop Audio or another music site). On the GM side, **Music source** opens Chromium's share dialog; the GM picks that tab **with audio**. The app keeps only the audio track and publishes it through the SDK as the music stream, with the Music preset: stereo, high audio bitrate, and echo cancellation, noise suppression and auto gain **off** (*why:* those filters are tuned for speech and audibly damage music). The GM keeps hearing the music from the original tab; the captured copy is not played back on the GM side.

- *Why tab capture:* it works for any site that plays in a tab, so it satisfies requirement 1 with no per-service code, and it is what the GM does today minus the second VDO.Ninja link.
- *Why the GM picks a separate tab, never the main GM tab:* capturing the main GM tab would also capture the players' voices playing in it and send them back to everyone as "music".
- *Accepted costs:* one share click per session (**To verify:** whether Chromium can remember or pre-select the choice, to make it more seamless); the music uses the GM's upload once per listener (§5.2); quality is limited by the stream's audio bitrate.
- *Other sources:* considered and deferred, see "Considered and deferred" below.

**Optional video from the music tab — Decided 2026-12-15 as a requirement; shape Proposed.** The GM: "I also want to have option to stream video from this browser tab. For example, if it's YouTube Music, players would see thumbnail and music title for free."

- The same tab capture keeps its **video track** as well as the audio, when the GM switches "Show music tab video" on (off by default).
- It is sent at a **low frame rate and resolution** (for example 1–5 fps, small size), as part of the music stream. *Why:* a cover and title barely change, so a slow, small video costs little upload in the full mesh (§5.2).
- Players see it as a small **music tile** next to the people, which each player can hide or enlarge for themselves.
- *Why:* with YouTube Music (and most music sites) the page already shows the cover art and the title, so players get both **with no extension and no per-service code**, which keeps it source-agnostic (requirement 1).
- *Accepted costs:* it shows **whatever is on that tab**, so the GM should keep a dedicated music tab and avoid opening private pages in it; some extra upload per listener.
- *Effect on track names:* this covers the GM's own need for names and thumbnails, so the extension below becomes a **nice-to-have** (for a clean text banner, or for GMs who leave video off), not a requirement.

**Track names and thumbnails — wanted (GM: "best to have"); mechanism Proposed.** A web page cannot read what another tab is playing, so a helper must supply title, artist and artwork. Media Session metadata, which most music sites set for the system media controls, carries all three (title, artist, album, artwork images); MPRIS on Linux exposes the same, including an art URL. The thumbnail is sent to players once per track (as an image over the data channel or a link), shown small next to the title, and can be turned off separately from the name:

| Option | How | For | Against |
|---|---|---|---|
| **A. Small GM-side browser extension** *(leaning)* | Reads the music tab's [Media Session](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API) metadata (title, artist, artwork), which YouTube Music and most players set for the system media controls, or failing that the tab's title, and passes it to the GM page. | Works with any site that sets Media Session metadata; no per-service code; runs on the GM's machine only. | One more moving part to install, GM only; Chromium only. **To verify:** that an extension can read another page's Media Session metadata (it lives in the page's own script world), else fall back to the tab title. |
| **B. MPRIS through a local helper** | On Linux the browser publishes "now playing" to the desktop (MPRIS); a small local helper reads it and passes it to the GM page. | Also covers desktop music apps. | Linux only; needs a local process (a `serve` mode like §7.9 option A). |
| **C. Per-service source plugins** | A plugin per service that knows how to read titles (for example from a service's own API). | Can be richer (album art, queue). | Work per service; brittle when sites change; goes against requirement 1 if it becomes the main path. |
| **D. Manual** | The GM types or pastes the title. | Always works. | Not seamless. Kept as the fallback for every option. |

*Leaning:* **A**, with **D** always available (manual name; no thumbnail). Installing the extension is not yet approved by the GM, so this stays **Proposed**.

**Packaging.** All of this is one **music plugin** (§5.9), with the source (tab capture) and the title reader (extension, MPRIS, manual) as swappable parts. *Why:* another GM with a different setup replaces a part, not the core (requirement 1, principle 12).

**Second source: input device — Decided 2026-12-15 (GM: "include it").** "Music source" is a dropdown with two choices from the start:

1. **Browser tab** (default; what this GM uses with YouTube Music), as above.
2. **Input device:** any entry from the same device list as the microphone — a second mic, a mixer's line-in, a phone on a cable, or a virtual device a desktop player is routed into (PipeWire on Linux, VB-Cable on Windows, BlackHole on macOS). It goes out as the same separate music stream, with the Music preset: stereo, echo cancellation, noise suppression and auto gain **off**. Track names are manual for this source.

*Why include it now:* it is nearly free, because the microphone picker exists anyway and this is the same code with a different device and different settings; and it covers GMs who don't play music in a browser (principle: not tied to one source). *Accepted cost:* no automatic titles for this source; virtual devices are set up by each GM outside the app.

**Considered and deferred (2026-12-15).** The GM: "ok, maybe drop it for now. Just let's use tab streaming", then chose to include the input device as well (above). So **tab and input device are the music sources for now**; tab capture needs a Chromium-based browser on the GM side (Chrome, Chromium, Edge, Brave), which works the same on Linux, Windows and macOS. The options below were discussed and are kept here, with their reasons, for later. The GM: "for files and so on, we can create an extension": they come later as **add-on music-source plugins** (§5.9), not as core features. (Reading: "extension" means a plugin of this app; a browser extension only where a source truly needs one.)

| Option | What it is | Why it is attractive | Why deferred |
|---|---|---|---|
| **Local-file player in the app** | The GM picks a music folder once (File System Access API); the app plays files into the music stream; title, artist and cover come from file tags. | Cleanest source: no capture, no extension, names and covers always right; any OS. | The GM does not use music files today. Easy to add later as one more source in the music plugin. |
| **OS "now playing" helper** (MPRIS on Linux) | A small local process reads what is playing system-wide and passes title and cover to the GM page. | Names and covers for any player, including desktop apps. | A local process to run; per-OS; the extension covers browser tabs. |
| **Chromium "app mode" window** for the GM side | Chromium's `--app` flag opens the GM side in its own window and taskbar icon, no tabs or address bar; the launcher can pass the flag. | Feels like an app at almost no cost. | Cosmetic: the same limits as a tab. Can be adopted at any time without design changes. |
| **Electron desktop app** for the GM side | The same web code wrapped with its own Chromium, gaining native access: desktop audio through PipeWire, MPRIS names and covers without an extension, the vault, EasyEffects presets, global hotkeys, multi-monitor windows. | The most convenient GM experience. | An install and build per OS to maintain, about 100 MB, and a second way to run the GM side; not universal for other GMs. **Design rule meanwhile:** keep native features (desktop audio, MPRIS, vault, EasyEffects) behind plugins, so wrapping in Electron later needs no rewrite. |
| *Tauri* (lighter wrapper) | | Smaller than Electron. | **Avoided:** on Linux it uses WebKitGTK, whose WebRTC support is weak, and WebRTC is the core of this project (see §5.6). |

**Not chosen.**

- **Synced playback in each player's browser** (the GM sends "play this track from 1:23" and every page loads it itself). Best quality and none of the GM's upload, but it needs an embeddable, service-specific player (YouTube Music is not embeddable), players may get ads or region blocks, playback drifts, and OBS needs its own copy. **Kept as a fallback idea** for services that can be embedded, if streamed quality disappoints.
- **Spotify and similar as a synced source.** Synced playback would need every player to have a premium account. (Capturing a tab that plays them is still possible where the service allows tab audio capture; **to verify** per service, since DRM can block it.)

**To verify in a test:**

- that Chromium's tab-audio capture of YouTube Music works smoothly on the GM's Linux desktop (GNOME on Wayland, PipeWire);
- how good music sounds at the audio bitrate everyone's connections allow in the full mesh (§5.2);
- the title reader (option A's limits above), and whether artwork URLs from the music site load in players' browsers or must be sent as images.

### 7.9 Voice — **Open: nothing decided**

**Current default:** EasyEffects keeps handling voice effects outside the web tool, at system level. The page picks up the processed microphone as a normal input device with no changes. This stays the default until the GM chooses otherwise.

Options under consideration. None is chosen; they are not mutually exclusive.

| Option | What it is | For | Against |
|---|---|---|---|
| **A. Local helper** | The launcher gets a `serve` mode on localhost. The GM console calls it to start EasyEffects and switch presets (`easyeffects -l <preset>`, **to verify**). | Keeps EasyEffects quality; NPC presets switchable from the console. | A local process to run; the browser must be allowed to reach localhost; ties the web tool to the launcher. |
| **B. URL scheme handler** | A `ttrpg://` link registered on the desktop that only launches EasyEffects (or a preset). | Very small; no server. | One-way: no status back; each click may show a browser prompt; desktop-specific setup. |
| **C. In-browser voice panel** | Web Audio with [Tone.js](https://github.com/Tonejs/Tone.js) (MIT) on the GM console: presets such as pitch shift, distortion, radio, reverb, plus a soundboard; the processed microphone is published through the SDK in place of the raw one. | Nothing to install; works on any machine; soundboard in the same panel. | Pitch shifting sounds more robotic than EasyEffects; adds some latency. Publishing the processed stream is now easy: the page owns the stream it sends (§5.1), so this is `replaceTrack` on the microphone track. |

Suggested approach, **not decided**: keep EasyEffects for now; after the MVP, try option C in a real session and compare it with EasyEffects before choosing.


### 7.10 OBS output, spectator and recorder links — **Decided in shape; details to verify**

The GM wants to stream everything to OBS as **one combined stream** or as **separate per-person streams** for editing later, and to give someone else a link to **watch or record** (2026-12-15).

- **Combined view.** A page of this app in "watch only" mode, used as an OBS browser source: video grid, the current board, stage or shared screen, the music banner, no controls. OBS takes the sound from the browser source, as today. *Why our own page:* only our app can show the board and banner; a VDO.Ninja scene link shows only video tiles.
- **Per-person streams.** One OBS browser source per person, each showing one stream ID (the player's fixed ID from §5.4), plus one for music and one for screen share. These can be plain VDO.Ninja viewer links (`view=<streamID>` with the same room, password and signalling host) or our own watch page with `?only=<streamID>`. OBS's own recording then gets separate sources; for truly separate files, OBS's per-source recording or several OBS outputs are needed (**to verify**: best way in OBS 30+). *Why this works with the SDK:* SDK streams are ordinary VDO.Ninja streams, so VDO.Ninja's mature viewer can be reused where it fits (§5.1).
- **Spectator / recorder link.** The same watch-only page, given to someone outside the table. It publishes nothing and is not shown in the grid. It never carries GM-only rights (principle 5). *Note:* each watcher is one more upload for every participant in the full mesh (§5.2); fine for one or two, not for an audience. For a larger audience, streaming from OBS to a platform is the right tool, not more peers.
- **Proposed later:** recording in the browser itself (the SDK's recording guide; `MediaRecorder` per remote stream), so a GM without OBS can still keep per-person files.

### 7.11 GM notes — **Optional; viewing Proposed, editing Open**

- **View.** The notes panel of §5.6: reads the Obsidian vault, renders wikilinks, embeds, callouts, search, "open in Obsidian". GM only; nothing is sent to players unless the GM sends an image or text to the board.
- **Edit — Open (GM's wish, 2026-12-15: "maybe even see their markdown notes and edit them").** v0.1 made the panel read-only on purpose so that Obsidian is the only program writing the files. Editing in the app means two programs can write the same file; Obsidian reloads changed files, but a note open and edited in both at once can lose changes. *Proposed if wanted:* simple edits (append to a session log note, tick a checkbox, quick fixes) written through the File System Access API, with a check that the file has not changed since it was read. Full editing stays in Obsidian.

### 7.11a Character sheets — **Decided 2026-12-15 as a requirement (GM: "every player can open their char, GM should be able to open chars of each player"); details Proposed**

- **One Markdown file per player character, with tables, no fixed format.** Headings, lists and GitHub-style tables, nothing more. *Why:* the GM uses no particular game system, so any fixed sheet (stats, skills, slots) would be wrong for some game; Markdown is free-form, readable as plain text, and tables cover the usual "stats / inventory" shape.
- **Who can open what.** A player opens and edits **only their own** sheet ("My character" in the player page footer). The GM opens and edits **every** sheet, with a list of characters on the left. *Why:* the GM's request; a player's sheet is their own space, the GM needs to see all of them during play.
- **GM notes per character, visible only to the GM — Decided 2026-12-15 (GM confirmed: "there also should be GM notes, which are visible only to GM").** A separate text field under each sheet, stored apart from the sheet and **never sent to that player**. *Why:* the GM often knows things about a character the player doesn't (secrets, consequences waiting); same rule as hidden GM rolls (§7.7): private by never sending.
- **Stored with the game on the GM side** (§5.10), like player settings; sent to the player over the data channel when they open it, saved back when they change it. **Proposed:** as plain `.md` files in the game folder if folder storage is chosen, so the GM can also open them in Obsidian. *Why:* one place for everything about a game; survives a new device or cleared browser data on the player's side; plain files stay readable without the app.
- **Views: Edit, Split, Read.** Split shows the Markdown source and the rendered sheet side by side; Read is the default for players during play. Rendering reuses the notes panel's Markdown renderer (§7.11). **Proposed:** an "Insert table" button and simple row helpers, because typing Markdown tables by hand is fiddly for players who don't know Markdown.
- **Sheet template per game — Decided 2026-12-15.** Each game has its own Markdown **character sheet template** in its settings (§5.10), empty by default. A new character's sheet starts as a copy of that template; changing the template later does not change existing sheets. *Why:* the GM's idea; each game has different things worth tracking (a horror game needs "Mind" and "Light", another needs money and reputation), and a template gives every player the same starting structure without forcing one game system on the app.
- **Can be popped out** into its own window (§5.8), so the GM can keep sheets on a second monitor.
- **Open:** what happens when the player and the GM edit the same sheet at once. *Proposed for the first version:* the GM's page saves whichever change arrives last and tells the other side "changed by Oksana, reload?"; live shared editing later if it turns out to be needed. Also open: whether players can see each other's sheets (default **no**; the GM could mark a sheet public).
- **Delivered as a plugin** (§5.9), on by default for new games. *Why:* some games don't use sheets at all; the GM can switch it off and nothing in the core depends on it.
- **Player view — Proposed 2026-12-15:** "My character" opens the sheet as a tab in the right-hand panel, next to "Chat · Dice", so the board and faces stay visible; Read by default, Edit to change it, pop out to its own window. A badge on the chat tab shows new messages; a small dice box stays at the bottom. *Why:* a player checks their sheet mid-scene and must not lose the table to do it.
- Sketch: [mockups/](mockups/README.md), board 7 (GM view) and board 9 (player view: no list, no GM notes).

### 7.12 LLM plugins — **Optional, later; Proposed as GM-side plugins**

Two separate plugins, both GM only, both off by default. They illustrate that big features fit the plugin system without touching the core (§5.9).

- **Chat with notes.** The GM asks a question ("what does the elder know about the cellar?"); the plugin finds relevant notes with the notes panel's search index and sends them with the question to an LLM, showing the answer with links to the notes used. The LLM is either a cloud API with the GM's own key or a local model.
- **Listen to the session.** The GM's page already receives each player's audio as a separate track (§5.2). The plugin transcribes each track (labelled by speaker) and keeps a running transcript the chat plugin can use as context.
  - *This is not serverless,* which is why it is a plugin and not core: transcription and the LLM need either a local model on the GM's machine (for example a Whisper model in the browser or as a local program; **to verify** what runs well on the GM's hardware) or a paid cloud API.
  - **Players must know and agree** before their voices are transcribed, especially if audio leaves the GM's machine. The player page shows a clear indicator while it is on.
- *Why plugins and not core:* principle 9 (they add moving parts, keys or models), principle 2 (they may need outside services), and the GM called them advanced and optional.

### 7.13a Table layouts — **Decided 2026-12-15 as a requirement (GM: "ability to change layouts"); details Proposed**

- Built-in layouts: **Board + strip** (default: art large, people small), **Spotlight** (one person large: the GM narrating or whoever speaks), **Grid** (faces only, equal), **Side by side** (board and faces about equal, for wide screens).
- **The GM sets the table's layout** for everyone from the command center, next to "Players see".
- **Each player can override it for themselves** (a Layout menu in the top bar, "Follow GM" by default). **Proposed:** the GM can lock the layout for a scene.
- **Later:** drag to resize board and strip, remembered per player; layouts provided by plugins.
- *Why:* different moments need different screens (showing art, a monologue, table talk), and players have different screens; "Follow GM" keeps the default plug and play (principle 14).
- **The centre follows what the GM shares — Decided 2026-12-15.** The GM shares the **board**, a **screen**, or **both**; whatever is shared is the biggest thing on every player's screen (both: side by side in the centre). **When nothing is shared,** the table switches automatically to a fallback layout, **Grid** (everyone the same size) or **Spotlight** (the speaker or the GM large), and switches back as soon as the GM shares something again. The GM sets the fallback in the cockpit (a per-game default, changeable during the session). In the GM's words: "if not sharing Excalidraw or shared screen, automatically move to a grid view with every player, or to spotlight; all of this should be set up in the GM cockpit."
  - *Why:* an empty board in the middle of the screen wastes the best space during table talk; switching automatically removes one more thing the GM has to remember mid-scene (principle 14, plug and play); the GM decides which fallback fits the group, so it is a setting and not hard-coded.
  - *Why both at once:* the GM sometimes needs a map on the board while showing a PDF or website from a shared screen; making them exclusive would force constant switching.
  - A player's own layout override (above) still wins for that player. **Proposed:** the "Players see" switch becomes two toggles (Board, Screen) plus the fallback choice, instead of a single choice.
- **Rejected 2026-12-15: a "clean scene" view** (a player hides all controls, chat and panels around the scene, as several virtual tabletops offer; raised by the VTT UI research, web/docs/research/vtt-ui-survey.md). *Why (GM):* "I want to make my UI simple enough so this is not needed." The answer to clutter is a simpler default screen, not a mode to escape it; one less mode to build and explain.
- Sketch: [mockups/](mockups/README.md), board 6 and the "Players see" bar on board 3.

### 7.13 GM side layout — **Proposed**

Sketches (2026-12-15): ASCII wireframes with the reasons for each layout in [UI.md](UI.md), and visual mockups with fake content in [mockups/](mockups/README.md).

Board editor in the centre with its tab bar; on the side: what players currently see (board, stage or shared screen), chat and dice log, music controls, list of connected people with their connection quality (the SDK reports per-peer round trip, loss and relay use). Video tiles in a strip. Any panel can be moved to its own window (§5.8).

### 7.14 Privacy — **Decided**

- The player page receives only: the call streams, board content, stage content, chat, open dice results, "GM rolled in secret" notices, revealed results, now-playing titles.
- Hidden GM rolls are never sent. Roll-to-GM results and direct messages go only to the GM.
- GM notes, LLM conversations and transcripts never leave the GM side, except to an LLM service the GM has chosen.
- Room passwords live in links, never in the repository. The watch-only link has no GM rights.
- *Why these rules can hold:* every message is sent by our own code with an explicit target (everyone or one peer ID); there is no shared server state a player could read.
- *Known limit:* in a mesh, any player's browser receives everything that is broadcast. "Hidden" therefore means "never sent", not "sent but not shown".
- **Signed GM messages — preferred (2026-12-15), only if it adds zero friction; otherwise accept the risk.** The GM and players already get different links and pages (the GM's "command center"), but every page joins the same room and talks to every other page directly, so without a check a player who knows the browser console could send "I'm the GM: reveal this roll", "clear the board" or "mute X", and other pages would believe it. Therefore:
  - When a game is created, the GM side generates a key pair (Web Crypto, built into browsers) and stores the private key with the game, on the GM's side only.
  - Every generated player link carries the matching public key (in the `#` fragment, with the room settings, §5.4).
  - The GM side signs every GM-only message (reveals, board changes from the GM, stage and screen switches, mute and kick, plugin on/off, snapshots for late joiners). Player pages ignore any GM-only message whose signature does not check out.
  - *Hard requirement (GM's condition):* it is invisible. No extra step, prompt or setting for the GM or players; the key is made and used automatically.
  - *Fallback:* the GM is also fine with simply accepting the risk ("but I am ok with 1st as well"; a game among friends, like browser-side dice, §7.7). If signing ever adds friction for anyone, drop it and accept the risk instead.
  - *Why:* the GM chose it ("2nd, if it doesn't complicate anything neither for the GM nor for players"); it is cheap (about 50 lines, no library), invisible, and the same check enforces "only the GM can mute or kick".
  - *Accepted costs:* slightly longer player links; regenerating the key (for example if the GM's game folder leaks) means sending everyone new links.
  - *Not covered:* players can still fake their own rolls (§7.7, accepted) or post as another player in chat; per-player signing could follow the same pattern if it ever matters.

### 7.15 Turn order — **Deferred 2026-12-15; a possible plugin later, not core**

Raised by the VTT UI research (web/docs/research/vtt-ui-survey.md): most virtual tabletops have a turn order / initiative tracker. Proposed shape if built: a list the GM drags into order, and an "it's your turn" highlight on that person's video tile.
- *Decision (GM, 2026-12-15):* "Ye, don't need that for now. Mb a plugin, really."
- *Why:* the GM plays no fixed game system, so there is no initiative rule to automate; the table does not need it today; as a plugin it can be added later through the slots of §5.11 (a side panel and a highlight on strip tiles) without touching the core.

### 7.16 Handouts to one player — **Open idea 2026-12-15, not decided**

Raised by the VTT UI research (web/docs/research/vtt-ui-survey.md): many virtual tabletops let the GM send a handout (an image, a letter, a note) to one player or a few, not the whole table. The GM: "Ok. That's interesting feature. Dunno about it yet."
- *Possible shape if wanted:* from the GM side, "Send to…" on an image or note, picking players; it opens on their page (for example in the right-hand panel) and only they receive it, the same targeted messages as roll-to-GM. It would fit the notes or sheets plugin, or a small plugin of its own.
- *Why it is interesting:* secret information for one character (a letter only they can read, a vision) is a common table moment, and today it means a private Discord message.
- *Not decided:* whether it is wanted, and where it lives. No decision-log row until the GM decides.

## 8. Non-functional requirements

- **Latency:** board, chat and dice updates visible to others within about a second.
- **Browsers:** current Chromium and Firefox for players; Chromium for the GM. Safari not targeted. *Why:* the group uses Chromium today; WebRTC differences in Safari would add testing.
- **No install for players:** a link is enough (principle 14).
- **Resilience:** a player who reloads or joins late gets the current board, stage, music title, chat and recent rolls (§5.3). A dropped peer reconnects by itself (the SDK has reconnect and relay fallback, **to verify** in practice).
- **Upload budget:** with default presets, a six-person session plus one OBS view fits a typical home upload (**to verify**: measure in the first real session).
- **Static:** works from any static HTTPS host; no build step required to *use* it (a build step to *produce* it is fine).

## 9. Relationship to the launcher

- Same repository, separate folders: `launcher/` and `web/`.
- **Not connected, for now (decided 2026-12-15, §5.10).** The web app keeps its own games and does not read the launcher's presets; the launcher knows nothing about the web app. *Why:* the GM has no plans to connect them; independent tools can each change or be dropped on their own.
- Used side by side, nothing stops the GM from listing the GM side as one of the pages a launcher game opens, or putting player-page links into launcher invitations: the launcher uses links exactly as written. That is manual configuration, not integration.
- OBS scenes change from one VDO.Ninja scene link to the combined view and, if wanted, per-person sources (§7.10). The launcher still only selects scenes by name.
- Both tools' game data (launcher presets, web app game folders) stay private and out of the repository.
- The launcher's "music page" and "screen-share page" entries become unnecessary once the web tool is in use (§7.5, §7.8).

## 10. Risks and things to verify first

| Item | Why it matters | Rethink if |
|---|---|---|
| **SDK maturity** (young, single maintainer; §5.1) | Bugs or API changes land on us. | Basic join, grid and data exchange cannot be made reliable for 6 people in the first slice. Fallback: the v0.1 iframe plan. |
| **Hosted signalling limits** (rate limits, ~80 connections/room, terms of service) | Sessions could be throttled or blocked. | Throttling is seen in real use. Then: ask for higher limits or self-host signalling. |
| **Full-mesh upload** | Weak uploads drop video for everyone. | Defaults do not fit the slowest player's upload. Then: lower presets, audio-only for that player, or a forwarding service (§5.2). |
| **SDK streams viewable by VDO.Ninja links** (room, password, salt, host must match) | Per-person OBS capture and spectator links rely on it (§7.10). | They cannot be matched. Then: our own watch page for all outputs. |
| **Music capture** of the GM's music tab (YouTube Music) through the share prompt | The music stream and per-player music volume depend on it (§7.8). | Capture is unreliable. Then: PipeWire virtual device (launcher PRD §17.8). |
| **Rebuilt call UI** (device switching, echo, reconnects) | Where VDO.Ninja's app is strongest and ours is new. | Players report more call problems than with VDO.Ninja today. |
| **Data-channel size and rate** | Board sync while drawing; images and avatars if sent over the channel. | Drawing lags or images are slow. |
| **Track titles** from another tab (extension reading Media Session metadata) | The optional now-playing banner depends on it. | Not readable. Then: tab title, MPRIS helper, or the GM types it. |
| **Excalidraw API** for applying remote changes | The board sync depends on it. | |
| **Hosting and image links** | Players' browsers must load the art. | |

## 11. Delivery order

Each step is usable on its own and is tried before the next.

1. **First slice:** GM and player pages join one room by link through the SDK, see and hear each other in a simple grid with names, and exchange a test chat message and a dice roll. Minimal stack. *Purpose:* prove the SDK route (§5.1) before anything else depends on it.
2. **Call basics:** mute, camera off, avatar, per-person volume, device selection, the built-in presets (§7.1, §7.2).
3. **Chat and dice** in full, including hidden GM rolls and roll to GM (§7.6, §7.7). Plugins from here on (§5.9).
4. **Screen share and music stream** with per-player music volume and the now-playing banner (§7.5, §7.8).
5. **OBS:** combined view and per-person views (§7.10). *The first real session can run on the tool after this step,* with Discord as a fallback for dice.
6. **Board:** Excalidraw with tabs and a cut-down toolbar on the GM side; live copy on the player page (§7.3). Images by link, then over the data channel.
7. **Multi-window GM side** (§5.8).
8. Then, in an order the GM picks: custom presets, spectator link, stage, player drawing, notes panel, voice effects, LLM plugins.

*Why the board moved later than in v0.1:* with the SDK the call itself is now our code, so it must work before anything is built on top; and tab sharing (step 4) covers the board's job until then (principle 7).

## 12. Open questions

- Launcher, web tool, or both in the long run.
- **Build stack** (to be asked before the first slice): plain ES modules with the SDK and libraries loaded as files, or a small bundler setup (for example Vite). Excalidraw is a React component, so React arrives with the board at the latest. *Leaning:* plain modules for the first slice, a bundler only when Excalidraw needs it.
- Where the site is hosted (local, a static host such as GitHub Pages, the GM's own domain).
- Where the art lives and how players' browsers reach it.
- Whether players may draw on the board, and how much (§7.3).
- Whether notes can be edited in the app (§7.11).
- Whether the GM side keeps the Obsidian notes panel in the first version or adds it later (§5.5 option 2 first).
- Which Obsidian-syntax renderer plugin, after testing on the real notes (§5.6).
- Whether Stage stays a separate mode (§7.4).
- Voice effects: EasyEffects only, a local helper, a URL scheme, an in-browser panel, or a mix (§7.9).
- Which LLM and transcription setup, if any (§7.12).
- What a session is inside a game, and whether boards belong to the game, the session, or both (§5.10).
- ~~Where games, sessions and settings are stored~~ — decided 2026-12-16: a folder on the GM's machine, chosen in Game settings (§5.10). Still open: the exact file layout inside it.
- Best way to get separate per-person recordings in OBS (§7.10).

**Gaps found in review (2026-12-15), not yet designed:**

- **Revoking one player's link.** A forwarded personal link lets a stranger in; today the only fix is changing the room for everyone. Needed: regenerate one player's link (for example a per-player secret the GM's page checks before sending state) without touching the others.
- **Reconnect and error experience.** What players see when the GM's page drops (state frozen, "waiting for GM"), when a peer's connection is weak (quality indicator, automatic Low bandwidth), and when the browser blocks camera or microphone (clear instructions).
- **Version mismatch.** If the site is updated during a session, the GM's and players' pages may run different versions. Messages should carry a protocol version, and pages should warn or reload on mismatch.
- **Testing plan.** How to test six people plus OBS without six people: several browser profiles or headless browsers with fake camera and microphone streams; which checks are automated; how the "to verify" items (music tab capture on the GM's Linux desktop, upload budget, data-channel speed) get tried.
- **UI sketches.** No wireframes yet for the GM console, the player page, the join screen and the settings screens.
- **Backups.** The game folder holds room passwords, player records and boards; how it is backed up (git, sync) without leaking the passwords.
- **Phones and tablets.** Whether players can join from a phone or tablet, and what the player page looks like there.
- **Acceptance criteria for the first slice (§11 step 1).** A concrete pass/fail list (for example: 6 peers in one room for an hour, audio and video both ways, chat and a roll delivered to all, reload rejoins in under N seconds) so "the SDK route works" can be judged.

## 13. Decision log

Every decision with its reasons, newest first. Where a section gives more detail, it is linked.

| Date | Decision | Reasons | Accepted costs | Section |
|---|---|---|---|---|
| 2026-12-16 | **Games and settings are stored in a folder on the GM's machine,** chosen and changeable in Game settings. It holds the GM's settings, the games, the GM-side part of player settings and the logs. | GM's requirement; plain files can be backed up, synced and moved, and survive a cleared browser profile. | Chromium only on the GM side; one folder prompt on first run; the folder holds passwords and must stay private. | §5.10 |
| 2026-12-16 | **The storage folder records a format version.** | GM: "in case there would be breaking changes in the future"; lets the app upgrade old games safely and refuse to overwrite newer ones. | A small upgrade step to maintain whenever the format changes. | §5.10 |
| 2026-12-16 | **Remove game** button in Game settings, always behind an "Are you sure?" confirmation. | GM's request (it was missing from the v1 mockup); removal ends every link of that game, so it must not happen by a slip. | One more dialog. | §5.10 |
| 2026-12-15 | **Clean scene view rejected** (no player mode that hides all UI around the scene). | GM: the UI should be simple enough that it isn't needed; fix clutter in the default screen instead of adding a mode. | If the screen does get cluttered, the fix has to come from simplifying it. | §7.13a |
| 2026-12-15 | **Blind rolls** in the dice plugin: a player asks for a roll, the GM's page rolls it, only the GM sees the result, Reveal later. | GM's decision; common for perception-type checks; nearly free next to hidden GM rolls and roll-to-GM; rolling on the GM side means the result never reaches the player's browser. | One more roll mode in the dice box. | §7.7 |
| 2026-12-15 | **Turn order deferred;** possibly a plugin later (draggable list plus a highlight on the active person's tile), not core. | GM: "don't need that for now. Mb a plugin"; no fixed game system means no initiative rules to automate; the plugin slots can carry it later. | | §7.15 |
| 2026-12-15 | **Three tiers:** core = call (video, audio, screen share), chat, music, stage shell, game file, plugin host; core plugins = dice, character sheets, notes (and the board, to confirm); community plugins = LLM and everything else. Replaces the same-day proposal that made chat and music plugins. | The GM's decision: chat, music and streaming are what every session uses; dice, sheets and notes are common but optional; anything needing outside services or specific to one GM stays out of what everyone installs. | Core grows to ~7–9k lines; adding community plugins needs a loading and trust model (open). | §5.11 |
| 2026-12-15 | ~~**Compact core, everything else as plugins** (proposed)~~ *Superseded the same day by the three tiers above:* core = call, stage shell with slots, message bus, GM-authority state, game file, plugin host (about 5–7k lines of a 15–25k total guess). Chat, dice, screen share, music, board, sheets, notes and LLM are plugins. Plugin interface grown from the first plugins, kept internal. | GM asked how big this is and to move complexity to plugins; a small core can be made solid; features can be cut by disabling a plugin; the GM's own plugins use the same interface; a broken plugin can't break the call. | Designing the slot interface; slightly more code than hard-wiring the first features. | §5.11 |
| 2026-12-15 | **Plugins screen in GM settings** (proposed): every plugin with description, where it runs, built in or own, installed switch, default for new games and its own settings; per-game and per-session switches stay on the Games screen and in the cockpit. | GM asked for a plugin view; one place to manage everything; "available", "this game" and "right now" are different needs. | Three switch levels to explain in the UI. | §5.9 |
| 2026-12-15 | **Player view window** (decided, optional, opened on demand): the GM can open what players currently see in its own window, for example on a second monitor next to the notes. | GM's wish; the cockpit shows the editor, not the players' screen; it reuses the OBS watch-only page, so almost no extra work; plain browser windows plus the Window Management API cover several monitors without a desktop app. | One-time window placement permission in Chromium. | §5.8 |
| 2026-12-15 | **Still ideating; features will be cut by priority before building.** GM notes per character confirmed (visible only to the GM). | The GM's words: "I am just ideating. Maybe we'll cut features"; capturing ideas with reasons is cheap, choosing is easier with the full list in view. | The PRD is larger than what will be built. | §6, §7.11a |
| 2026-12-15 | **The centre of the table follows what the GM shares:** board, screen, or both side by side, always the biggest thing; when nothing is shared, automatic switch to a fallback layout (Grid or Spotlight) chosen by the GM in the cockpit, per game and changeable during the session. | GM's request; an empty board wastes the best screen space during talk; automatic switching is one less thing to remember mid-scene; the fallback differs by group, so it is a setting. Both at once because a map and a PDF or website are often needed together. | The "Players see" switch becomes toggles plus a fallback setting; more layout cases to build and test. | §7.5, §7.13a |
| 2026-12-15 | **Character sheet template per game** in the game's settings, empty by default; new sheets start as a copy; later template changes don't touch existing sheets. | GM's idea; each game tracks different things; same starting structure for every player without a fixed game system. | One more field in game settings. | §7.11a, §5.10 |
| 2026-12-15 | **Character sheets:** one Markdown file per character with tables, no fixed format; a player opens and edits only their own, the GM opens and edits all; GM notes per character never sent to the player; stored with the game on the GM side; a plugin. Simultaneous edits and sharing sheets between players left open. | GM's request; the GM uses no particular game system, so a fixed sheet would not fit; Markdown is free-form and readable; same storage rule as player settings; hidden notes follow "private by never sending". | Markdown tables are fiddly for some players (helpers proposed); the GM's page must be online to save. | §7.11a |
| 2026-12-15 | **Use VDO.Ninja's hosted signalling, STUN and TURN;** self-hosted signalling kept as the fallback; manual code exchange rejected. | The GM doesn't want to worry about networking; nothing to run; same dependency as today; the servers only introduce peers and never see game state. Manual codes would break plug-and-play. | Rate limits, ~80 connections/room, VDO.Ninja's terms; a change there means moving to self-hosting. | §5.2 |
| 2026-12-15 | **Write down reasons with every decision.** | The GM's request: a decision without its reason cannot be revisited safely. | Longer documents. | Principle 15 |
| 2026-12-15 | **No separate throwaway spike;** go straight down the SDK route, starting with a small first slice. | The GM: "try the SDK route and see where it goes". The first slice is itself the test (§11 step 1). | If the SDK fails, the first slice is thrown away. | §5.1, §11 |
| 2026-12-15 | **Build on the VDO.Ninja SDK, not the embedded VDO.Ninja app.** | Avatars, per-player volume, own layout, presets and plugins would mean fighting VDO.Ninja's UI through URL flags and `postMessage` ("hacky"); the SDK gives direct control of streams and data; SDK streams stay viewable with normal VDO.Ninja links, so OBS and spectator links still work; MPL-2.0 is open. | Rebuild call UI and robustness; young single-maintainer library; hosted signalling with rate limits and ~80 connections/room; full-mesh upload. | §5.1 |
| 2026-12-15 | **Hybrid topology:** media and data peer to peer, GM's page is the authority for shared state. | Serverless as asked; one source of truth is the least code; the GM is always present. | Late joiners get no state while the GM's page is closed. | §5.2, §5.3 |
| 2026-12-15 | **Music, screen share and processed voice are separate streams.** | Per-player music volume; show, hide and record each on its own. | One more publish per extra stream. | §5.2, §7.8 |
| 2026-12-15 | **Quality presets with role-based defaults,** tweakable and addable. | "Most of the time I shouldn't think of it"; the mesh makes bitrate defaults important. | A settings UI to build. | §7.2 |
| 2026-12-15 | **Chat in the app.** | Players should not need Discord open; chat and dice share a log. | | §7.6 |
| 2026-12-15 | **Music (revised same day): source-agnostic. The GM plays music in any browser tab; the app captures that tab's audio as a separate music stream; track names optional, read by a helper (leaning: a small GM-side extension using Media Session metadata; manual fallback). No local files; no embedded player.** Synced playback kept as a fallback idea. | The GM uses YouTube Music, which cannot be embedded; "don't use files"; the project must not be nailed to one service because other GMs use other sources; wants it seamless, a separate stream, and names as an option. Tab capture works for any site with no per-service code. | One share click per session; GM's upload; a helper (extension) to install for names. | §7.8 |
| 2026-12-15 | **Music audio confirmed: capture any tab the GM picks ("Music source"), same for every source. Track names and optional thumbnails are wanted;** mechanism stays proposed (GM-side extension reading Media Session metadata, manual fallback). | Confirmed by the GM; works for YouTube Music, Tabletop Audio or any site; names and art make the banner useful ("best to have"); Media Session carries both. | Extension to install (not yet approved). | §7.8 |
| 2026-12-15 | **Music: tab streaming only, for now.** Audio-input device, local-file player, OS now-playing helper, Chromium app mode and an Electron GM app considered and deferred; Tauri avoided. | The GM: "just let's use tab streaming"; it works on every OS in a Chromium-based browser with nothing to set up; the others add setup, installs or per-OS builds. Native features stay behind plugins so an Electron wrapper remains possible without a rewrite. | Desktop music players are not covered unless the GM plays music in a browser tab. | §7.8 |
| 2026-12-15 | **Music source "input device" included from the start** (second choice after browser tab): same device list as the mic, stereo, voice processing off, titles manual. Moved out of the deferred list. | GM: "include it"; nearly free since the mic picker exists; covers GMs who don't play music in a browser, including line-in and virtual cables for desktop players. | No automatic titles for this source. | §7.8 |
| 2026-12-15 | **Optional video from the music tab,** low frame rate and size, shown as a small music tile players can hide; GM toggle, off by default. Extension for names becomes nice-to-have. | GM's request: with YouTube Music players get thumbnail and title for free; source-agnostic, no extension or per-service code. | Shows whatever is on that tab (keep it a dedicated music tab); extra upload. | §7.8 |
| 2026-12-15 | **Signed GM messages** (key pair per game, private key on the GM side, public key in player links; players ignore unsigned GM-only messages). Preferred only if invisible to GM and players; otherwise fall back to accepting the risk, which the GM is also fine with. Replaces the earlier "accepted risk" entry of the same day. | The GM chose it on condition it complicates nothing, and is fine with the risk too; cheap (Web Crypto, ~50 lines); also enforces GM-only mute and kick. | Slightly longer links; a new key means new links for everyone. | §7.14 |
| 2026-12-15 | **Guest links** (one-off people: talk or watch only, this session or until revoked, GM approves at the door) and **switchable table layouts** (GM sets, players may override, Follow GM default). | GM's requests after seeing the mockups; fixed player links don't cover occasional guests; different scenes and screens need different layouts. | More UI on the Games screen and in both top bars. | §5.10, §7.13a |
| 2026-12-15 | **Web app and launcher not connected;** the web app has its own game files and does not read the launcher's presets. | The GM has no plans to connect them; each tool can change or be dropped independently; no TOML reader in the web app. | Room and player links duplicated by hand while both are used. | §5.10, §9 |
| 2026-12-15 | **Player settings** (name, avatar, preset, start muted or with camera off) **saved on the GM's side in the game**, synced over the data channel; only device choices and personal volumes stay in the player's browser. Revised the same day from "all in the player's browser". | The GM didn't like settings living only in the player's browser; settings then survive a new device or cleared data; the game is the one description of the table; device IDs are only meaningful on one machine. | The GM's page must be online to save a change; avatars enlarge the game folder. | §5.10 |
| 2026-12-15 | **Games are stored objects** with persistent player links and per-game settings; **GM global settings** with host-level controls. Sessions and storage left open. | Several campaigns with different players and setups; players keep one link per campaign; no re-entry each session; the SDK has no director page, so host controls move into the app. | Storage choice still to make; possible overlap with the launcher's presets. | §5.10 |
| 2026-12-15 | **Plugin system decided; the GM turns each plugin on or off** (LLM, notes, dice and others). | The GM wants to run only what a session needs ("turn on/off my own LLM plugins, plugins for my notes, plugins for dice-bot"); advanced features must not touch the core; fewer active moving parts. | A small registration interface from early on; every plugin must cope with being off. | §5.9 |
| 2026-12-15 | **Shape confirmed by the GM:** SDK for chat, video and audio; plugins for features; embedded Excalidraw for art and as a player playground. | Matches the PRD's architecture; confirmed in the GM's own words. | | §5.1, §5.9, §7.3 |
| 2026-12-15 | **Dice library proposed:** `@dice-roller/rpg-dice-roller` (MIT); `@3d-dice/dice-box` (MIT) as optional 3D later. | Reuse principle: notation is fiddly and this library is mature and open; 3D is optional because it is heavy. | To verify both. | §7.7 |
| 2026-12-15 | **LLM listening is a GM-side plugin, not core.** | Not serverless: needs transcription plus a local model or paid API; players must consent. | | §7.12 |
| 2026-12-15 | **Board moved after call, chat, dice, music and OBS in the build order.** | With the SDK the call is our own code and must work first; tab share covers the board meanwhile. | Art stays a shared tab a little longer. | §11 |
| 2026-12-13 | **GM side is the GM's own app** that renders the Obsidian vault, not living inside Obsidian. | One browser, one site, fewest moving parts; Obsidian cannot be embedded. | Multi-window support is own work. | §5.5 |
| 2026-12-13 | **Reuse only when good, fully open and truly simpler.** Obsidian accepted as a closed-source exception for editing notes. | "Don't reinvent the wheel", but no lock-in and no extra glue. | | Principle 3 |
| 2026-12-13 | **Board is embedded Excalidraw; tldraw rejected.** | Excalidraw is MIT and has the editing tools; tldraw needs a licence key and watermark. | Tabs must be added on top. | §7.3 |
| 2026-12-13 | **Hidden GM rolls never sent;** rolls made in each browser. | Privacy by never sending; a group of friends needs no cheat-proofing, and cheat-proofing needs a server. | Not cheat-proof. | §7.7 |
| 2026-12-13 | **Voice effects stay in EasyEffects for now.** | It works at system level with no changes to the app. | Presets switched outside the app. | §7.9 |

## 14. Changes from version 0.1

- **Base technology:** VDO.Ninja SDK instead of the embedded VDO.Ninja app (§5.1). Principle 1 and the architecture (§5.1–§5.4) are rewritten; the old §5.1–§5.5 are now §5.5–§5.9.
- **New from the GM's 2026-12-15 wishlist:** quality presets (§7.2), chat (§7.6), avatars and per-person volume (§7.1), optional player drawing (§7.3), per-person OBS streams and spectator links (§7.10), screen share as a first-class feature (§7.5), notes editing as an open question (§7.11), LLM plugins (§7.12), plugin system promoted (§5.9).
- **Music** goes out as its own stream captured from whatever tab the GM plays music in (source-agnostic; YouTube Music for this GM), not through a second VDO.Ninja link; track names optional (§7.8).
- **Recording view** is now §7.10 and covers per-person output too.
- **Build order** starts with the call and moves the board to step 6 (§11).
- **Games, sessions, GM global settings and player settings** added (§5.10).
- **Plugins** can be switched on and off by the GM; dice library proposed (§5.9, §7.7).
- **Decision log** with reasons added (§13); every new decision in the body carries a *Why*.
- **Character sheets** added: Markdown per character, own sheet for players, all sheets for the GM, hidden GM notes (§7.11a).
- **Sheet template per game** and **automatic layouts** (the centre follows what the GM shares; Grid or Spotlight when nothing is shared) (§7.11a, §7.13a).
- **Removed:** the v0.1 question "whether the GM joins as VDO.Ninja director inside the console" (there is no director page in the SDK model; GM rights are in our own code).
