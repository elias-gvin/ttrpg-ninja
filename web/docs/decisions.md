# Decisions and open questions

[Contents](README.md) · 21 December 2026

**Reading rule.** A past GM decision is a constraint to carry forward until the GM changes it. A design suggestion can be popular and still need a decision. A behavior observed in code tells us what happens today, not what the GM wants forever.

## Releases and support

20 December 2026 · The GM retired the separate `test` branch to simplify releases. [Cloudflare Pages](hosting.md) publishes `develop` to the test site and `main` to the stable site. A request to deploy from `develop` means a preview. Promote the tested revision to `main` only when the GM asks for a release.

21 December 2026 · Documentation edits were rebuilding the table. The GM chose [path filters and tagged releases](hosting.md#publishing-a-change) to skip unrelated work and keep production releases deliberate. A new stable version tag starts the checks that used to precede a manual push to `main`. Pages keeps the GitHub integration so GitHub Actions needs no Cloudflare token. Conventional Commits make the history easier to scan and support future changelog generation.

The GM chose the [MIT license](../../LICENSE) for TTRPG.Ninja. The [public documentation site and agent-assisted support](wishes.md#documentation-and-support) are separate backlog items. The support API still needs evaluation.

## Media and experiments

19 December 2026 · after [the seven tasks](delivery.md) · [GM feedback and reasons](feedback-2026-12-19.ru.md) · [New wish IDs](wishes.md#feedback-after-the-seven-tasks)

| GM choice | Scope and rationale |
| --- | --- |
| G17 · TTRPG.Ninja | The GM renamed the [repository](https://github.com/elias-gvin/ttrpg-ninja) for the web product. The original Pages setup used `main` for releases and `test` for previews. See [the updated branch policy](#releases-and-support). A custom domain remains optional. |
| M02 · D with C as default | The GM can choose which video to favor under limited upload, the call or OBS. By default reduce requested rates proportionally. Keep device limits effective. See the [examples and open choices](media.ru.md). |
| M05 · Optional SFU | The [first relay](relay.md) covers the GM camera. Keep normal P2P play independent of it. Meshcast is an acceptable first candidate given the GM’s trust in VDO.Ninja. Preserve a path to a home server or rented host. Avoid adding unrelated hosted dependencies. |
| G21 · Limited simultaneous board editing | Small player contributions are enough. Keep GM control over the scene. The [first implementation](round-two.md#experiment-boundaries) uses temporary marks with GM approval. |
| E06 · Independent feature flags | Gate SFU, collaborative board changes and other risky functionality. See [the deployment settings](technology.md#feature-flags) for availability versus consent and how to preserve working defaults. This is separate from the earlier plugin discussion. |

**Further GM requests.** Separate file exchange and storage settings from People, link there from Files, allow reports with screenshots and configurable destinations, offer tab music monitoring, simplify board open and save, and investigate differences between GM, player and recorder views starting with the grid. The [dated feedback](feedback-2026-12-19.ru.md) distinguishes each request from the proposed UI and tests.

**Implementation.** The GM approved the delivery order. See [the second round](round-two.md) for the controls, precedence and initial limits chosen during development. Real-device feedback and a provider rehearsal are still pending.

## Minimum for the GM’s games

**GM clarification.** The point of the table is to run and record a game without repeatedly switching tools or coordinating them by hand. Alongside the call, the minimum includes chat, dice, music, a way to show visual material and reliable video recording through OBS. The GM wants a board. Either a board or screen sharing can cover the minimum visual requirement. Whether screen sharing also earns a permanent place remains open.

The ability to watch a recording later is critical. Preserve separate OBS outputs and the machine-readable event log for use in external tools. Other wishes and earlier design choices do not all have to ship before the first useful game.

**Modularity.** The GM described modularity and extensibility as coding preferences. They do not by themselves require user-facing module switches or a plugin API. Codex recommends isolating features where independent testing or failure handling benefits the game.

## Browser access and optional desktop tools

**GM decision.** Other groups should be able to host and play with a browser alone. Every core function needs a usable path without installing a launcher, helper, driver or extension. Optional software is welcome when it makes the GM’s own setup easier. The choice of whether to reuse the Python launcher for any integration remains open.

The [optional Chromium extension](../chromium-music/README.md) reads Media Session metadata from the tab supplying the audio. The GM can hide the track text and artwork independently. This preserves the existing music stream and per-listener volume. Keep the normal tab picker and routed audio input available. For VLC, pair a separate local MPRIS reader with the dedicated PipeWire input. A system-wide “most recent player” could expose an unrelated track.

For recording, keep OBS support for the GM’s games. Whether every group needs a built-in way to record without OBS remains open.

**Recording reference.** The GM named VDO.Ninja as the main inspiration. Its [recording options](https://docs.vdo.ninja/guides/options-to-record-streams) include scene and individual source links for OBS as well as browser recording. The [existing recording pages](archive/app-manual.md#who-is-let-in) already implement the link workflow. See [recording scope](#recording-scope) for the first browser implementation.

### Music availability

**GM requirement, 20 December 2026.** A session must be able to play music even when the GM has never set up a metadata provider. Require at least one usable path per supported GM browser and OS, such as a browser tab with audio or a dedicated audio input. Players need no extra setup. An OS integration can improve the experience without becoming a condition for listening.

- Start audio as soon as the GM grants access to the selected source. Never wait for a title, an artwork download or a metadata connection.
- Treat track information as a separate subscription tied to that source. On provider loss, clear stale information for everyone. Keep the stream, recording, personal mute, volumes and sharing preferences intact. A missing cover alone only removes the image.
- A long song may produce no change events. Distinguish an idle subscription from a disconnected one. On recovery, use fresh data for the current source, subject to the GM’s sharing choices. Ignore late replies from previous sources.
- Keep capture lifetime independent of metadata health. Stop on an explicit stop, an ended source, a lost capture grant or a change of the shared document. Never pick up the system mix, microphone or another active player without a new choice.

**Implementation on the experiment branch, 21 December 2026.** The original Chromium prototype coupled source validation to metadata polling. A thrown metadata read could disconnect a healthy tab. The capture guard now verifies document identity separately. The optional [Linux host](../linux-music/README.md) owns only metadata. The earlier [PipeWire experiment](../app/test/linux-music/README.md) found that VLC recreated playback nodes. A dedicated loopback avoids racing numeric port reuse or mutating an existing desktop graph. Users who already play music select the dedicated output themselves. Automatic mirroring remains experimental.

Keep browser and OS behavior outside the table protocol. A source supplies a standard audio stream plus optional, bounded track fields. [MusicTracks](../app/src/state/musicTracks.ts) handles updates and removal through an independent data message. The regular roster carries a source identifier and revision. A late or out-of-date admitted listener can request a fresh snapshot without sending covers on every roster or rebroadcasting room state for each song. Reject updates from the previous source. The GM's storage and game log never need the media URI. Future Firefox or macOS integration should only adapt the capture source or metadata observer. See the [music checks](playtest.ru.md#музыка-без-метаданных).

## Mobile player view

**GM request.** Provide a simplified player view on phones, including straightforward synchronization choices that account for bandwidth, screen space and available storage. The GM keeps the desktop workflow. The existing personal link, seat, permissions and session rules carry over. Sync starts off. A phone opting in syncs its own seat’s files by default.

**GM preference.** Prioritize the table, chat and audio. There is no need to display everyone all the time. Playing without participant video should be a useful option. A permanent ban on video has not been decided.

**GM clarification, 25 December 2026.** Offer **Low bandwidth mode** on every player device at entry and in settings. Use a standard checkbox with a hover hint. The top bar shows it while active and always on compact touch screens. It pauses automatic file transfers while keeping the personal sync preference intact.

**Codex proposal for playtesting.** Give the shared board or screen the main area. Show who is speaking and a participant count. A tap reveals who is present, including spectators, so a player can check the audience without keeping a grid open. External OBS links stay outside the count. Without a visual, show the current conversation and rolls. Start in voice mode without requesting a camera. Show the difference between receiving other cameras and publishing your own.

Keep mute within reach while switching between the table, chat with dice and personal files. Keep the message draft and recipient, open note and board position when switching. Hide device selectors behind a secondary action on the join screen. Keep the session state and any failed save visible.

The layout follows available space. Rotating a phone or resizing a desktop window must never change download permissions or turn on sync. Treat bandwidth and storage as separate constraints. See [the proposed controls](decentralization.md#phone-controls) and [checks on physical phones](playtest.ru.md#телефон-игрока).

## Recording scope

**GM decision after testing.** Keep browser recording behind `browserRecording`, off by default pending a full rehearsal. The name describes where capture runs, including when a participant saves clips locally. OBS links and game logging stay available independently.

**GM clarification.** Automatic video editing is outside the project, including long-term plans. Reconsider only on an explicit change of direction. The table supplies recordable sources and useful timestamps. External software handles any cutting, mixing for publication or assembly of a finished video.

**GM interest.** Keep OBS as the first recording priority. Explore a browser-only workflow inspired by VDO.Ninja’s remote recording. Capturing each person at the source can preserve footage lost in transit and spread the recording workload across devices.

1. The GM requests recording. Participating browsers record their own camera and microphone locally. Consider saving short, independently playable segments to limit losses after a crash.
2. Collect the original tracks on the editor’s machine through an optional direct peer transfer. Reuse file transfer where practical. Keep large recordings out of general campaign replication.
3. Keep timestamps and source IDs with the tracks. Preserve the board or shared screen and music as separate sources where requested.

**First implementation to playtest.** The player can decline, record locally or record and send. Low bandwidth mode disables uploads. The GM can finish capture and allow time for delivery before ending the request. The browser keeps independent clips and exports a manifest with approximate offsets and gaps. See the [limits and test results](delivery.md#7-distributed-recording). The existing decision about OBS indicators covers external recording only.

## Prior GM decisions carried into this discussion

| Choice | Reason and consequence |
| --- | --- |
| Keep games, personal invitation links and a versioned GM folder. | Different groups have different people and materials. A folder can move between machines. Changing a link should not require recreating the person. |
| A session has no separate settings or materials. | Avoid managing copies of campaign files. A technical session identifier can still distinguish two evenings. |
| Device, person in this game, game and workspace are separate scopes. | Microphone, theme preference and layout follow the device. Character identity follows the game. The GM workspace spans games. |
| The GM can enforce a game theme. | Atmosphere matters. Codex would preserve personal contrast and text size. This proposed exception needs discussion. |
| One central visual source, board or screen. | The GM already puts illustrations on a board. Sending a chat handout serves a separate purpose. |
| Prefer a routed music input with optional MPRIS metadata and a browser tab fallback. | Keep the external player the GM knows. Avoid building a full music player. Metadata and audio must refer to the same source. |
| In the app, people edit their own files. The earlier plan allowed GM inspection. | Superseded below. Give the GM a copy explicitly. |
| Public and blind rolls have explicit audiences independent of the chat recipient. | A roll should have predictable visibility. The location where it is calculated is a separate choice. |
| Defer community plugins. Earlier notes favored game-level switches. | Avoid installation, distribution and compatibility work until concrete use cases justify it. See the scope clarification above. |

Sources include [v1 choices](archive/original/V1-SCOPE.md), [settings and themes](archive/original/OPEN-QUESTIONS.md#L110), [visuals, music, sessions, files and modules](archive/original/OPEN-QUESTIONS.md#L160) and [later file rules](archive/original/DEV-PLAN.md#L832). These choices were recorded at different times. Their implementation status varies.

## What prompted this discussion

The GM saw a message that the call continued after the GM left, but the useful actions had stopped working. The GM suggested keeping player files exclusively local and having everyone write a log. The goal was to remove dependence on a single machine. See [the original question](archive/original/DEV-PLAN.md#L1218).

## Decisions from the follow-up discussion · 19 December 2026

These describe desired behavior. Implementation and verification are separate.

### Seats and access

- A seat belongs to one game. The GM creates it and the player manages their name, avatar and files. Characters need no separate entity. No global account, password or device enrollment.
- A personal link grants access to the seat, including recovery of available GM backups. Anyone holding it, potentially including the GM, can act as that player. The group accepts this tradeoff for easy device switching.
- One active participant per seat. Offer explicit takeover on a second connection and preserve unsent local work. Defer companion devices, multiple windows and guest promotion.
- Kick disconnects immediately. The person may immediately rejoin. Remove player retires the seat and invitation, preserving available metadata and legitimately held materials for recovery. It grants no new access to personal files. Replace link preserves the seat. Reset all links preserves the game and seats.

### Files

Follow the [five rules for file ownership and recovery](principles.md#file-ownership-and-recovery). A local save, a confirmed GM backup and a delivered copy are separate outcomes. Show the backup choice before storing the first file. Respect an earlier opt-out, including across upgrades. Players can ask for existing backups without enabling uploads.

A seat switch transfers the active connection. The sending browser keeps pending deliveries. Players restore missing files separately and choose explicitly between conflicting versions. GMs move the entire campaign folder to preserve its contents. Transferring only `game.json` is an advanced option for access and settings.

- Everyone browses only their own collection in the app. Game settings may show administrative information. The GM has no special file browser. Owners may edit externally. Editing another person’s backup directly in the folder is unsupported.
- Any permanent seat can send independent copies to one or more other seats, including the GM, with backup off. The recipient manages their own copy. Shared, centrally updated materials are deferred.
- Ask about storage on first opening Files, never as a condition of joining. Recommend an ordinary folder where supported and offer browser storage and export. The player can change the location later.
- When changing an open location, show the source and destination and offer **Copy files and switch** or **Use destination as it is**. Highlight copying into an empty location, especially when leaving browser storage. Both choices preserve the originals. The two locations then evolve independently.
- The GM changes the whole workspace after leaving the table. Copy `table.json`, `games/` and `removed/` including private invitations and logs. Leave unrelated items at the workspace root alone. Players change only their dedicated seat folder, including note history and deleted files. Device preferences and pending deliveries remain in the browser.
- Copy only into an empty workspace or empty seat subfolder to avoid merging different campaigns or overwriting newer edits. Keep the previous location active until copying succeeds. A failed transfer can leave a partial destination. Report it and keep the originals intact.
- Use limited local Markdown recovery snapshots. Leave Git entirely to the user. Snapshot frequency, retention, conflict UI and deleted-file recovery details remain open.
- **2026-12-20.** When [peer synchronization](decentralization.md#optional-file-synchronization) is available, the GM starts with storage for others enabled and permanent players start with personal sync enabled. This replaces the earlier default of both switches off. Respect each saved choice. A confirmed transfer is still required before reporting a copy exists.
- **2026-12-26.** Peer synchronization is switched off for now ([F13](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm)). The GM could not predict what it does with deleted, edited or refused files. Each person’s files exist only in the folder or browser they chose, and the app says so. Send a copy stays. The 2026-12-20 defaults no longer describe the plan.
- **2026-12-26, later the same day.** Full decentralization of files is given up as inconsistent: the GM is already the central point for admission, the roster, the board and the logs. Files will be [backed up to the GM](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm) and only to the GM (F17). Copies are ordinary files in the GM’s folder, without encryption, on trust. The GM sees who backs up and how much space it takes, and the app offers no way to open or edit the copies. A deleted file stays at the GM for 30 days. On a conflict the person decides, with an option to take the latest version. The GM can set the storage allowance per seat, which defaults to 100 MB. Backups share the fixed 500-file cap with personal files. Notes, pictures and PDFs have one 10 MB limit across player storage, sent copies and backups. The GM can still keep larger local PDFs, boards and music. A file someone sends waits for the receiver to accept or reject it (F19). Automatic two-way sync between a player’s devices is parked (F18). A cloud drive as storage (F15) and export from browser storage (F16) stay as wishes. Calls and play without the GM remain decentralized.
- **2026-12-26, built.** Backup to the GM (F17) replaces peer sync, whose code is removed. The flag is `backup`, on. Export of all files (F16) and Accept or Reject for a sent file (F19) are built with it. Cloud backup (F15) and two-way sync (F18) are parked by the GM.
- **2026-12-26, backup and old links.** The backup goes only to a GM page that proved it holds the game’s key ([item 9](open-decisions.md#9-backup-on-a-link-that-cannot-check-the-gm)). A personal link from before the GM check backs nothing up and asks for a new link. Copies of other people’s files that peer sync left in browsers are deleted one release after the backup is published, so nobody loses their only spare copy ([item 8](open-decisions.md#8-old-copies-of-other-peoples-files-in-players-browsers)).
- **2026-12-26, flags.** The upload budget of `adaptiveBitrate` is a choice for each device. It starts at **No limit**. Before, every device got 5 Mbps without being asked, which cut a GM’s screen share on a good line. The flag stays on with `musicExtension`, `boardAnnotations` and `liveStreamReconfiguration`. None of the last three has a ticked box in the [playtest list](playtest.ru.md).
- **2026-12-26, trust.** Identity is checked, behaviour is trusted ([item 1](open-decisions.md#1-seats-are-checked-the-gm-was-not)). A link can leak, so every page proves whose place it takes: a seat, or the GM’s. What a member does in their own place is not policed. Cheating that needs a changed page or hand-made messages is accepted while the group of friends is small. Anything possible from the normal interface, or by accident, is a bug and must be fixed. **If the group grows beyond trusted friends, this rule has to be reviewed first.** Two known things then become real problems: while the GM is away a member’s page calculates its own rolls, and a member’s page can send chat “history”, a roll result included, under another name, which the GM’s page logs and relays. The places to change are named in [decentralization](decentralization.md#storage-trust-and-agents).

### Live chat and queued copies · agreed

- Chat, including attachments, is for people currently at the table. Do not queue messages addressed to absent people. Recovering eligible current-session history on join or reconnect remains independent of this rule.
- Send a copy can target offline permanent seats, including the GM. Keep pending deliveries on the sending device across sessions. Deliver automatically when that device and the recipient are online together. This works with file replication disabled.

### Dice commands · agreed

Keep two commands for now. Everyone in the chat sees that a roll occurred, including when the GM rolls secretly. With `/r`, everyone sees the result. With `/br`, only the GM sees the result until the GM chooses to reveal it. Neither command follows the chat recipient. Revisit fully silent rolls only if play shows a need for them.

**Blind roll logs · Option B.** The GM delegated this choice to Codex. Before Reveal, only the GM holds the result, including in the log. Everyone else gets the same filtered roll they see in chat. After Reveal, the original entry shows the result to current and later participants. This reuses the live audience rule for history and keeps unrevealed results out of player logs. The archive preserves when the reveal happened for editing.

### Audiences and history

- Player DMs are visible to the GM by default, configurable per game. Show the audience in the composer and history. Distinguish live visibility from [archive access](#session-archive). Avoid a lock or wording promising exclusive access when other people can read the message in their logs.
- Spectators may enter a name or appear with a generated label. Everyone can inspect the spectator list. Spectators receive public gameplay, including chat, attachments and rolls.
- Spectators write in regular chat to spectators or spectators plus GM. The GM can address spectators. Ordinary players cannot target them explicitly.
- Logging is configurable. Codex proposed gameplay and GM-visible DMs on, spectator conversations off. Exact switches and defaults remain open. Explain any retention that gives the GM access to spectator commentary.
- No OBS or recording indicator. Recorder outputs stay out of spectator counts. The GM handles communication about recording independently.

### Table and session · Model B

The GM chose a persistent table with temporary play sessions. Players can meet on their own before play, stay after End and return between games even after everyone has left. They should be able to talk and prepare without waiting for the GM. Joining as GM gives limited controls until the GM explicitly starts play.

Show everyone a persistent “Session not started” indicator whenever the table is idle, including when the GM is present. Starting begins the timer and applies session logging policy. Ending returns to the idle table. A connection loss alone never ends a session.

**Access between sessions.** Only the GM and permanent players can join or remain at the idle table. Guest, spectator and OBS links grant access only during an active session. This lets regulars talk before and after play without an audience.

**Outside a session.** Dice remain available. Music, the shared board and screen sharing require an active session. The same rules apply before Start and after End. Actions that require a connected GM still depend on GM presence.

**Chat · Model B.** Keep visible messages and rolls in place. Insert a timestamped divider at Start and End. With logging enabled, only eligible events during the session enter its log. This preserves the conversation without committing to permanent cross-session history.

**Late arrivals · Model B.** During play, everyone joining the chat receives history from the current Start, filtered by role and message audience. This includes guests and spectators and works with persistent logging off. Outside a session, new arrivals see messages from joining onward.

### Ending a session

**Agreed.** Explicit End takes effect immediately. Otherwise, end the session after two continuous minutes with no GM or permanent player connected. Guests, spectators and OBS outputs neither keep it alive nor reset the timer. A returning GM or permanent player cancels the empty-table countdown. The grace period lets the group recover from a brief collective outage.

**Working proposal.** When permanent players remain, warn them and end play after 30 minutes without the GM. A player returning alone would cancel only the empty-table countdown. The first implementation warns at 25 minutes. Codex chose five minutes of notice and an eight-second witness check on stale GM recovery. Both remain subject to playtesting. Network splits can produce different local observations.

**2026-12-26, after the whole-project review.** Two changes to the timing above, both from bugs:

- **A quiet GM page is still the GM's page.** Before, six seconds without a word from the GM's page counted as "the GM left": every player lost the GM's screen and music, and chat switched to the mode without the GM. One stall on the GM's machine did that. Now "reconnecting" is a badge on the GM's tile, and the screen, the music and the roster stay. Chat and dice go through the GM's page, so they wait while it is quiet: the chat box says "The GM is reconnecting…" and keeps the text, because a message sent into the silence would be lost if the page never came back. The GM counts as gone when the connection is gone: at once when the page closes or reloads, after the network library gives up on a dead connection (about half a minute), or after 45 seconds of silence that it never reported. The cost: when the GM's network really dies, players wait that long before chat goes on without the GM. Before, it was six seconds. A link copied before invitations carried the GM's key cannot tell a silent GM page from a stale entry, so such a page can show "Checking session…" for up to 45 seconds where it was six.
- **The witness check waits for a seat that is at the table.** The check stays eight seconds for an empty table. While a permanent seat is in the room and has not answered yet, the GM's page waits up to 30 seconds, because ending here ends the session for everyone. A seat that answered and was not in that session is not waited for.

**Not fixed, on purpose.** A guest or spectator who duplicates the tab gets a second page with the same stream ID. That page is not published and waits for ever, with no message. Telling it "this link is open in another tab" was tried and taken out again: the retry path would have sent a waiting guest's camera and microphone before the GM admits them, and the same server message may also come after an ordinary reconnect, which would freeze an OBS page. It needs a test against real signalling first.

### Joining without the GM · agreed

- The GM controls membership. Permanent seats exchange the latest known GM-issued access rules even with file sync off. The group accepts delayed revocation to avoid requiring an always-online authority.
- A personal invitation must let a new player join for the first time without the GM, even if other peers have an older roster. A known later removal or link replacement overrides the old invitation.
- Share only the state needed to run the table. Keep other seats’ links, GM secrets and device settings out of it. See [admission and updates](decentralization.md#admission-and-updates).

### Session archive

**GM decision · Option A.** Keep a machine-readable event log for external analysis, replay of events and editing a recording from separate streams. Markdown generation belongs in external tools. Board snapshots and a built-in replay player are outside this scope. For editing, the log supplies timing and context. The recordings supply the actual pictures and sound.

**Archive access.** When logging is enabled, only the GM and permanent players may keep the full local event log. This can include direct messages hidden from their live chat. Guests and spectators are limited to what their own interface shows. OBS outputs receive no archive. Explain the distinction before a message is sent. Archive access does not imply permission to publish.

**Visual and music events.** Log board open, close and scene loads, screen share start and stop, music start and stop, and track changes when metadata is available. Include participant changes. Leave individual drawing strokes, cursor movement and viewport changes out. Use separate recordings for the actual visuals.

**Speech activity.** Include speech start and stop events by default when logging is enabled. Keep independent intervals for each speaker so external editing tools can locate turns and overlapping speech. These events contain timing and speaker identity. Audio stays in the recordings.

### GM access on another computer · Option A

The GM opens a workspace containing the game’s GM configuration. To switch computers, the GM transfers or synchronizes that workspace independently of the app. This keeps the current access model and avoids introducing another privileged invitation. Optional seat file replication excludes GM credentials.

**Deferred · Option B.** Revisit a personal GM link if managing a table without the workspace becomes useful. A link alone would not bring over preparation files.

**Recovery.** Defer rebuilding the GM workspace from other participants’ replicas. The GM manages workspace backups independently. Routine session reconnection and player file synchronization remain separate.

**Cross-device GM takeover · 26 December 2026.** [G27](wishes.md) supersedes the earlier proposal to defer live handover. The destination must already have the game’s key. When the current host confirms the switch, a running session continues and an idle table stays idle. The campaign folder stays on its original device. The GM must transfer it separately. The same-browser tab guard still applies.

### Version compatibility · agreed

- **Preserve saved user data across versions.** Read or migrate existing data. If a format is too new to write safely, leave it untouched.
- **Preserve existing invitation links where possible.** An app update alone should never require a new invitation. Revoked access or a changed game key can still require a replacement.
- **Do not guarantee interoperability between different running app versions.** Ask users to save drafts and refresh outdated tabs when necessary. Never force a reload during play.

Track the app release, live protocol and storage format independently. Bump the protocol when a change makes live messages incompatible. Explain the mismatch before admission or a device switch. Keep the existing seat until the incoming device confirms the handover.

### Link-only entry · revised scope

Players, guests and spectators enter through their invitation links. OBS uses its output link. Keep the existing GM entry at the base URL with a workspace. Drop the combined My games home page, saved invitation list and alternate join flows.

This supersedes the earlier offline-first and PWA plan. Neither offline launch nor installation is a milestone. Consider offline techniques only where they simplify an agreed feature and fit the design. Keep local saves, queued copies and optional peer sync independent of any installation or launch guarantees.

### Revisit later

The GM flagged offline-first design, offline launch and PWA support as worth revisiting. No implementation or timeline is planned. When the discussion resumes, distinguish techniques that simplify existing features from new behavior that people would actually use. See the [scope principle](principles.md#when-a-possibility-becomes-a-requirement).

## Remaining questions

1. **Admission mechanics.** How should clients verify GM-issued invitations and revisions, including after a GM backup restore?
2. **Recovery.** How should an existing device handle a new invitation, two independently edited copies, or a stale replica after removal? How long may a disconnected peer retain replicas?
3. **Communication.** Which actions continue without the GM? Direct delivery and locally calculated public rolls remain proposals. What if the GM is a required recipient?
4. **Storage.** Choose quotas, retention, eligible GM files, replica protection and the precise acknowledgement needed to claim synchronization. Decide whether mobile users can explicitly volunteer storage.
5. **Architecture.** Evaluate existing replication tools against ordinary files, external edits, browser support and optional participation before selecting an engine.
