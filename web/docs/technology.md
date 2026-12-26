# Technical decisions and frameworks

[Guide](README.md) · [Product terms](glossary.md) · [Review evidence](review-0aabb43.md)

See the [stabilization notes](stabilization.ru.md) for changes since the [review of 25f4201](review-25f4201.ru.md) and the [first delivery](delivery.md) for the earlier design. See the [manifest](../app/package.json) for declared ranges and [lockfile](../app/package-lock.json) for resolved versions. The [VDO.Ninja comparison](media.ru.md) covers the current media paths and proposed changes.

## What runs today

| Layer | Choice and where to look | Reason and limitation |
| --- | --- | --- |
| Delivery | [Vite 7 and React plugin](../app/vite.config.ts), static build, npm | One build for the GM, players and output pages. Serve over HTTPS or local development origin. No group-operated backend. Hosting and signalling are still dependencies. |
| Browser UI | React 19, TypeScript 5.9, [CSS](../app/src/styles.css), [entry](../app/src/main.tsx) | Reuse components including the board editor. Device and responsive behavior need browser checks. |
| Peer communication | [VDO.Ninja SDK 1.6.2](../app/src/rtc/room.ts), WebRTC streams and data channels | Custom table UI, external signalling and possible relays. Additional viewers cost upload. P2P media alone does not provide independent admission. |
| Links and messages | [URL fragment and stream selection](../app/src/protocol/link.ts), [live protocol](../app/src/protocol/messages.ts) | Invitation links carry access. Distinguish the credential, role and requested media. See the [compatibility policy](decisions.md#version-compatibility--agreed). |
| Game and participation | [Game](../app/src/state/game.ts), [Session](../app/src/state/session.ts), [Membership](../app/src/state/membership.ts), [GM tab guard](../app/src/ui/gmLive.ts) | Session holds the room across play periods. [TableClock](../app/src/state/tableClock.ts) tracks Start, End, last GM contact and empty-table time. A browser heartbeat alone cannot prove continuity across devices. |
| Independent admission | [Web Crypto keys and public seat rules](../app/src/state/access.ts), [peer verification](../app/src/state/seatPeers.ts), [GM verification](../app/src/state/gmCheck.ts) | The GM signs per-seat revisions using ECDSA P-256. A fresh challenge binds the seat to the exchange. Every invitation carries the GM’s public key. A page greets the GM only after the GM’s page signed that page’s fresh nonce with the matching key. A shared link copied before the key was added has none and trusts the stream ID. A second page takes over a seat, or the GM’s place, only after it [signed the first page’s challenge](../app/src/rtc/seatSwitch.ts) with that place’s key. The GM signs the session state and waits for the receiving device to confirm it before leaving. A stream name proves nothing, so the GM’s screen share and music are believed only from the connection the GM’s page [vouched for](../app/src/rtc/feeds.ts): each viewer gets a token of its own on the stream’s connection and again on the checked GM connection. Only verified public rules are cached. Offline revocation takes effect on receipt. |
| Storage | [File System Access](../app/src/state/store.ts), [preferences](../app/src/state/prefs.ts), [disk layout](../app/README.md#storage) | Plain JSON, Markdown, Excalidraw and JSON Lines logs. Folder access currently constrains GM browser support. Players choose [a dedicated folder or OPFS](../app/src/state/personalFiles.ts). [Pending copies and receipts](../app/src/state/copyQueue.ts) use IndexedDB. |
| Notes | [File operations](../app/src/state/files.ts), [unsaved drafts](../app/src/state/unsaved.ts), [Markdown](../app/src/ui/markdown.ts), [undo](../app/src/state/history.ts) | Portable notes with a bounded editor history. Undo covers an open editor. [Local snapshots](../app/src/state/noteVersions.ts) survive reload. |
| Chat and dice | [Audience projection](../app/src/state/chat.ts), [routing](../app/src/state/chatRouting.ts), [dice-roller 5.5](../app/src/state/dice.ts) | Reuse established notation. The GM normally routes chat. Regulars exchange messages and locally rolled public dice during an outage. A session ID scopes replay. Display starts at 300 items. |
| Visuals | [Excalidraw 0.18](../app/src/ui/Board.tsx), [draft recovery](../app/src/state/boardSaves.ts), [scene transport](../app/src/state/board.ts), [layout](../app/src/ui/layout.ts) | Existing pan, zoom, drawing and undo avoid maintaining an editor. Earlier alternatives and reasons are in [PRD §7.3](archive/original/PRD.md#L508). |
| Audio | [Capture](../app/src/rtc/media.ts), [music](../app/src/rtc/music.ts), [voice detection](../app/src/rtc/voices.ts) | Separate mic, music and display sources. Tab capture depends on browser support and permission. Optional routed input supports existing players. |
| Output | [Recorder](../app/src/ui/Recorder.tsx), OBS Browser Source | All, faces, screen including board, person, sound or music. Check actual audio routing before mixing. Current recording quality policy applies to all links in a game. |
| Quality and testing | [Quality logic](../app/src/rtc/quality.ts), Vitest 3, Puppeteer Core 26 and Chromium | Unit tests isolate behavior. Browser scripts exercise pages. [Test instructions](../app/README.md#checks) and [manual playback](playtest.ru.md) cover different evidence. |

## Earlier implementation plan

These questions reflect the earlier design discussion. [Delivery notes](delivery.md), [follow-up tasks](round-two.md) and the [playtest](feedback-2026-12-20.ru.md) record later outcomes.

| Area | Agreed outcome | Engineering choice still open |
| --- | --- | --- |
| Lifecycle | Separate presence, admission, Start and End. Respect the two-minute grace period. | How peers reconcile partitions, elapsed time when all pages closed and conflicting GM state after restore. |
| Access | GM-issued rules survive absence. Accept first-time invitations and respect known replacements. | Recovery after restoring an older workspace and second-device takeover protocol. |
| Files | Local by default, ordinary folder or browser storage, transferable copies, a [backup to the GM](../app/src/state/backup.ts) as ordinary files in the game folder. | External edit races, receipt durability across device changes, retention and conflict handling. |
| History | Reconcile eligible events with the archive off. [Chat delivery](../app/src/state/chatDelivery.ts) uses receipts during play. Idle chat has no retries. Permanent seats can export [local archives](../app/src/state/archive.ts). | Cross-device ordering and recovery when the last transient copy disappears. |
| Phone participation | [Player layout](../app/src/ui/Table.tsx) and [stage](../app/src/ui/layout.ts) respond to the viewport. Keep [transfer settings](decentralization.md#phone-controls) independent of rotation. | Test real touch input, video subscriptions, received bytes, low space and interrupted transfers on iOS and Android. |
| Recording | OBS links, event timestamps and optional [local MediaRecorder capture](../app/src/state/capture.ts) with direct collection. [Automatic editing is out of scope](decisions.md#recording-scope). | Long sessions, quality per link, clock drift and transfer on slow networks. |
| Compatibility | Version app, wire protocol and storage independently. Guard newer formats and explain incompatible peers. | Check upgrades, existing invitations and warnings for incompatible tabs. |
| Media | GM chooses call versus OBS priority with proportional reduction by default. Keep P2P as the default transport. | Per-link options, bandwidth estimation, metrics and safe live transitions. See [media analysis](media.ru.md). |
| Board | Correct the missing player grid and allow limited collaborative edits as an experiment. | Synchronize grid state even without element changes. Define author permissions, scene changes and reconnect behavior for annotations. |

## Feature flags

**GM request E06.** Gate SFU, limited board editing and other risky functionality separately. Availability now comes from [public/config.js](../app/public/config.js) at page load. See [current controls and limits](round-two.md) and [configuring the optional SFU](relay.md).

The checked-in configuration enables backup to the GM, the optional Chromium music integration, board annotations, adaptive bitrate and live stream reconfiguration. Browser recording and SFU remain off. The table below describes the fallback when a flag is missing.

| Deployment flag | Fallback | Risk and boundary when disabled |
| --- | --- | --- |
| `sfu` | Off | External media routing, privacy and server dependency. No SFU client, discovery or publication. Direct WebRTC and its normal connectivity services remain available. |
| `boardAnnotations` | Off | Concurrent writes and accidental damage to a scene. Keep GM editing, ordinary viewing and grid synchronization independent. |
| `backup` | On | [Backup to the GM](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm) (F17). With the flag off, no backup is taken or offered, and the app says that files are not backed up anywhere. Local files, Export all files and Send a copy remain. A backup already in a GM’s folder stays there as ordinary files. |
| `removeOldCopies` | Off | When on, each page deletes at start what the former peer sync left in that browser: copies of other people’s files and the choices that went with them. It cannot be undone. Turn it on one release after the backup is published ([item 8](open-decisions.md#8-old-copies-of-other-peoples-files-in-players-browsers)). A person’s own files are untouched. |
| `musicExtension` | Off | A song or cover can reveal spoilers. Disabling the flag removes the GM extension input and hides incoming metadata. The existing music menu still works. See the [extension guide](../chromium-music/README.md). |
| `browserRecording` | Off | No recording controls, local capture or clip transfers. Re-enable on the same origin to access existing clips. OBS and game logs remain independent. |
| `adaptiveBitrate` | Off for the new allocator | A new bandwidth policy can starve speech or oscillate. The shared budget backs off only when most outgoing connections are strained, so one slow viewer does not reduce video for the rest. Preserve the existing profiles, Auto, browser adaptation and Low bandwidth mode. With the flag on, the budget is still a choice for each device: **Maximum upload speed** starts at **No limit**, and without a number the browser adapts each connection as before. |
| `liveStreamReconfiguration` | Off for new live controls | Changing a running source can interrupt recording. Keep new per-connection changes separate from editing a future URL. The game default still updates links that follow it. |

**Deployment policy.** Keep configuration free of secrets. Reload between games, after saving and exporting work. A missing setting uses the default above. The former `distributedRecording` key is ignored. [Browser recording](decisions.md#recording-scope) requires explicit deployment opt-in.

1. **Availability** controls entry points, loading, background work and protocol handlers. Hide unavailable controls, avoid starting workers, timers, storage writes and network requests for that feature, and load optional code on demand where practical.
2. **Policy and consent** still apply when available. The GM may allow annotations or select a route. Each participant retains their local limits, replica choices and recording consent. A URL parameter or a peer message cannot enable a disabled feature or grant privileges.
3. **Mixed versions and rollback** need explicit checks. Exercise both flag states, one peer without support, reconnect and re-enable with existing data. Verify graceful fallback and no unexpected traffic. For active writers, define a safe finish or recovery path before supporting runtime changes. Disabling a flag must never delete files or recordings.
4. **Retirement** follows evidence of stability. Remove obsolete rollout flags and keep meaningful user choices. Avoid a toggle for every routine change or a general plugin system.

## Desktop history

The GM retired the standalone launcher on 20 December to focus on browser play. The [archived specification](archive/launcher/PRD.md) preserves the Linux automation goals. The earlier implementation used Python 3.11+, setuptools, TOML and Nix with no Python runtime dependencies. Keep private presets outside tracked examples.

## Alternatives and engineering preferences

- **Keep optional.** The [Linux helper](../linux-music/README.md) observes VLC on a dedicated PipeWire route and supplies optional MPRIS track details. Player controls remain deferred. EasyEffects could provide voice effects. The earlier proposal considered the Python launcher for this integration. None may become a prerequisite for the browser experience.
- **Defer.** Bun is a GM question about dependencies, not an approved migration. Review the dependency tree, lockfile changes and install scripts before changing tooling. The app already uses TypeScript. Community plugins, PWA, bundled Git, a shared editor and an LLM stack are outside this implementation.
- **Codex recommendation.** Keep Room as the transport boundary. Gradually separate table membership, session transitions, personal storage and delivery from Session. Reuse audience filtering for catch-up and live traffic. Test each extracted behavior against the same cases before replacing its old path.
- **Compatibility caution.** Code still uses “player” for both guests and permanent participants in some places. Check the guest marker and recorder flag before granting storage, voting on timeouts or sending history. See [admission](../app/src/state/game.ts#L204).

## Verification workflow

From web/app run `npm test` and `npm run build` with dependencies installed. Select relevant [browser checks](../app/README.md#checks) against a disposable game. Record commit, environment, exact actions, resulting data and what remains untested. A successful build establishes neither real media quality nor saved OBS audio. Never use real invitation links or private presets in test fixtures.
