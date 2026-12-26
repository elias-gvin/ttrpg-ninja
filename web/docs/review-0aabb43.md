# Second review of the web table

[Contents](README.md) · 19 December 2026 · web-app-v1 at `0aabb43` · [Decision record](decisions.md)

## Recommendation

Keep the existing call, Excalidraw integration, music stream, OBS pages and personal links. The first release test should be a short game that the GM can watch afterwards. Protect the prepared scene and the audience of each message first. Test the actual recording before spending time on distributed capture. Treat the independent table as a separate milestone with its own acceptance tests.

## Fix before relying on the table

### 1. Imported scenes can undo later work

**Reproduced in Chromium.** I mounted the real GM Board and Excalidraw with a simulated session and in-memory saves. I supplied an import containing one rectangle, drew another with the toolbar, waited for autosave, then unmounted and remounted Board with the same session. Both the visible and serialized element counts went from 1 to 2 to 1. No real campaign files were touched.

[Open on board](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/session.ts#L795) leaves the import in Session. [Board](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/Board.tsx#L145) remembers the applied sequence only while mounted. [Nothing](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/Table.tsx#L696) removes the component. Reopening loads the edited board and then applies the old import again. The original source file stays intact. The working scene can lose the evening’s annotations.

Consume the exact import once at session scope, including a defined failure path and explicit retry. Check Nothing → Board, screen → Board, and two deliberate imports of the same file. Assert the persisted scene and the recorder view after each transition.

Separately, [loadBoard](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/store.ts#L354) treats read failures as missing files. [Save](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/Board.tsx#L90) marks a revision saved before the write succeeds. Protect the existing file on errors, retain unsaved edits and offer retry. Test permission loss during a save and during a reopen.

### 2. A direct message can go to everyone

The [earlier Chromium reproduction](archive/2026-12-19-review.md#1-a-private-draft-can-go-to-everyone) still matches [Chat](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/Chat.tsx#L77). Losing a recipient resets the selection to Everyone while keeping the draft. Preserve the address, block submission and let the author explicitly retarget the draft. Test Enter and a pending attachment.

[The lock and “Only the two of you”](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/Chat.tsx#L389) conflict with GM log access. [GM visibility](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/GameSettings.tsx#L864) defaults off today. Use Direct, state who sees it live and who can read the archive. Apply the agreed default to new games and preserve existing explicit choices. Show the implications before enabling full logs for permanent seats.

### 3. OBS presets can double the audio

[What is shown](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/GameSettings.tsx#L733) promises screen audio. [The subscription](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/protocol/link.ts#L33) and [recorder](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/Recorder.tsx#L172) also include voices and music with sound enabled. Faces can carry screen sound and music too. Mixing either preset with an audible Sound only source can duplicate audio.

For the first rehearsal use the combined link alone. For custom compositions use one Sound only link and disable sound on the visual links. Check the resulting file, including the GM microphone. Make preset descriptions match the mix. A dedicated music output would help later editing. A Browser Source by itself does not establish that OBS saved separate files.

Both All and Screen render the built-in board without a screen share. The recorder follows the GM, but [the fit calculation](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/board.ts#L269) can show more at the edges on a different aspect ratio. A 1600 × 900 GM region fitted to a 1200 × 900 canvas shows 1200 scene units vertically, including 150 extra above and below. Players can also pan. Keep unrevealed material out of the published scene. Test a map with labelled margins.

### 4. Message delivery and archiving can fail silently

[Session.say](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/session.ts#L850) returns success once it calls [Room.send](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/rtc/room.ts#L418). Chat clears the draft even if the channel dropped. [flushLogs](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/store.ts#L270) drops a failed batch after a console warning. An accepted message and a durable log entry need separate status. Use the existing message ID for acknowledgement, show uncertain delivery, and retain failed batches with retry or export. Never automatically send old chat to someone joining a different session.

### 5. Long sessions break the reveal guarantee

**Checked with the actual [chat helpers](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/chat.ts#L208).** After 300 newer items the first blind roll disappears. [Reveal](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/session.ts#L1132) then cannot find it. A synthetic delayed hidden copy also replaced a revealed result in upsert. The latter is a merge test, not an observed network failure.

Keep an independent session history with a bounded display window. Merge reveals monotonically by ID. Test late join before and after reveal, duplicate delivery, and reconnect with durable logging off. Today [GM resume](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/GmApp.tsx#L61) restores from the log only. If every copy disappears with logging off, explicitly report a gap.

## Where the decisions change the architecture

| Area | Current behavior | Smallest useful change |
| --- | --- | --- |
| Table and session | [GM construction](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/session.ts#L155) starts play. [End](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/session.ts#L1410) disconnects everyone. The new [away banner](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/Table.tsx#L617) explains the dependency. | Separate membership, connection and session ID. Keep regulars connected through Start and End. Add dividers, stop media, remove temporary audiences and put OBS on standby. |
| Admission | [Personal keys](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/game.ts#L209) are checked by the GM. Remove blocks re-entry for the sitting. | Separate Kick, seat retirement and link replacement. Implement explicit seat takeover. Exchange GM-issued revisions for first join without a GM. Keep device drafts safe. |
| Files | [Files](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/session.ts#L477) depend on GM reachability. GM can inspect seat folders. | Reuse the file operations and editor against local storage. Offer existing owners a verified copy from the old GM folder before retiring that path. Never silently delete originals. Then add queued Send a copy. Replication can wait. |
| Chat and rolls | [Admission and calculation](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/session.ts#L1144) run on the GM. Spectators read only. | Keep audience filtering and the two commands. Add spectator audiences. Make ordinary chat and public rolls work between regulars without a GM. Keep blind results with the GM. |
| Logs | [Events](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/chat.ts#L247) cover several milestones. Only the GM writes them. | Add stable event IDs, session IDs, speech intervals and scene loads. Filter before archiving. Test that hidden rolls stay hidden on player disks until reveal. |
| Browser access | [GM folder selection](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/ui/GmApp.tsx#L191) requires a supported desktop browser. [Tab audio](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/rtc/music.ts#L95) already exists. | Test a clean machine with no launcher or virtual audio device. Make the tab path easy to find. Verify mobile participation separately from hosting. |
| Versioning | [Protocol](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/protocol/messages.ts#L190) rejects newer messages. [Store](https://github.com/elias-gvin/ttrpg-ninja/blob/0aabb43c5161e11ed9997a2f31aac43c0012cb10/web/app/src/state/store.ts#L175) guards newer table formats. | Exercise mixed versions before admission. Preserve the current manual recovery path during play. |

The old review’s recommendation to restore a session-long removal no longer fits Kick. Likewise, preserving visible chat across Start and End is now intentional. Scope history requests, media and pending actions to a session so a late arrival cannot inherit the previous evening. Keep existing players’ visible dividers.

## Suggested delivery order

1. Correct the five failure cases above and run the [recording rehearsal](rehearsal.md#recording-without-screen-sharing). Keep the present board design. Verify the saved video before calling recording ready.
2. Decouple local files from the GM and decouple table membership from play. These can be tested independently. Avoid a rewrite of the media layer.
3. Prove a cold start with two permanent seats and the GM absent. Exercise chat, public rolls, file delivery, GM return, Start and End. Check the two-minute empty-table rule. The 30-minute GM timeout remains provisional.
4. Only then evaluate optional replication and distributed recording. Separate capture consent, storage and transfer decisions can wait until that work.

**Decision needed for independent play.** If the table splits into disconnected groups, each group can observe different attendance. I recommend letting each group keep talking, retaining local events and reconciling on reunion. Give an explicit GM End precedence over a stale active state. Decide how to treat an automatic timeout observed by only one group before implementing it.

## Evidence and limits

All 315 Vitest tests in 22 files passed. TypeScript and the production build passed with a large-chunk warning. The browser check used a synthetic board and in-memory storage. The merge checks used local functions. Other findings come from source inspection and the linked original review. No live multiplayer call, actual OBS capture, multi-hour recording, phone or cross-platform run was performed. OBS was unavailable on this machine. The review covers the web app, with desktop tools treated as optional integrations.
