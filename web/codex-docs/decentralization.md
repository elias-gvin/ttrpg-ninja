# A table that survives a GM disconnect

[Contents](README.md) · 19 December 2026 · [Decisions](decisions.md) and proposed behavior

**Target experience.** Alice and Bob can still talk, read their sheets, take notes, exchange messages and roll publicly while the GM reconnects. A blind roll waits for the GM. When the GM returns, the same evening continues.

Players can gather from an empty table without a GM. Only the GM starts an official session. Permanent seats can join using their invitations and the latest access rules available to the group.

## Who keeps what?

Ownership means who can authorize a change. Storage means who has a copy. Availability depends on which copies and peers are reachable.

| Resource | GM side | Player side | During GM absence |
| --- | --- | --- | --- |
| Game, invitations, moderation | Authoritative settings, admission and removals | Own invitation and relevant settings | Apply the newest known GM-issued membership rules. |
| Profile | Synchronized copy per game | Author name and avatar | Edit locally, synchronize later |
| Device preferences | Own browser only | Own browser only | Unchanged |
| Campaign preparation | Original notes, art, boards and secrets | Only intentionally published material | No new reveals |
| Character sheets and notes | Optional replica, no special reading rights | Local working files, revision and pending edits | Continue editing available files |
| Handouts | Send or receive a copy | Send or receive a copy | Already delivered material remains available under its retention policy |
| Voice and video | Own outgoing streams | Own outgoing streams | Surviving peers can communicate |
| Music and screen | Live source and controls | Local viewing and volume | Source stops when broadcaster disappears |
| Board | Editable original and published scene | Received scene and personal viewport | Read, pan and zoom the last published scene |
| Public chat and rolls | Participant and optional archivist | Send and receive directly | Continue among reachable admitted peers |
| Direct messages | Live display follows GM visibility policy | Live display for intended recipients, separate archive rules | Subject to agreed visibility and retention rules |
| Blind and GM secret rolls | Calculate and optionally reveal | Public placeholder and any later reveal | New blind requests wait or are disabled |
| Session history | Optional full local log | Permanent players may also keep the full log | Recover missing events from available copies where policy allows |

## Admission and updates

**Agreed.** Permanent participants exchange essential table state independently of optional file replication. This includes the roster, relevant game settings, public profiles and session status. The GM issues membership changes. Peers relay them. A newer profile or session update cannot grant access. Keep personal links, private configuration, other players’ credentials and local device preferences out of the shared state.

- **First visit.** Alice receives a GM-issued personal invitation while other players still have an older roster. Her invitation must provide enough evidence of the new seat for her to join without the GM. An older roster missing her seat is insufficient grounds to reject her.
- **Removal or replacement.** A disconnected group may accept Bob’s old invitation until it learns of the change. Once a peer receives the newer GM-issued rules, it applies them to existing and new connections, stops sharing with the revoked connection and passes the update on. Reconnecting with stale state must never undo a known revocation. A replacement link keeps the seat. A kick alone never revokes it.
- **Scope.** This does not open the idle table to guests, spectators or OBS. The choice of verification mechanism and handling of conflicting GM revisions after restoring a backup remain open.

## Send a copy

**Agreed.** Use a local outgoing queue for offline recipients. A queued file has not yet reached its recipient. The original sending device must reconnect while the recipient is present. Another device using the same seat does not automatically carry the queue. Chat has no equivalent offline outbox.

**Proposed delivery details.** At send time, capture the contents and intended seat IDs. A later edit to a handout could contain GM-only notes. Do not silently include those edits or add new seats to an earlier delivery. Check membership again before delivery, confirm each recipient separately and deduplicate retries. Let the sender cancel pending copies without affecting delivered files.

**Receiver’s answer (F19, built on 26 December 2026).** A sent file is an offer. The receiver’s page asks for no byte of it before **Accept**. **Reject** tells the sender, whose page drops the pending copy and says who rejected it.

## Optional file synchronization

> **Replaced on 26 December 2026.** Files are [backed up to the GM only](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm) (F17, built the same day), and the peer sync described here is removed. This section stays as the record of the earlier design.

**Agreed.** Each seat starts with local files. Sending a copy works independently. A recipient can edit or delete the delivered copy without affecting the original. No seats are required to provide storage. Guests, spectators and OBS outputs never host replicas.

The two choices are independent. Defaults apply per game and seat in this browser when there is no saved choice.

| Mode | Sync my files | Store replicas for others | Example |
| --- | --- | --- | --- |
| Off | No | No | Local files and explicit delivery only |
| My files only | Yes | No | Default for permanent players, including phones |
| Full | Yes | Yes | Desktop with storage to spare |
| Storage only | No | Yes | Default for the GM, keeping preparation local |

The GM may opt into syncing personal files too. Never replicate the entire workspace. Exclude game configuration, credentials, device settings, session logs, recovery snapshots and unrelated metadata. Keep live gameplay and profiles independent of file sync.

**No available host.** If nobody can hold another copy, preserve local work and report that no backup peer is available. Respect a GM who disabled storage. If a previously confirmed replica is offline, report the last confirmation and pending changes separately. Losing contact does not prove that the earlier copy disappeared.

### Phone controls

**Proposed interface for a permanent player.** Open a personal link and play without a folder or sync prompt. Use two controls on this device. Both choices survive rotation. A small screen alone says nothing about the network or remaining space.

| Control | Effect |
| --- | --- |
| Low bandwidth mode | Keep voices, text, dice and access to the board. Stop sending and requesting camera video. Offer screen sharing and music on demand. Pause automatic file sync while retaining the queue. |
| Sync my files | On initially. Only this seat’s documents participate. In Low bandwidth mode offer a one-minute sync. Otherwise transfer automatically when connected and space allows. |

Offer **Low bandwidth mode** before joining so the phone can skip the initial video streams. Turning it off leaves the local camera off until the player starts it and preserves the player's sync preference. Local edits, roster updates and session rules continue in both modes.

Show the local collection size separately from any estimate of available browser space. Keep copies sent explicitly through **Send a copy** independent of sync. In Low bandwidth mode show the size before receiving the bytes. A manual transfer never enables ongoing synchronization.

If space is insufficient, pause incoming transfers, identify the pending file and offer retry. Preserve local originals and unsent edits. Distinguish a failed local save from pending sync. If no eligible peer is reachable, show that the latest changes are local. Never claim a backup until a second device acknowledges the write. A phone does not volunteer storage through these two controls.

**Implementation boundary.** See [delivery notes](delivery.md) for the current phone controls, queued copies and per-seat replication. Verify savings with actual inbound and outbound traffic. Merely hiding a video tile leaves its stream running.

### Switching devices

- Alice’s phone syncs only her files. Bob’s desktop volunteers storage. Once Bob confirms a revision, Alice can recover it on a new laptop through Bob if reachable and authorized, even with the GM and phone offline.
- If Alice changed a note after the last confirmation, Bob cannot supply that edit. Show the latest available revision and its age. If no source is reachable, distinguish unavailable files from an empty collection.
- Before a takeover, try to finish pending transfers. Preserve unsent edits on the old device. If both devices edit independently, Codex proposes retaining both versions for manual resolution. Never infer deletion from a missing drive or denied permission.

### Storage, trust and agents

Target Linux, macOS, Windows, iOS and Android. Use an ordinary folder where supported or browser storage with export. External edits by the owner should be detected. Support local Markdown recovery independently of sync.

The group trusts its members. Keep other seats’ replicas out of the ordinary file browser, search, exports and LLM indexing. Prefer physically separate application storage. Give agents access only to the intended personal files. Mark internal directories clearly. A hidden directory or agent instructions alone cannot enforce access boundaries.

The earlier preference was encrypted replicas. The later trust discussion prioritized preventing accidental access and keeping setup simple. The specific protection mechanism remains open. Do not promise secrecy against someone holding the personal invitation.

### Proposed status wording

| State | Visible explanation |
| --- | --- |
| Sync off | Saved locally |
| No volunteers | No backup peers available · Saved on this device only |
| Changes pending | Saved locally · Waiting for a peer |
| Peer confirmed a copy | Show last confirmed revision and time in details |
| Transfer failed | Saved locally · Sync failed · Retry |
| Local save failed | Changes aren’t saved · Download a copy |
| Concurrent edits | Both versions kept · Review changes |

Keep routine success quiet. Make failures visible even with Files closed. A persistent local save, a confirmed replica and a recoverable historical backup are three distinct guarantees.

## Conversation, dice and history

**Public chat.** Each sender distributes a message to reachable authorized participants. Give each action a stable ID, sender sequence and time. A duplicate delivery produces one visible entry. Sender order matters. Simultaneous messages may temporarily appear in different orders. Use a consistent tie-break for the archive without claiming exact real-world ordering.

**Direct messages.** Bind the audience to the draft, including attachments. If the recipient leaves, pause sending. Show live GM visibility and later archival visibility separately. Reconciliation must never turn a DM into a public event. Recorder outputs stay distinct from spectators and should receive only the content their view calls for.

**If the trust rule changes.** The trusted-friends rule was [confirmed on 26 December 2026](decisions.md) for a small group, with the note that a larger audience needs a new look. Three shortcuts depend on it and are open to a member with a changed page. None is reachable from the normal interface, as far as the code was read.

| Shortcut | Where | What a stricter rule needs |
| --- | --- | --- |
| While the GM is away, a member’s page calculates its own roll and sends the result. With the GM at the table, the GM’s page rolls. | `sayAtTable` in [session.ts](../app/src/state/session.ts), [dice.ts](../app/src/state/dice.ts) | No rolls without the GM, or a result that the others can check, such as a commit-and-reveal exchange. |
| A player’s camera tile is matched by the stream name its connection claims. A changed page can send tracks under another player’s name and take that tile, or make the GM look away for a moment. The GM’s messages, screen and music are not affected: those are tied to checked connections. | The `track` and `peerInfo` handlers in [room.ts](../app/src/rtc/room.ts) | Tie each seat’s media to the connection that proved the seat, as [FeedGate](../app/src/rtc/feeds.ts) does for the GM’s screen and music. |
| Chat sent again as “history” skips the check that the author sent it. It can carry any text or roll result. The GM’s page logs and relays it. | `hearTableChat` in [session.ts](../app/src/state/session.ts), `peerUpdates` in [chatRouting.ts](../app/src/state/chatRouting.ts) | Accept history only for messages the GM’s page already holds, or signed by the author’s seat key. |

**Roll calculation (proposed).** The [two commands and their audiences](decisions.md) are settled. Under the trusted-friends assumption, the player calculates a public roll once and sends the result. A blind request goes to the GM for calculation so the requester cannot see the outcome. A secret GM roll originates there. A reveal references the original result. If confirmation is lost, show “Result unknown” and reconcile the same request before allowing a retry. A deliberate new roll gets a new identity.

**Reveal synchronization.** Identify each roll by session and roll ID. Send the latest authorized state of that roll on join, reconnect or live update. The GM’s Reveal carries the complete public result and its original reveal time, so it works even if the hidden entry arrives later or never arrives. Merge into one chat entry. Ignore duplicate reveals and never let an older hidden copy replace a revealed result. Keep the original roll time and reveal time distinct for replay. If an unrevealed result is lost, never roll again as a side effect of reconnecting.

The current implementation filters both history and live rolls through the same visibility rule. A late hidden copy cannot overwrite a reveal. The initial display shows 300 entries. Catch-up uses the entire available session even with logging off. [Chat receipts](archive/app-manual.md#chat-dice-and-the-log) let current pages retry missing batches while the same connection is admitted. They cover delivery to a page. Archive completeness still depends on what survived the interruption.

**Joining and reconnecting.** Apply the same history window to permanent players, guests and spectators. During play, deliver eligible messages, rolls, pictures and attachments from the current session’s Start. Exclude earlier sessions and pre-session conversation. Filter before sending, including attachment access. Preserve each message’s original audience. A returning participant catches up on missed items without duplicates. Outside play, a new arrival starts with an empty chat. OBS receives no chat.

**History.** Keep chat display separate from local archives. Only the GM and permanent players may keep a full log including DMs hidden from live chat. Never send guests or spectators extra archive data beyond their visible content. An archive must never be shown as unfiltered chat on reconnect. On return, reconcile missing public events by ID and mark unrecoverable gaps. Never assume every player can supply a complete transcript. An enabled log and a successful disk write are separate facts.

With logging off, the proposal keeps transient live history and avoids a persistent chat archive. Persistent player documents are independent of that setting. The exact lifetime of local recovery data needs a decision.

## Timing for external tools · proposed

Keep JSON Lines with a documented schema version. Give events stable session, event and actor IDs, time relative to session start, a wall-clock reference and an explicit audience. Link a reveal to the original roll. Preserve the original event time separately from the time a delayed event reached the archive. Flag uncertain timing and missing intervals.

By default, log each speaker’s activity boundaries independently of who occupies the large tile. If Alice starts talking while Bob is still speaking, keep both intervals open until each stops.

Identify each OBS source. A connection time does not establish when recording began. In a rehearsal, compare an observable cue or recorder timestamps with the event log after interruptions and near the end. Keep hidden results, direct messages and GM preparation out of public outputs. [Video editing stays external](decisions.md#recording-scope).

## Visuals and sound

- Keep private preparation entirely on the GM side. Publish a scene deliberately. A player can explore the published copy and return to Follow GM. When the source disappears, label the last received scene as stale. A live screen share cannot provide the same guarantee.
- Keep one active music source and individual listening levels. A routed device and browser tab are two ways to feed it. Optional MPRIS information should come from a player the GM has verified. Missing metadata should not prevent playback.
- Reacquire screen or tab capture with the GM’s participation when necessary. Show which sources stopped. A future delegated DJ is an idea, not a requirement.

## GM recovery on another computer

[Workspace access](decisions.md) establishes who can manage the game. The existing browser-local resume record does not travel with a copied folder. Whether an ongoing session can be recovered depends on the state still available. Handling two active GM computers, an outdated workspace and unrevealed rolls missing from the copy remains open.

## Session lifecycle

**Agreed.** The game holds campaign materials and seats. The table is the place to meet, including between games. A session is one evening of play. The table can be empty without losing its identity.

Show session status separately from GM presence. When idle, keep “Session not started” visible even after the GM joins. During an active session, show a disconnected GM as a connection issue. A joining client that has not established the session state yet should show “Checking session status…” until it knows.

**Access.** Only the GM and permanent players have access outside a session. Guests and spectators opening a link early see a waiting screen. OBS waits without receiving table media. At Start, admit eligible waiting clients without exposing pre-session conversation. At End, disconnect guests and spectators and return OBS to standby. A GM disconnect alone does not trigger End.

**Agreed controls.** Outside a session, keep chat and dice available. Music, showing the board and sharing a screen require an active session. A public roll can happen without the GM. Under the proposed blind-roll design, a GM must be connected to receive the result.

**Continuous chat.** Keep the scrollback already visible to each participant across Start and End. Add a timestamped divider for each transition. With logging enabled, apply the session’s audience and retention rules only to events within those boundaries. A divider never expands a message’s audience.

| Event | Proposed behavior |
| --- | --- |
| Players gather without the GM | Open the idle table with a visible status. No running session timer or session log. |
| GM joins an idle table | Keep the same call and idle status. Offer Start session to the GM. |
| GM selects Start session | Add “Session started” with the time. Start the timer, apply logging policy and enable the three sharing controls without requiring anyone to rejoin. |
| GM briefly unreachable | Show reconnecting status. Keep available interactions working. |
| GM still absent | Identify unavailable actions individually. Keep the table usable. |
| Same session resumes | Restore timer, current membership policy and published state. Reconcile eligible history and outstanding document changes. |
| GM reopens a closed tab | Codex suggests offering Resume or Start fresh. Committed behavior as of the [snapshot update](README.md) already supports automatic same-browser recovery. |
| GM explicitly ends | Add “Session ended” with the time. Stop the timer, session log, music, board presentation and screen sharing. Keep the GM and permanent players connected. Preserve unsynchronized personal work. |
| New session begins | Keep visible chat. Do not replay old actions or copy earlier messages into the new log. Keep campaign files and personal drafts scoped to their owners. |

**Empty table.** Only the GM and permanent players count. After the last one disconnects, allow two minutes for any of them to return. Guests, spectators and OBS cannot extend the window. At expiry apply the same End rules as an explicit close.

**Proposed GM timeout.** Track the GM’s absence separately. Warn remaining players before closing the session at 30 minutes. Only the GM’s return cancels this timeout.

**Implementation question.** A disconnected peer cannot infer that everyone else left. If all clients close, no active page remains to fire a timer. Recovery must account for elapsed time before resuming a session. The six-hour browser record alone cannot prove continued play.

Peers may miss a removal or End while disconnected. On reconnect, reconcile available membership updates before replaying history. A disconnected group cannot know about an unseen revocation. Rules for partitions, stale membership and new devices remain [open questions](decisions.md).

## Entry points and interruptions

Use direct links for seats, guests, spectators and OBS. Keep the base URL for the GM workspace. No game directory or invitation manager is required for players.

When an open page loses peers, keep edits safe locally and leave outgoing copies queued. Reopening the app may require network access. The ability to recover local data and the ability to launch without a network are separate concerns.

## Suggested order of work

1. Confirm reliable resume, explicit End and separation between sessions. Build on existing recovery work.
2. Protect local drafts, support independent file delivery, then evaluate optional peer replication.
3. Introduce direct chat and public rolls once delivery, privacy and membership rules are settled.
4. Recover allowed history and make archive gaps visible.

Each step should be useful on its own. Reconsider collaborative editing, replicated authority or a generic synchronization system only when a real play scenario requires them.
