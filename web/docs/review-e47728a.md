# Architecture review of e47728a

Can a player change devices, edit a note and recover files without two parts of the app making different decisions about the same action? Only partly. The original code let the waiting screen disagree with the media room and let recovery options outlive the files they described. The changes on `codex/single-owner-state` fix those cases. Game settings and session timing still have multiple writers.

## Reproduced bugs

1. **A guest could return to waiting while the room still treated them as admitted.** In [Session.applyRoster](../app/src/state/session.ts), an active roster from the same GM connection could omit the guest. The screen changed, but the path skipped [Room.setAdmitted](../app/src/rtc/room.ts), which controls tracks and subscriptions. I sent that roster in the session test and saw the room stay admitted. I did not observe a live media leak or establish how often a GM sends such a roster. All phase changes now go through `Session.setPhase`, including explicit approval and readmission.

2. **Recovery showed stale choices and free space.** In [Backup.restoreOne and localChange](../app/src/state/backup.ts), restoring one file with uploads off left 500 slots available instead of 499. Editing a file after a comparison left the old conflict on screen. Both failed in tests before the fix. [compareFiles](../app/src/state/backupPlan.ts) now derives counts, conflicts and recovery choices together. Local changes invalidate that result. A restore batch rechecks the local folder even after partial failure, using the last GM listing. This costs a local scan. It sends no extra listing request and grants no upload permission. External edits still need a scan to become visible.

## Design changes on this branch

**One note, one writer.** [NoteEditor](../app/src/ui/Files.tsx) used to hand pending writes to a separate retry mechanism on close. Undo during a slow write is the nasty case. The text looks clean while the first write can still change the disk. [NoteDraft.flush](../app/src/state/unsaved.ts) tracks the text that actually reached disk, then writes again if the latest edit differs. The same draft owns retries and conflicts across close and reopen. Only unfinished drafts stay in memory after close. The editor keeps undo, selection and preview. This removes a fragile handoff. I did not reproduce lost text on the original branch.

**Keep identity separate from storage.** [Session](../app/src/state/session.ts) verifies the peer. [TableFiles](../app/src/state/tableFiles.ts) owns the file services and decides when storage is ready. Changing folders clears the local listing and backup agreements. Queued copies still belong to the sending seat. [Seat switching](../app/src/rtc/seatSwitch.ts) moves access to the table. Recovery stays a separate choice because the new device can already have its own files.

**Keep backup decisions near their inputs.** [Message validation](../app/src/protocol/backup.ts) no longer imports the player scheduler or GM storage. [BackupHost](../app/src/state/backupHost.ts) serializes writes per seat and enforces limits. The player chooses what to restore or upload. An overwrite decision only applies to the two file versions the player saw. Splitting the files helps dependencies. Removing duplicate save and comparison logic is what makes the implementation smaller.

## Remaining risks, in priority order

1. **Whole-game saves can start from an old copy.** [GmApp.save and gmSide.seen](../app/src/ui/GmApp.tsx) and [Look.send](../app/src/ui/GameSettings.tsx) submit a complete game. Two arrivals before the next render can start from the same player list. A delayed theme save can overlap another change. [Store.persist](../app/src/state/store.ts) orders writes, but it cannot merge stale copies. I have not reproduced lost settings. First delay persistence, admit two players, edit the theme and reload. Check both names, the theme and working invitations. Then give each game one update function that applies a change to the latest pending state. Keep replacement invitations private until the write succeeds.

2. **Session still makes timing decisions in several places.** [hearPresence and applyRoster](../app/src/state/session.ts) write `closed` and `gmAt` directly even though [TableClock](../app/src/state/tableClock.ts) also tracks them. A late peer announcement and a reconnecting GM have different authority. Changing one path could reopen ended play or duplicate a log boundary. Move the ordering rules into the clock and let Session apply the accepted transition to chat, recording and the board. Cover stale End, reconnect and takeover first. I found no new timing failure in this pass.

## Optional cleanup

[GmStorage.openFolder](../app/src/ui/GameSettings.tsx) repeats import rules from [FileWorkspace.add](../app/src/state/fileWorkspace.ts). Settings rejects an oversized photo that [Files can offer to resize](../app/src/ui/filePicture.ts). Settings also treats matching name, size and timestamp as proof that a file is already there. Share preparation and naming, retain the ability to browse before joining, and test selecting a file already in the GM folder. This difference comes from reading the two paths.

## Verification and verdict

`npm run verify` passed with 604 tests and a production build. `npm run test:browser` passed in Chromium. A browser regression test pauses a real note write, edits and undoes, closes and reopens the editor, then checks the final file on disk. A recovery test fails the second file and retries it with uploads still off. These are local tests. I did not run a live multi-device game.

**Keep these targeted changes.** The next job is to make game updates safe under overlapping saves. Then isolate session timing. Leave the offline queue, device handover, saved formats and invitation format alone. A broad rewrite would put working recovery paths at risk.
