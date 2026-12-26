# GM wish register

[Guide](README.md) · 21 December 2026 · [Glossary](glossary.md) · [Engineering](technology.md) · [Acceptance checks](playtest.ru.md)

**Read the status as intent.** Core = essential to the GM’s games. Keep = accepted direction, possibly unfinished. Later = preserve for future work. Open = question, interest or trial. Replaced = historical idea with a newer answer. Out = deliberately excluded for now. Evidence of implementation lives in [the stabilization notes](stabilization.ru.md), [earlier reviews](review-0aabb43.md), code and tests. A Keep row does not promise a release date.

The first index preserves all 78 numbers in Claude’s [question log](archive/original/OPEN-QUESTIONS.md), including suggestions and questions that did **not** originate with the GM. Each Q link goes to the original wording and attribution. Later sections collect wishes outside that list. A row is the current reading of the cited material and the [later decisions](decisions.md). Reasons without a direct quotation are editorial summaries. Unresolved ideas stay open. The canvases are evidence of exploration only.

## Original questions and their disposition

| Source | Status | Subject and reason |
| --- | --- | --- |
| [Q01](archive/original/OPEN-QUESTIONS.md#L7) | Replaced | Link or copy files into each session → keep campaign files in the game. A session adds a time boundary, no file tree. |
| [Q02](archive/original/OPEN-QUESTIONS.md#L8) | Open | Logging is configurable. Exact defaults by category still need a decision because full archives can contain DMs. |
| [Q03](archive/original/OPEN-QUESTIONS.md#L9) | Out | Simultaneous board and screen would compete for space. Choose one central visual. |
| [Q04](archive/original/OPEN-QUESTIONS.md#L10) | Replaced | Per-session playlists and an internal player → external playback, Q75. Preserve existing music habits. |
| [Q05](archive/original/OPEN-QUESTIONS.md#L11) | Keep | Open or switch the board to private preparation. Players and OBS see a waiting message until the GM reveals the scene. |
| [Q06](archive/original/OPEN-QUESTIONS.md#L12) | Replaced | Cockpit variants 3b/3d/3e explored control placement. Use the existing table and the later settings review. |
| [Q07](archive/original/OPEN-QUESTIONS.md#L13) | Later | Split panels and pop-out windows could use multiple monitors. Defer window coordination. |
| [Q08](archive/original/OPEN-QUESTIONS.md#L14) | Replaced | Special note types → ordinary owner-managed documents. A handout can be an independent copy. |
| [Q09](archive/original/OPEN-QUESTIONS.md#L15) | Keep | Allow direct messages in archives. Disclose archive readers separately from live recipients. |
| [Q10](archive/original/OPEN-QUESTIONS.md#L16) | Keep | Preserve machine-readable events for analysis and editing. External tools can make Markdown or replay them. |
| [Q11](archive/original/OPEN-QUESTIONS.md#L17) | Open | Skip a returning visitor’s join form? Preserve deliberate device choices. A link remains the entry. |
| [Q12](archive/original/OPEN-QUESTIONS.md#L18) | Replaced | An entire player mockup is too coarse an approval. Preserve individually agreed behavior and review the running UI. |
| [Q13](archive/original/OPEN-QUESTIONS.md#L22) | Keep | Web table works independently. Personal launcher automation remains welcome when it saves effort. |
| [Q14](archive/original/OPEN-QUESTIONS.md#L23) | Replaced | Plain modules vs bundler settled in the implementation with Vite, React and TypeScript. See Engineering. |
| [Q15](archive/original/OPEN-QUESTIONS.md#L24) | Keep | [Cloudflare Pages](hosting.md) serves the static app for free. Separate stable and test addresses keep rehearsals independent of live games. A custom domain remains optional. |
| [Q16](archive/original/OPEN-QUESTIONS.md#L25) | Keep | Game art in files and published scenes. A separate public art host adds setup. |
| [Q17](archive/original/OPEN-QUESTIONS.md#L26) | Keep | GM now wants limited simultaneous drawing behind a flag. Keep full scene collaboration deferred. See G21. |
| [Q18](archive/original/OPEN-QUESTIONS.md#L27) | Keep | Edit your own notes in the app and externally. Preserve portable documents. |
| [Q19](archive/original/OPEN-QUESTIONS.md#L28) | Later | Obsidian panel for campaign research. Ordinary Markdown covers the basic need. |
| [Q20](archive/original/OPEN-QUESTIONS.md#L29) | Open | Obsidian syntax, wiki links, embeds and live editing need real note examples before choosing a renderer. |
| [Q21](archive/original/OPEN-QUESTIONS.md#L30) | Replaced | Separate Stage mode → one visual area for the board or a screen. |
| [Q22](archive/original/OPEN-QUESTIONS.md#L31) | Later | NPC voice effects. EasyEffects, helper and browser approaches remain alternatives. |
| [Q23](archive/original/OPEN-QUESTIONS.md#L32) | Later | Ask questions of GM notes or use a speaker-labelled transcript as context. No model or service selected. |
| [Q24](archive/original/OPEN-QUESTIONS.md#L33) | Replaced | Named sessions with independent settings and materials → temporary periods of play within one game. |
| [Q25](archive/original/OPEN-QUESTIONS.md#L34) | Keep | Portable versioned GM workspace, local seat files and device settings. Avoid trapping a campaign in a browser profile. |
| [Q26](archive/original/OPEN-QUESTIONS.md#L35) | Keep | Separate person links for OBS editing. Verify actual recorded tracks, since a link only supplies a source. |
| [Q27](archive/original/OPEN-QUESTIONS.md#L36) | Out | Plugin platform at launch would add distribution, compatibility and trust work before a concrete need. |
| [Q28](archive/original/OPEN-QUESTIONS.md#L37) | Keep | Listening levels belong to the listener’s device. They should not change another person’s mix. |
| [Q29](archive/original/OPEN-QUESTIONS.md#L38) | Replaced | Concurrent sheet editing and last-write-wins → one owner. Device conflicts still need recovery. |
| [Q30](archive/original/OPEN-QUESTIONS.md#L39) | Keep | Give selected people a handout via Send a copy. For people present, a chat attachment also works. |
| [Q31](archive/original/OPEN-QUESTIONS.md#L43) | Keep | Replace one invitation while retaining its seat. Everyone else keeps their links. |
| [Q32](archive/original/OPEN-QUESTIONS.md#L44) | Keep | Explain failures, blocked devices, unavailable actions and recovery. Brief GM absence should be survivable. |
| [Q33](archive/original/OPEN-QUESTIONS.md#L45) | Keep | Preserve saved data and existing invitations where possible. [Ask incompatible tabs to refresh](decisions.md#version-compatibility--agreed). |
| [Q34](archive/original/OPEN-QUESTIONS.md#L46) | Open | Six people plus OBS is a useful load scenario. Simulated peers help, real upload and playback still need measurement. |
| [Q35](archive/original/OPEN-QUESTIONS.md#L47) | Keep | Back up ordinary game folders independently. Keep credentials out of exports and shared replicas. |
| [Q36](archive/original/OPEN-QUESTIONS.md#L48) | Keep | Phone and tablet participation for players. The current phone scope is player participation. See U17 and F08. |
| [Q37](archive/original/OPEN-QUESTIONS.md#L49) | Replaced | The earliest milestone list has evolved. Use the GM minimum and post-implementation checklist below. |
| [Q38](archive/original/OPEN-QUESTIONS.md#L57) | Out | Claude’s internal-player-only simplification would drop the GM’s existing streaming sources. |
| [Q39](archive/original/OPEN-QUESTIONS.md#L58) | Keep | Avoid session copies. Duplicate a game file deliberately for a variant. |
| [Q40](archive/original/OPEN-QUESTIONS.md#L59) | Replaced | Claude suggested rolls follow To. GM chose two explicit commands independent of message recipients. |
| [Q41](archive/original/OPEN-QUESTIONS.md#L60) | Open | With G21, decide who may annotate, what survives a scene change and how GM control works. A separate layer is a proposal. |
| [Q42](archive/original/OPEN-QUESTIONS.md#L61) | Replaced | Always showing a sheet to GM conflicts with seat ownership. Share an independent copy deliberately. |
| [Q43](archive/original/OPEN-QUESTIONS.md#L62) | Later | Player pop-outs and per-player chat restrictions can wait. Friends need little moderation. |
| [Q44](archive/original/OPEN-QUESTIONS.md#L63) | Keep | Record useful events now when enabled. External replay can be built later. |
| [Q45](archive/original/OPEN-QUESTIONS.md#L67) | Open | GM force-follow was previously wanted. Claude proposed dropping it. Default follow and a personal return button are settled. |
| [Q46](archive/original/OPEN-QUESTIONS.md#L68) | Open | Label old canvas variants as historical. No request to delete the drawings. |
| [Q47](archive/original/OPEN-QUESTIONS.md#L74) | Replaced | Automatic layouts alone → offer adaptable layouts with a personal choice. |
| [Q48](archive/original/OPEN-QUESTIONS.md#L75) | Keep | One settings entry plus quick microphone and camera controls reduces duplicate navigation. |
| [Q49](archive/original/OPEN-QUESTIONS.md#L76) | Keep | Choose Board, Share or Nothing together. The final placement of every picker remains flexible. |
| [Q50](archive/original/OPEN-QUESTIONS.md#L77) | Keep | Elapsed session timer starts with actual play, even if the group gathered earlier. |
| [Q51](archive/original/OPEN-QUESTIONS.md#L78) | Keep | One Away mode, with a bell to bring people back. Break length is negotiated by voice. |
| [Q52](archive/original/OPEN-QUESTIONS.md#L82) | Open | [VDO.Ninja comparison](media.ru.md) recorded. M02 settles the default priority. Actual live and recorded quality still need measurement. |
| [Q53](archive/original/OPEN-QUESTIONS.md#L98) | Keep | GM files may include audio alongside notes, boards and images. Open tracks in the preferred player where possible. |
| [Q54](archive/original/OPEN-QUESTIONS.md#L99) | Later | Community voice or LLM extensions, including group reverb. Actual uses should justify the extension mechanism. |
| [Q55](archive/original/OPEN-QUESTIONS.md#L103) | Keep | Concern about inconsistent moving parts. Test each addition against the same ownership and interaction rules. |
| [Q56](archive/original/OPEN-QUESTIONS.md#L107) | Keep | Players need sheets and multiple notes without a permissions system or template editor. |
| [Q57](archive/original/OPEN-QUESTIONS.md#L108) | Keep | Omit session-specific settings. Separate evenings through events and logs. |
| [Q58](archive/original/OPEN-QUESTIONS.md#L109) | Keep | Preserve concerns and proposals so later work can revisit them without reconstructing the conversation. |
| [Q59](archive/original/OPEN-QUESTIONS.md#L111) | Keep | Simple and flexible code is a preference. Add user-facing switches only for actual use cases. |
| [Q60](archive/original/OPEN-QUESTIONS.md#L116) | Keep | Four settings scopes make persistence predictable. See the glossary for the theme override. |
| [Q61](archive/original/OPEN-QUESTIONS.md#L128) | Keep | Consistency and idempotency reduce learning and repeated actions after reconnects. |
| [Q62](archive/original/OPEN-QUESTIONS.md#L131) | Keep | Use Excalidraw for both illustrations and sketches. Past Draw.io workarounds do not prescribe interaction. |
| [Q63](archive/original/OPEN-QUESTIONS.md#L132) | Replaced | Parsing track names gave way to optional MPRIS metadata in Q75. Avoid provider-specific integrations. |
| [Q64](archive/original/OPEN-QUESTIONS.md#L149) | Keep | GM may create a custom theme or enforce a standard or custom one. Disable the player selector visibly while enforced. |
| [Q65](archive/original/OPEN-QUESTIONS.md#L151) | Keep | Separate GM camera, participant, visual and audio sources for editing. [Music only](archive/app-manual.md#who-is-let-in) isolates music. G18 covers monitoring. |
| [Q66](archive/original/OPEN-QUESTIONS.md#L152) | Replaced | Full player UI including chat in OBS → composed media or individual streams. Spectator links provide public chat. |
| [Q67](archive/original/OPEN-QUESTIONS.md#L153) | Replaced | Recent-image picker and a separate image mode → place art on the board. Revisit only if needed. |
| [Q68](archive/original/OPEN-QUESTIONS.md#L154) | Keep | Clickable links, expandable pictures, GIFs and small files reduce trips to another messenger. |
| [Q69](archive/original/OPEN-QUESTIONS.md#L155) | Keep | Game-level logging switch. Preserve messages, rolls, arrivals and departures. Away events were requested too. |
| [Q70](archive/original/OPEN-QUESTIONS.md#L156) | Open | GM raised dependency compromise and Bun. Evaluate the toolchain separately from adding product features. |
| [Q71](archive/original/OPEN-QUESTIONS.md#L157) | Keep | TypeScript is already the app language. Converting standalone browser scripts remains undecided. |
| [Q72](archive/original/OPEN-QUESTIONS.md#L158) | Later | Review implementation and dependency choices once stable. The GM wants to understand the resulting code. |
| [Q73](archive/original/OPEN-QUESTIONS.md#L162) | Keep | Board is the sole built-in surface for art. Screen sharing remains another visual source. |
| [Q74](archive/original/OPEN-QUESTIONS.md#L176) | Keep | Adapt to available space, including wide chat and narrow phones. Keep faces visible where possible. |
| [Q75](archive/original/OPEN-QUESTIONS.md#L188) | Keep | External music input with optional MPRIS metadata and a browser tab path. Browser-only use must remain practical. |
| [Q76](archive/original/OPEN-QUESTIONS.md#L210) | Keep | Game owns preparation and settings. Session marks one sitting for history, timer and logs. |
| [Q77](archive/original/OPEN-QUESTIONS.md#L224) | Replaced | Keep separate personal file lists and owner editing. GM-hosted storage and privileged browsing give way to local files and explicit copies. |
| [Q78](archive/original/OPEN-QUESTIONS.md#L243) | Replaced | Keep internal boundaries. Mandatory module toggles and a third-party plugin API are outside current scope. E06 adds deployment flags for risky features. |

## Playing and preparing a game

| ID | Status | Wish and reason | Evidence |
| --- | --- | --- | --- |
| G01 | Core | Conduct the evening without juggling tools. Conversation with faces, chat, dice, music, showing visuals and a watchable OBS recording define success for this GM. | [Minimum](decisions.md#minimum-for-the-gms-games) |
| G02 | Keep | Host and play in the browser without accounts, installers, typed passwords, extensions or a server the group operates. Personal desktop shortcuts are welcome. | [Access](decisions.md#browser-access-and-optional-desktop-tools) |
| G03 | Keep | Several games per workspace. Create, rename, switch and explicitly confirm removal because links and materials are affected. Back up or move the versioned folder. | [Scope](archive/original/V1-SCOPE.md#L17) |
| G04 | Keep | Join by familiar link, choose devices and display name, remember choices. Mute, disable camera, leave independently, or adjust one person’s volume without affecting others. | [Call](archive/original/PRD.md#L478) |
| G05 | Open | Sensible quality defaults, custom presets for good audio, good video, silent viewing, audio only and weak links. Preset contents remain open. GM controls call quality for now. | [Wishes](archive/original/PRD.md#L40) · [Scope](archive/original/V1-SCOPE.md#L24) |
| G06 | Keep | Highlight the active speaker including yourself in blue. GM can soft-mute, player can unmute. Avoid a complex moderator system among friends. | [Call controls](archive/original/V1-SCOPE.md#L29) |
| G07 | Keep | Away dims the screen, silences the call and cuts camera and mic. Keep chat usable. Restore previous states on return. Ring one or all, offer recall when GM returns. No break countdown. | [Breaks](archive/original/V1-SCOPE.md#L35) |
| G08 | Keep | Embedded Excalidraw, prepared scenes, images, drawing, erasing, moving, undo, zoom, auto-follow, manual exploration and Back to GM. Preserve the current concept. Tabs and covering rectangles were workarounds. | [Board](archive/original/PRD.md#L508) · [Clarification](principles.md) |
| G09 | Keep | GM shares a tab, window or screen. One working visual path suffices for minimum play. Keep existing sharing while its long-term priority is open. | [Minimum](decisions.md#minimum-for-the-gms-games) |
| G10 | Keep | YouTube Music is the GM’s usual source. Other players and services should work. After setup aim for one action. Independent stream, GM send level and monitoring, local mute and volume for each listener. Only GM controls playback. | [Music](archive/original/PRD.md#L582) · [Controls](archive/original/V1-SCOPE.md#L38) |
| G10a | Core | Support at least one music source on every supported GM setup without a metadata provider. When metadata disappears, fall back to audio alone without interrupting the session. | GM follow-up, 20 December · [Music availability](decisions.md#music-availability) |
| G10b | Core | **Important — music timeline for session reconstruction.** When session logging is enabled, save available track metadata (title, artist, album) with the time relative to session start. Record track changes, repeat plays and stops so the GM can reconstruct which music played when. If metadata disappears, mark the gap without interrupting playback. | GM request, 21 December 2026 · [Session timing](delivery.md#2-timing-and-visual-changes) |
| G11 | Keep | The GM wants [one Chromium extension](../chromium-music/README.md) to share tab audio, track name, artist, album and optional artwork. Bind metadata to the music tab to avoid showing unrelated activity. Preserve the request for transport controls where possible. | [Q75](archive/original/OPEN-QUESTIONS.md#L188) |
| G11a | Partial | Pick up music from an already playing desktop player such as VLC. The [Linux integration](../linux-music/README.md) pairs the dedicated input with MPRIS. Automatic mirroring of existing streams remains a lab experiment. | GM follow-up, 20 December · [Desktop options](technology.md#desktop-history) |
| G11b | Later | The GM wants future support for macOS and Firefox. Keep listening independent of the GM’s capture setup. Assess desktop player audio, tab audio and track details separately so missing metadata never blocks music. Check GM storage in Firefox separately from music. | GM follow-up, 20 December · [Storage and browser support](technology.md) |
| G11c | Later | If friends adopt the tool, evaluate an unlisted Chrome Web Store release for Windows and macOS, Edge Add-ons and a Firefox port via Mozilla Add-ons. Test capture and update support separately per browser. Keep ordinary listening extension-free. | GM follow-up, 25 December 2026 |
| G12 | Keep | Standard dice expressions including modifiers, Fudge, keep/drop and exploding dice. Show individual dice and totals where authorized. Discord remains a personal fallback. | [Dice](archive/original/PRD.md#L562) |
| G13 | Out | Separate initiative tracking, fixed game systems, dedicated character objects and sheet templates would add rules the group manages itself. | [Initiative](archive/original/PRD.md#L741) · [Seats](decisions.md#seats-and-access) |
| G14 | Later | Remember window positions across monitors, separate GM tools and player-view window. Companion devices may eventually share a seat. Keep a single active participant for now. | [Windows](archive/original/PRD.md#L258) · [Seats](decisions.md#seats-and-access) |
| G15 | Partial | Prefer invisible GM message verification if it adds no friction. Trust among friends is acceptable. Every invitation now carries the GM’s public key: personal, guest, spectator and OBS links. Its page greets the GM’s page only after that page [proved the key](../app/src/state/gmCheck.ts). The GM does nothing for it. The key stays the same for the life of the game, so the check never makes anyone copy a link again. Resetting links still replaces their secrets, as before. A shared link copied before 26 December 2026 has no key and still works without the check. Copy it once more to protect it. The GM’s screen share and music are believed only from the GM’s own connection. A stream name proves nothing, because any page in the room can send tracks under any name. So the GM’s page gives each viewer its own token twice: on the connection that carries the stream, and on the connection that viewer checked with the GM’s key. A page shows the screen or plays the music only from the connection that said its token ([FeedGate](../app/src/rtc/feeds.ts)). This rests on the signalling server stamping each message with its sender’s connection ID, as the key check does. A game file found without its key gets a new one, and **Game settings** tells the GM to send new links until the GM confirms. See G27 for taking the key to another machine. | [Privacy](archive/original/PRD.md#L731) · [Review](review-c906c03.md) · [Decisions to review](open-decisions.md) |
| G27 | Partial | The GM wants to run the same game from another machine. The app copies no files between machines by itself. **Game settings → Game → Move to another machine…** explains the two ways that work today: copy the folder `games/<game id>/` for the whole game, or save `game.json` for the GM’s access alone, which is the people, the links and their keys. A game in a folder that is not named after its ID is reported and not opened. A second GM page in another browser or on another machine now offers **Switch to this device**, like a player’s seat: it proves the game’s key, the first page leaves and the running session carries on. The board, a screen share and music start again by hand, and the log continues in the second folder. A session started on the second machine before the switch is closed in its log. **+ New game → Add its game.json…** puts a saved game file into the right folder and asks before it replaces a game that is already there. Open: keeping two copies of the folder in step; and a switch when the first machine does not answer (it crashed or is offline), which today opens the table without the running session and ends it for the players. The players’ pages know that session and could be asked. Backup to the GM (F17) covers players’ files and leaves the GM’s own game out. | Requested on 26 December 2026. The keys behind every link live in `game.json`. A game made again on a second machine gets new keys, and every sent link stops working. The file is plain and unprotected, as the group’s trust rule allows. Change people and links on one machine at a time: two copies of `game.json` drift apart when they change on one of them. |
| G16 | Keep | Test perceptible responsiveness, originally around one second for board, chat and rolls, and upload for six people plus OBS. These are targets to measure. | [Original targets](archive/original/PRD.md#L754) |

## Interface and feedback from actual builds

| ID | Status | Wish and reason | Evidence |
| --- | --- | --- | --- |
| U01 | Keep | Calm player view, game name, side rail, quick mic and camera selectors, visible Leave or End and elapsed time. Explain actions that are unavailable. | [Scope](archive/original/V1-SCOPE.md#L9) |
| U02 | Keep | One GM sheet with related actions together. Workspace above game dropdown. Group links and controls by person, keep common copy actions visible, tuck rare destructive actions away. | [Grouping](archive/original/DEV-PLAN.md#L353) · [Workspace](archive/original/DEV-PLAN.md#L499) |
| U03 | Keep | Keep Table / Game settings while connected. Remove redundant navigation only where equivalent. The left list highlights location, jumps and toggles sections on repeat. | [Navigation](archive/original/DEV-PLAN.md#L950) · [Correction](archive/original/DEV-PLAN.md#L1177) |
| U04 | Keep | Same profile, mic, camera, speaker and appearance controls for GM and players. Explicit Save and Cancel for profile drafts. One live microphone meter with automatic or manual sensitivity and cleanup. | [Controls](archive/original/DEV-PLAN.md#L524) · [Save](archive/original/DEV-PLAN.md#L965) |
| U05 | Keep | Theme and layout previews, adjustable scale, accent, background and font. Improve light theme readability and indicate enforced appearance. | [Reference](archive/original/DEV-PLAN.md#L319) · [Appearance](archive/original/DEV-PLAN.md#L767) |
| U06 | Open | Try compact icons or emoji where they improve scanning. Avoid assuming that the latest drawing solves the GM’s ergonomic concerns. | [Icons](archive/original/DEV-PLAN.md#L728) |
| U07 | Keep | Camera-off avatar, optional large pictures, separate small and sharp versions to control transfer and avoid blurred faces. | [Images](archive/original/DEV-PLAN.md#L1000) |
| U08 | Keep | Let users blur their camera background, replace it with an image they upload, or remove a green screen. | [Camera](archive/original/DEV-PLAN.md#L707) |
| U09 | Keep | Slash button, discoverable examples, keyboard navigation, paperclip, drag and drop, paste, preview and full-size media. Surface type restrictions before picking. | [Chat trial](archive/original/DEV-PLAN.md#L235) |
| U10 | Keep | Resizable chat, usable wide and side file views, clear hints. Avoid losing a note when switching panels. Check Auto, side, top, grid and speaker layouts with and without visuals. | [Layouts](archive/original/DEV-PLAN.md#L695) · [Morning notes](archive/original/DEV-PLAN.md#L1173) |
| U11 | Keep | Speaker big tolerates pauses, holds the last speaker in silence and gives the visual equal space. Judge with two and three or more people. Exact timing is a trial. | [Speaker](archive/original/DEV-PLAN.md#L867) |
| U12 | Keep | Centered Report a problem form with a letter the user can send. Other GMs and players need a way to report bugs. | [Feedback](archive/original/DEV-PLAN.md#L983) |
| U13 | Keep | Show only a few recent files then expand. Offer easy folder access where supported. Respect the newer ownership boundary. | [File UX](archive/original/DEV-PLAN.md#L621) |
| U14 | Keep | Apply one model to all invitations and OBS sources, including per-link quality. Which fields travel with the link, how old URLs behave and whether live changes require a separate action are open. | [Explicit request](archive/original/DEV-PLAN.md#L650) · [Proposal](media.ru.md) |
| U15 | Keep | Verify real bitrate, resolution, microphone response and layouts. A stored setting is insufficient evidence. Include Best versus Same as the call. | [Measurements](archive/original/DEV-PLAN.md#L679) |
| U16 | Out | A master slider for all voices and duplicate quality settings per player were cut. Low bandwidth mode and M03 address actual local bandwidth needs separately. | [Cuts](archive/original/V1-SCOPE.md#L22) |
| U17 | Keep | Simplified phone view for players. Prioritize the table, chat and audio. Allow play without a permanent participant grid or camera video. Account for screen space, bandwidth and storage. Keep GM hosting on desktop. | [Mobile player view](decisions.md#mobile-player-view) |
| U18 | Keep | Offer **Low bandwidth mode** on any player device before joining and in settings. Keep the top checkbox visible while active or on compact touch screens. Pause automatic transfers without changing the saved file sync preference. | [Phone controls](decentralization.md#phone-controls) |
| U19 | Keep | Keep the application interface in English on all devices, including new warnings and mobile controls. Russian discussion and playtest notes can stay in Russian. | [Working across agents](README.md#working-across-agents) |

## Later decisions with Codex

These rows preserve the later conversation, including changes to older wishes. Links lead to the detailed records. The order of implementation is a separate choice.

| ID | Status | Wish and reason | Record |
| --- | --- | --- | --- |
| T01 | Keep | One seat per game. Its personal invitation is sufficient for access, including available personal files. Manage names, avatars and characters yourself. No account or device enrollment. | [Seats](decisions.md#seats-and-access) |
| T02 | Keep | Explicit takeover on a second device. Preserve unsent work on the old one. A new device can retrieve only available copies. | [Devices](decentralization.md#switching-devices) · [T22 playtest](feedback-2026-12-20.ru.md#t22) |
| T03 | Later | Make a guest permanent without creating a moderation system. Shared guest identities need an explicit transition. | [Seats](decisions.md#seats-and-access) |
| T04 | Keep | Leave voluntarily, Kick with immediate rejoin allowed, remove a seat for cleanup or permanent exclusion, replace one key or reset all. Preserve available metadata and files. | [Seats](decisions.md#seats-and-access) |
| T05 | Keep | Permanent players can meet from an empty table and use a new invitation without GM. Apply newer known GM rules even with file sync off. Accept delayed revocation among disconnected friends. | [Admission](decentralization.md#admission-and-updates) |
| T06 | Keep | Visible idle state even with GM. Only regulars and GM. Chat, dice and files available. Music, board presentation and screen sharing wait for Start. | [Lifecycle](decentralization.md#session-lifecycle) |
| T07 | Keep | Explicit Start and End. Keep regulars connected, remove temporary audiences at End, put OBS on standby. Two minutes after the last regular or GM leaves, end unless one returns. | [End](decisions.md#ending-a-session) |
| T08 | Open | GM suggested a warning and End after 30 minutes of GM absence. Trial settings warn at 25 and end at 30. Verify timing and network splits. | [Timeout](decisions.md#ending-a-session) |
| T09 | Keep | Visible chat persists across timestamped dividers. Late arrivals receive only eligible current-session history from Start, even with logging off. New idle joins start fresh. | [History](decentralization.md#conversation-dice-and-history) |
| T10 | Keep | Chat targets people present. Show live GM visibility for DMs, enabled by default and configurable. Reserve Private and the lock for genuinely inaccessible content. | [Audiences](decisions.md#audiences-and-history) |
| T11 | Keep | Spectator list, optional names or generated labels, access to public messages, shared files, pictures and rolls. Same chat window with spectators-only or spectators plus GM. GM may address spectators, regular players cannot target them. | [Audiences](decisions.md#audiences-and-history) |
| T12 | Keep | /r public, /br result only for GM until Reveal. Everyone sees the fact of the roll. No silent mode, separate /gmr or recipient-dependent roll. Rejoining must preserve reveal state. | [Dice](decisions.md#dice-commands--agreed) |
| T13 | Keep | Full logs for GM and permanent seats can contain DMs hidden in live chat. Explain this. Guests and spectators retain only their visible information. OBS receives no chat or archive. Unrevealed results stay GM-only. | [Archive](decisions.md#session-archive) |
| T14 | Keep | Log speech intervals by default when logging, including overlap, plus joins, rolls, reveal time, scene loads and media transitions. No individual board strokes. External analysis, replay and editing need timing. | [Events](decisions.md#session-archive) |
| T15 | Keep | External OBS links stay out of spectator counts. No external recorder indicator requested. GM handles communication. | [Audiences](decisions.md#audiences-and-history) |
| T16 | Keep | Record camera and mic on each device, preserve timestamped segments and collect originals via optional P2P. Test the first consent flow and storage limits during rehearsal. | [Recording](delivery.md#7-distributed-recording) |
| T17 | Later | GM recovery from replicas and live handoff between GM machines. Today transfer the GM workspace independently. Clarify cross-device handoff before development. | [Recovery](decisions.md#gm-access-on-another-computer--option-a) |
| T18 | Replaced | Mandatory offline launch, PWA milestone, combined home screen and saved invite manager → link-only entry. Revisit offline use later. Local persistence still matters. | [Entry](decisions.md#link-only-entry--revised-scope) |
| T19 | Keep | Implement and run technical checks first. GM will play afterwards using a prepared checklist. A real game is no prerequisite for implementation. | [Current handoff](README.md) |
| T20 | Out | Automatic video editing is excluded even from long-term plans. Keep the outputs and portable event data useful to external tools. This corrects the earlier scope of T16. | [Recording scope](decisions.md#recording-scope) |

## Personal files and synchronization

| ID | Status | Wish and reason | Record |
| --- | --- | --- | --- |
| F01 | Keep | Own files locally by default. Choose a folder when first opening Files, allow changes and external edits. Browser storage and export where needed. Let both GM and players copy files when changing storage or switch without copying. Preserve the originals. | [Files](decisions.md#files) |
| F02 | Keep | Multiple Markdown notes including character sheets, images, inline PDFs. GM can also keep boards and music. Show type and size caps before import. Notes, pictures and PDFs share a 10 MB limit for personal files, sent copies and GM backups. | [Types](archive/original/DEV-PLAN.md#L832) · [Limits](archive/original/DEV-PLAN.md#L935) |
| F03 | Keep | Obvious editability, automatic periodic saves, visible progress and prominent failure. Undo, recovery snapshots and export. Git remains user-managed. | [Saving](archive/original/DEV-PLAN.md#L879) · [Files](decisions.md#files) |
| F04 | Replaced | GM browsing player documents or dropping a file directly into another folder → administrative metadata only and explicit Send a copy. Trust does not require opening others’ work casually. | [Files](decisions.md#files) |
| F05 | Keep | Anyone with a permanent seat including GM can send independent copies to one or many. Persist offline deliveries on the sending device until both ends overlap. Show pending delivery. The receiver’s choice to accept or reject is F19. | [Delivery](decentralization.md#send-a-copy) |
| F06 | Later | Automatically updated shared rules, lore and sheets would help. Independent copies first. No coediting or GM edits to someone else’s original. | [Files](decisions.md#files) |
| F07 | Replaced | → F17, backup to the GM only. Switched off by F13 on 26 December 2026. Was Keep. The GM stores copies for others by default. Permanent players sync their own files by default. Keep the two switches independent and respect saved choices. Never assume a backup exists. | [Modes](decentralization.md#optional-file-synchronization) |
| F08 | Replaced | → F17. A phone backs up to the GM like any other device. Switched off by F13 on 26 December 2026. Was Keep. Simple phone sync settings. Sync the player's own files by default, respect available traffic and storage. Target Linux, macOS, Windows, iOS and Android. | [Phone controls](decentralization.md#phone-controls) |
| F09 | Keep | Exclude credentials, settings, log archives, snapshots and unrelated metadata. Isolate other people’s replicas from normal browsing, export, search and LLM agents. Protection method open under the trust model. Under F17 copies sit in the GM’s folder, and rules 3 and 8 carry this wish. | [Boundaries](decentralization.md#storage-trust-and-agents) |
| F10 | Open | Snapshot depth, replica quotas, encryption, expiration, mobile volunteering and handling divergent edits. Keep unavailable distinct from empty. F17 answers encryption (none), expiration (30 days after deletion) and divergent edits (the person decides). Snapshot depth and phone data use stay open. | [Questions](decisions.md#remaining-questions) |

### File backup: from peer sync to backup to the GM

26 December 2026. This section replaces the plan in F07–F10. It says what is decided, what is parked and why.

**How the idea changed**

| Step | Idea | Why it changed |
| --- | --- | --- |
| 1 | Full decentralization. Any permanent seat can store copies for the others, so files survive without a central point (F07–F10). On 20 December both defaults were switched on. | |
| 2 | Switch it off (F13) and consider removing it (F14). | The GM read the rules as the code has them and could not predict them. It was a one-way backup onto other browsers, called sync. A deleted or renamed file stayed on other browsers for good and kept being offered back. One refused file blocked every file after it. A bad edit replaced the good copy within seconds. |
| 3 | Backup to the GM (F17). | The GM: full decentralization was inconsistent. The GM is already the central point for admission, the roster, the board and the logs. Some decentralization stays, for calls and for playing without the GM. Files get one place, the GM. |

**Wishes**

| ID | Status | Wish and reason | Acceptance check |
| --- | --- | --- | --- |
| F13 | Keep | Switch peer sync off for now with the `peerSync` flag. Keep Send a copy (F05), so people can still exchange files. Tell everyone plainly that their files are not backed up anywhere. Done on `feat/peer-sync-off`. **Ended on 26 December 2026:** F17 is built, the old peer sync code and its flag are removed, and the flag is now `backup`. | With the flag off, no sync panel is shown and no copies travel. The GM’s file settings, a player’s first storage choice and a player’s **Files & Storage** each say “Your files are not backed up anywhere” and name the place. Send a copy works as before. |
| F14 | Replaced | Remove peer sync completely, code included → repair it as backup to the GM (F17). The reasons for removal were the faults in step 2. F17 answers each of them with a rule. | See F17. |
| F17 | Keep | **Backup to the GM.** A permanent player’s files are copied to the GM, and only to the GM. Players no longer store copies for each other. A player who moves to another machine gets the files back from the GM. **Built on 26 December 2026** in [backup.ts](../app/src/state/backup.ts): ordinary files under `games/<game>/backups/<seat>/`, see [how it is kept](../app/src/state/backupFolder.ts). The limit counts the files as they are now. Earlier versions and deleted files come on top of it. | The rules below hold. A player can explain what happens to a deleted file, an edited file and a full store. |
| F18 | Later | **Parked** (confirmed by the GM on 26 December 2026). Automatic two-way sync between one player’s devices. It needs deletions to travel between devices, or the second device uploads again what the first one deleted. Restore all (F17) already covers moving to another machine. One active device per seat keeps this manageable later. | Not planned. Reopen only if Restore all proves not enough in play. |
| F15 | Later | **Parked** by the GM on 26 December 2026. Optional, needs consideration. Let a person name a cloud drive such as Google Drive as the place for their files. Under F17 this matters most for the GM, whose own files have no backup. **To consider.** The app has no backend, so each provider needs its own sign-in and browser access. A desktop sync client that mirrors an ordinary folder may already do this with no code. Two computers writing one workspace, offline play and what the provider can read all need answers. | A written comparison of “choose a folder your cloud client already syncs” against a built-in provider, before any code. |
| F19 | Keep | A file someone sends you (F05) waits for your answer: **Accept** or **Reject**. Today it is saved into your files by itself. Only Low bandwidth mode asks first, and it has no way to refuse. **Reason.** Your files are yours, they count against your limit, and under F17 they are then backed up to the GM. **Built on 26 December 2026**, with these answers to the open details. The sender is told about a reject and stops offering that file. An offer stays as long as the sender is at the table, and comes back when they return. There is no “always accept from this person”. A reject is remembered while the page is open, so a reload can show the same offer once more if the sender did not hear the answer. | A sent file appears as an offer with the sender, name and size. Accept saves it. Reject saves nothing and removes the offer. Nothing reaches the files or the backup before Accept. |
| F16 | Keep | A person whose files live in the browser must be able to export them, all at once. Browser storage disappears with the site data, and a phone cannot choose a folder. Built on 26 December 2026: **Files & Storage → Export all files** saves one `.zip` made by [a small writer of our own](../app/src/state/zip.ts), without compression. Removed files are left out. | One action in **Files & Storage** saves every file of the seat, with note history, to the device. It works on a phone. The no-backup note (F13) points to it. |

**Rules of F17**

“GM” means the GM stated the rule on 26 December. “Confirmed” means it was proposed in that discussion and the GM accepted the set with “more or less like that”, so its details may still move.

| # | Rule | Source | Why |
| --- | --- | --- | --- |
| 1 | Players back up to the GM only. | GM | One place for copies. No question of which player holds which version. |
| 2 | Copies are ordinary files in the GM’s game folder. No encryption. | GM | Copies live where the storing person’s files live. The group trusts its members. The GM can open the folder and read everything, and that is accepted. |
| 3 | The GM sees which players back up and how much space each takes. The app gives the GM no way to open or edit those files. | GM | The GM manages disk space. Trust does not mean reading others’ work casually (F04). |
| 4 | A file its owner deleted stays at the GM for 30 days, then goes. | GM | A mistake can be undone. Dead files stop filling the store. A renamed file counts as a deleted one and a new one (confirmed). |
| 5 | On a conflict the person decides, with an option to take the latest version. | GM | The person knows which version matters. |
| 6 | The choices are Keep mine, Keep the other and Keep both. The newer version is marked, so taking the latest is one click. It is never automatic. | Confirmed | Device clocks can be wrong, and a silent “newest wins” loses work. |
| 7 | Everything is configurable. A player can switch backup off. The GM can refuse to store. | GM | Nobody is forced to share files or disk space. |
| 8 | Copies sit in their own folder beside the GM’s files, one subfolder per seat, clearly marked. | Confirmed | The GM does not open them by accident. An agent or a search can be pointed at the GM’s own files only. |
| 9 | Players are told in one sentence that the GM can read backed-up files. | Confirmed | Rule 2 must not be a surprise. |
| 10 | A new device offers **Restore all my files**. | Confirmed | It covers moving between machines without F18. |
| 11 | Backup runs only while the player and the GM are both at the table. The player sees the date of the last backup. | Confirmed | There is no server. The app must not claim a copy it did not confirm. |
| 12 | A file the GM’s page refuses is skipped and named. It does not stop the files after it. | Confirmed | Fault found while reading the old rules. |
| 13 | The GM’s own files have no backup. The no-backup note stays for the GM. | Fact | Nobody stores copies for the GM. F15 is the answer. |
| 14 | The GM sets storage per seat, with a default of 100 MB. The fixed cap is 500 current files per seat. | GM | A player can back up a full collection of small notes without the GM having to adjust a second quota. |
| 15 | The GM’s machine keeps one previous version of each backed-up file, without asking. The player sees it only as one action, **Restore the version from before the last change**. | GM | A bad edit must not destroy the good copy. One version and one button keep the player’s flow free of choices. |
| 16 | A phone has no backup switch of its own. Backup follows **Low bandwidth mode**: off means it runs by itself, on means it waits for **Back up now**. | GM | Players already know this switch. A browser cannot reliably tell a page that it is on mobile data. |
| 17 | The backup goes only to a GM page that proved it holds the game’s key. A personal link from before the GM check has no backup and says: “To back up your files to the GM, ask the GM for a new personal link.” | GM | On such a link the files would go to whoever sits on the GM’s place. A leaked old link must not hand a stranger everyone’s files. |
| 18 | The copies of other people’s files that peer sync left in browsers are deleted, one release after the backup is published. | GM | Rule 1. The delay keeps a player’s only spare copy reachable until the GM’s folder has their files. |

**Known limits of what is built** (26 December 2026, after an independent review)

| Limit | Example | Why it stays |
| --- | --- | --- |
| The limit of a seat counts its files as they are now. Earlier versions and deleted files take disk space on top of it. | At the default allowance, 100 MB of current files plus up to 500 previous versions and 100 deleted files of up to 10 MB each can take about 6.1 GB per seat. | It is bounded, and the GM’s panel and the guide say so. Counting them in the limit would make a full backup refuse an ordinary edit. |
| At most 100 deleted files are kept per seat. The oldest goes first. A rename counts as a deletion and a new file. | Ann renames 120 files in one evening. The 20 oldest deleted copies are gone before their 30 days. | A cap keeps the folder bounded. The guide says it. |
| Deleted files past their 30 days are cleared when that seat next talks to the GM’s page. | A player leaves the game. Their backup folder stays until the GM deletes it. | The GM owns the folder, and the app never deletes a whole seat’s backup by itself. |
| Two devices of one seat are not kept the same (F18 is parked). The app never deletes a file on a device. | Ann’s laptop has `Sheet.md` in an old state. On her phone she changes it and then deletes it. The laptop sits down and backs up its old copy as the live file, without a question. The phone’s last text is in **Deleted files** for 30 days. | A question is asked only when a live file of that name is in the backup. Asking here too needs the deletion to travel between devices, which is F18. |
| A file that is on the device but too large, of another kind, or past 500 files is not backed up. What the backup already holds of it stays as it was. | A note grows past 10 MB. The page names it. The backup keeps its last smaller version. | The backup never takes “too large now” for “deleted”. |
| The backup of a seat is listed again every two minutes, and at once when something changed on the device. | A change made on Ann’s phone shows on her laptop as a difference within two minutes. | A full listing every 15 seconds cost about 16 kbit/s for 100 files. |
| The GM’s page checks names and sizes of backed-up files, not their content. | A changed page could store any bytes under a name like `map.png` in its own seat’s folder. | Behaviour inside one’s own seat is trusted (see the [trust rule](decisions.md)). It cannot reach another seat’s folder. |

**Considered and dropped**

| Idea | Why it was dropped |
| --- | --- |
| Players store copies for each other, each where their own files live (folder or browser). | Replaced by rule 1. Only the GM stores, and the GM has a folder. |
| Encrypt copies with a key from the personal link. | The GM issues the links and could decrypt anyway. Trust is the accepted answer (rule 2). |
| Keep copies in separate application storage, away from the folder (F09). | Copies in the folder survive a browser reset and travel with the GM’s backup. Rules 3 and 8 keep the intent of F09: no casual reading, no agents by default. |

## Desktop launcher and engineering preferences

The GM retired the launcher from this repository on 20 December 2026. L01–L07 retain their original status as a record of desktop preferences. See the [launcher decisions](archive/launcher/PRD.md#L511) and [archived implementation](archive/README.md#desktop-launcher). Desktop preferences never become installation requirements for a web participant.

| ID | Status | Wish and reason | Evidence |
| --- | --- | --- | --- |
| L01 | Keep | Linux including NixOS and other distributions. Reproducible launcher, simple CLI picker and checks. Reduce manual game preparation across machines. | [Platform](archive/launcher/PRD.md#L532) |
| L02 | Keep | Private editable game presets with per-machine overrides, hostname or explicit choice, no duplication. Dedicated Chromium profile and tabs or separate windows. | [Presets](archive/launcher/PRD.md#L554) |
| L03 | Keep | Start configured apps including Discord. Use native OBS scene, profile and collection names. Leave running OBS untouched. Only record on explicit opt-in. Never terminate unrelated apps on exit. | [Native applications](archive/launcher/PRD.md#L532) |
| L04 | Keep | Copy individual invitation text plus shared links. Keep GM URLs separate. Show component failures, continue where possible and list manual checks. | [Invites](archive/launcher/PRD.md#L250) |
| L05 | Out | Drive and Roll20 launch steps were explicitly left out. Avoid unused setup. | [Preferences](archive/launcher/PRD.md#L517) |
| L06 | Open | Session overrides, private preset sync, second-machine OBS setup and verification. Earlier MKV, 30 fps and Indistinguishable Quality wish differs from observed profile. No automatic change. | [Unresolved](archive/launcher/PRD.md#L616) |
| L07 | Open | Optional helper for routing, player controls and voice effects. Reusing the launcher is undecided. Keep YouTube and the existing desktop flow available. | [Roadmap](archive/launcher/PRD.md#L635) |
| E01 | Keep | Prefer mature open components where reuse simplifies work. Version changes in Git, use Git LFS for project pictures and keep private presets out. | [Principles](archive/original/PRD.md#L84) · [Images](archive/original/DEV-PLAN.md#L594) |
| E02 | Keep | Preserve reasons, alternatives, doubts and changed decisions. Keep Claude and Codex records separate and make the common reading order discoverable. **Changed by the GM on 26 December 2026:** the documents live in one folder, `web/docs`, named for what it is and not for a tool. A tool’s name stays only where it is the fact being recorded, such as who made a proposal. | [Principles](archive/original/PRD.md#L84) · [Guide](README.md) |
| E03 | Keep | Limit what downloaded packages can execute during installation. Keep updates deliberate and verify fresh builds. | [Dependency notes](../app/DEPENDENCIES.md) |
| E04 | Keep | Keep common interactions fast on constrained connections. Prioritize live conversation over catch-up and surface stalled transfers. | [Implementation notes](archive/guide-2026-12-20.md#implementation-checkpoint) |
| E05 | Keep | Favor small, readable components that can be extended independently. Preserve a clear, attractive interface with little to learn. Evaluate new controls through actual tasks. | [Principles](principles.md) |

## Feedback after the seven tasks

19 December 2026 · [GM feedback and rationale](feedback-2026-12-19.ru.md) · [Technical comparison with VDO.Ninja](media.ru.md) · [Baseline implementation](delivery.md)

This section adds to G08, G10, U12–U16 and F01–F09. **Keep** covers the requested outcome. The GM approved the order. [Implementation and checks](round-two.md) record initial engineering choices separately from product intent.

| ID | Status | Wish or finding | Reason and boundary |
| --- | --- | --- | --- |
| G17 | Keep | Name the web app **TTRPG.Ninja**. The GM renamed the [GitHub repository](https://github.com/elias-gvin/ttrpg-ninja). | The product now covers play itself. See [hosting](hosting.md) for the two public addresses. |
| F11 | Keep | Move file exchange, folder access and sync into their own settings section for GM and players. Link there from Files. | Remove duplicate file browsing under People. Keep failures visible at the table and retain explicit copy and storage choices. |
| U20 | Open | Review People, Players and Seats against the glossary. | Membership persists between visits. Guests and spectators have no permanent seats. |
| U21 | Keep | Configurable feedback destinations and screenshot attachments. Leave real addresses empty. | A copied report needs a clear destination. People should control which images leave their device. |
| G18 | Keep | Let the GM hear the outgoing music from a browser tab, accepting possible echo. | Check the level sent to everyone independently of the source tab and listener volumes. |
| G19 | Keep | Consistent board open and save actions starting in the GM’s game folder. | Avoid extra dialogs and folder hunting. Protect the current drawing and original scene file. |
| G20 | Keep | Fix the GM’s grid missing for players. | A shared tactical map needs the same reference points after edits, joins and reconnects. |
| U22 | Keep | Compare what GM, players, guests, spectators and OBS actually see and hear. | Separate defects from intentional audience, layout, follow, volume and data-saving differences. Local audit complete. Physical-device checks remain. |
| G21 | Keep | Limited simultaneous board editing under `boardAnnotations`. | The first trial used temporary marks over a GM-controlled scene. [G23, G24 and G26](#playtest-on-20-december-2026) cover pen quality, native co-editing and simpler controls. |
| M01 | Keep | Explain and verify Best / Same as the call during recording. | The old hint contradicted the live switch. Verified with synthetic OBS footage. Test a real session next. |
| M02 | Keep | GM chooses video priority between call and OBS. Default to proportional reduction when upload is insufficient. | GM selected D with C as the default. Preserve participant resource limits. |
| M03 | Open | Codex proposes separate capture, send, receive, OBS link and local recording controls, with simple presets. | Receiver demand, available upload, mobile limits and recording quality can differ. |
| M04 | Open | Codex proposes actual media statistics and prioritizing speech and live events over background transfer. | Observe congestion before tuning quality. Keep diagnostics optional and avoid exposing invitations. |
| M05 | Keep | Offer an optional SFU under `sfu`, starting with the GM camera. Keep ordinary P2P play available. | Reduce upload for multiple viewers. Meshcast is acceptable to evaluate. Allow for a future home server or rented host. No provider commitment. |
| E06 | Keep | Gate risky experiments separately. Preserve core play, existing data and explicit consent. | The GM requested SFU, annotations and other risky capabilities. See [deployment flags](technology.md#feature-flags) for scope and defaults. |

## Playtest on 20 December 2026

[GM feedback, recording timestamps, code findings and suggested checks](feedback-2026-12-20.ru.md). See [what shipped for testing](feedback-2026-12-20.ru.md#проверка-изменений). U24 is deferred and G24 remains parked.

| ID | Status | GM request or finding | Scope and checks |
| --- | --- | --- | --- |
| U23 | Keep | Stage a file picked with the chat paperclip in the draft until **Send**. | Extend U09. Show the attachment and recipient. Allow removal before sending. Use the same draft for paste and drop. |
| G22 | Keep | Let authors delete their own chat messages and leave a visible deletion notice. | Preserve rolls, saved logs and downloads. Replace the original entry in live chat. |
| U24 | Later | Improve scaling. Consider separate text size and interface size controls. | Extend U05. Check readability, wrapping and access to controls at large sizes on narrow panels. |
| U25 | Keep | Keep attachment errors with long filenames inside the chat form. | A 5.4 MB file exceeded the 3.2 MB limit. The error overlapped the settings rail. Preserve both sizes. |
| G23 | Keep | Fix player **Pen** strokes losing their shape while drawing. | See G21. If a usable fix is too costly, disable annotations via `boardAnnotations`. Keep ordinary board viewing and GM editing available. |
| G24 | Later | The GM wants native co-editing only if it is simple and largely built in. | [The 0.18.1 check](feedback-2026-12-20.ru.md#g24) found element merging only. Defer custom synchronization. G23 can be addressed independently. |
| U26 | Keep | Include yourself in the **Speaker** layout when you talk. | Extend U11. Apply the usual timing to local speech, with and without a board or screen. Verify camera and avatar cases. |
| U27 | Keep | Keep **Mute** visible in the GM’s participant menu when the player’s mic is off. | Extend G06. Grey it out and disable it. Re-enable it when the mic comes on. Keep the participant’s ability to unmute. |
| G25 | Keep | Give the GM a way to turn off a player’s camera for the table without disconnecting them. | Codex suggests the same one-way control as mic mute. Only the player can turn their camera back on. |
| U28 | Keep | Stop implying the GM must click to admit someone during automatic session checks. | Show **Checking session…** once. Reserve approval wording for an actual pending request. |
| T21 | Keep | The GM proposes an optional checkbox to request approval when someone joins. | [Entry policy and trade-offs](feedback-2026-12-20.ru.md#t21). Opt-in for shared guest and spectator links. Keep permanent seats and OBS automatic. |
| T22 | Keep | A player following the same personal link on a computer while playing on a phone gets stuck waiting for the GM until the phone leaves. | [T02 takeover missing](feedback-2026-12-20.ru.md#t22). Offer an explicit switch or cancel on the second device. Keep one active seat and preserve unsent work on the first device. Independent of T21. |
| G26 | Keep | [Simplify temporary annotations](feedback-2026-12-20.ru.md#g26) to Pen, color, width, personal Undo / Redo and Clear mine. Remove the list of marks. | Builds on G23. The GM suggests keeping only Clear all annotations for moderation. Separate the GM’s regular drawing tools and the permission to annotate. |
| U29 | Keep | [Annotations were missing on a phone](feedback-2026-12-20.ru.md#u29). | Verify visibility of existing strokes and access to drawing controls separately. Compare the same player role on phone and desktop, including late joins and rotation. |
| U30 | Keep | Match Excalidraw to the local app’s light or dark theme. | Check map contrast in both themes and verify what other players and OBS see when a participant changes themes. |

## User feedback on 21 December 2026

| ID | Status | User request | Acceptance check |
| --- | --- | --- | --- |
| U31 | Keep | Slowly scroll the current track title horizontally when it is too long for the player in the table header. | The entire title becomes readable as it scrolls. A title that fits stays still. |
| U32 | Later | As a lower-priority alternative, show an equalizer-style visualization in the player. | Bars for different frequency bands rise and fall with the music. |
| U33 | Keep | Rename the board annotation tool from **Pen** to **Brush**. Pair the label with a paintbrush icon in the [shared SVG style](../app/src/ui/icons.tsx). Replace the pixel dropdown with circles whose diameters show the available brush sizes. A slider is an alternative. | Players can distinguish the brush from the Edit pencil, see the selected thickness and choose a thinner or thicker stroke without reading pixel values. Use “Brush” consistently in accessible labels for color and width. |

## Music source menu

| ID | Status | User request | Acceptance check |
| --- | --- | --- | --- |
| U34 | Keep | Show **Browser tab…** and any available **TTRPG Music** inputs directly in the GM’s music menu. Group all remaining devices under **Other audio inputs**, collapsed by default. | Every input remains selectable and appears once. Preserve the active source indicator and warnings for output monitors. If TTRPG Music is unavailable, the browser tab and other available inputs remain accessible. |

## Documentation and support

### E07 · Public documentation site · Keep

Use [VDO.Ninja’s documentation](https://docs.vdo.ninja/) as a navigation reference. Keep articles short, with steps, screenshots where useful, limitations and related links. Provide full-text search, mobile navigation, light and dark themes, and a sidebar with Getting Started, Game Master, Players, Features, Recording & OBS, Troubleshooting, and Privacy & Security.

Give GMs, players and spectators a searchable guide to every feature and its limits. Start with common tasks, then explain where to find each control, its default, who can use it and who sees the result. Cover desktop and mobile, storage and sync, the board, chat, calls, music, recording and OBS. Label experimental features and browser limitations. Include troubleshooting examples such as why a muted microphone still has a local level meter.

Use the [glossary](glossary.md) and [playtest checklist](playtest.ru.md) to check coverage against the released app. The [possible docs address](hosting.md#optional-custom-domain) is still open.

**Music setup guide · GM follow-up, 21 December 2026 (G10–G11b).** Show how to share music with a title and cover. Players need no extension. Start with audio alone, then walk the GM through the optional setup for each source.

- [YouTube and YouTube Music in Chromium](../chromium-music/README.md) — install the extension and start the session. For a local game, grant access on the GM tab first. Open the extension **on the playing tab** and choose **Share audio**. Explain why opening it on the table can show **Share details** instead.
- [VLC on Linux](../linux-music/README.md) — route only VLC to **TTRPG Music Output**, select **TTRPG Music** in the game and check local monitoring. For track details, register the helper for the correct Chromium profile and extension ID. Open the extension **on the GM tab** and choose **Share details**.
- Show how to check what players hear and see after a track change. Cover missing titles, blocked artwork and how to keep sharing audio without metadata.

**Suggested shortcut.** Link directly to this guide from the GM’s music menu with “How do I share music?” so the steps are easy to find during setup.

### E08 · Help through a coding agent · Open

Explore a provider-independent API that a user can give their preferred coding agent. The agent should be able to explain an unfamiliar setting, help resolve a problem and send the project maintainer a report of what the user encountered, including any successful workaround.

**Proposed first test.** Ask two different agents why an OBS source has music but no voice. Can they use the same documentation and diagnostics to guide the user, then prepare a useful report with the app version, steps, expected result and actual result?

**Questions to resolve.** Which diagnostics can the user share? How should the agent show the report for approval and deliver it to the maintainer? Consider reusing **Report a problem** (U12). Keep invitations, private messages, game files and other players’ replicas out of diagnostics by default. See [storage and agent access](decentralization.md#storage-trust-and-agents). The API format and delivery channel are undecided.

### E09 · Public documentation for AI agents · Keep

Generate an index with links and short descriptions in `llms.txt`, the full public guide in `llms-full.txt`, and a `.md` version of every public page from the same sources as E07. Build from public content only. Exclude internal documents and private data. Check page coverage and links at build time.

### E10 · Documentation MCP server · Later

Offer agents from different providers read-only search and retrieval across the public E07 guide through MCP.

### E11 · Ask AI · Later

Let readers ask questions in natural language on the documentation site. Ground answers in the public guide and link to the relevant articles.
