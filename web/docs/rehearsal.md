# What would convince us?

[Contents](README.md) · Proposed rehearsal, 19 December 2026

These are scenarios for evaluating the [design](decentralization.md), not claims about passing tests. Use a disposable campaign with a GM, two named players on separate devices and an OBS output. Keep the existing setup available as a fallback.

## Recording without screen sharing

1. Use a disposable game. Start with a single All link in OBS. Add a GM, two voices and music from a browser tab. Leave screen sharing off.
2. Import an Excalidraw map with labelled margins through Files. Draw a second shape, wait for autosave, choose Nothing, then Board. Check both shapes on the GM side, on a player’s page, in the working file and in the recorded video. Retain the original file for comparison.
3. Pan and zoom. Have a player pan independently. Compare the recorder framing with the GM’s view at different aspect ratios. Confirm what is visible beyond the GM’s edges.
4. Repeat with silent visual sources and one Sound only link. Speak in turn and together, stop the music, then resume it. Play back the saved recording and listen for duplicated voices, missing music and drift.
5. Reload the GM page, resume music if prompted and end the session. Check what OBS recorded during the gap and whether the same link works on the next Start. Record the observed outcome separately from the design goal.

## One minute without the GM

| Time | Action | What to observe |
| --- | --- | --- |
| 20:00 | Start the session. Show a map and play music under speech. Alice opens a sheet. | Can Bob read a map label with chat open? Can he adjust his music without affecting Alice? |
| 20:30 | Interrupt the GM’s actual network connection for a minute. | Can Alice and Bob hear each other repeat a phrase? Does the board show its last received state? Are unavailable functions clear? |
| 20:30:10 | Alice edits her sheet and switches to chat. | Is the edit saved on this device? Does returning to Files restore the document and cursor? |
| 20:30:20 | Alice sends a public message. Bob rolls publicly. | Did both see one copy and the same result? Does a blind roll explain why it needs the GM? |
| 20:31 | Restore the GM connection. | Does the timer continue? Does Alice’s sheet stay local with sync off and reach a willing peer with sync on? With logging enabled, are the missing public events archived exactly once or visibly marked missing? |
| After play | End deliberately. Reopen the game folder, log and recording. | Check actual file contents, speech and music balance, missing or duplicate events, and the audience of private material. |

Repeat with a GM reload and a closed tab. Those are different failures. The earlier browser offline simulation left peer connections running and did not establish the behavior of a real network outage.

## Cases that distinguish the design choices

- **Recipient leaves.** Draft a secret to Bob, disconnect Bob and press Enter. Repeat with an attachment. Nobody else should receive it.
- **Two devices.** Alice edits offline on her desktop and changes the same file on her laptop. Reconnect. Can both copies be recovered? What does a second laptop show before synchronization?
- **Storage trouble.** Fail a local save, a GM write and a board read separately. Can the user tell them apart, export unsaved work and avoid overwriting the original?
- **Reveal across joins.** Try both a player blind roll and a secret GM roll. Join before Reveal, after Reveal and across a disconnect that misses Reveal. Verify only the GM has the result beforehand, including in logs. Afterwards everyone should see one original row with the same result. Deliver the hidden version late and Reveal twice. Repeat with logging off and with more than 300 newer messages. Check that the public replay first shows the result at reveal time.
- **Lost acknowledgement.** Interrupt delivery after the GM calculates a blind roll. Recover the result without rolling again. Deliberately roll again and verify it is a separate event.
- **Removal and return.** Kick a named player and verify immediate rejoin. Then remove the seat and verify the old invitation no longer admits them. Separately test a fresh session and a replaced invitation.
- **Missed End.** Disconnect a player before End and bring them back during a new evening. Check for missing dividers, replayed sends, unintended history disclosure and lost personal notes.
- **Empty table to session and back.** Start with every client closed. Two players join without the GM and talk. Verify that everyone sees “Session not started” even after the GM joins. Check that the timer and optional session log begin only on explicit Start. Drop the GM and verify the active session is distinguishable from idle. On return, press End and verify the players can keep talking. Close all pages and meet again without the GM.
- **Two-minute grace period.** Leave a guest, spectator and OBS connected after the last permanent player and GM leave. A guest reconnect must not reset the clock. In separate runs, return a permanent player after 119 seconds (same session) or 121 seconds (idle table). Repeat with every page closed. Verify explicit End skips the grace period.
- **Access between sessions.** Open guest, spectator and OBS links before Start. Confirm no table media or chat reaches them. At Start verify each receives only its allowed live content, with no pre-session messages. At End keep the GM and permanent players talking. Verify that guests and spectators disconnect and OBS stops receiving media. Try reopening all three links before the next Start.
- **Late arrivals.** Send a pre-session message, then start play and send a public clue, roll, attachment, player DM and spectator-only comment. Join late as a permanent player, guest and spectator. All three get the public items, only the intended participants get the DM, and only spectators get the commentary. Nobody receives pre-session chat. Reconnect and check for duplicates. Repeat with logging off.
- **Chat boundaries.** Send a message and roll once before, during and after a logged session. Verify both timestamped dividers, uninterrupted scrollback and only the in-session pair in the log. Check that music, board presentation and screen sharing are unavailable before Start and stop at End.

## Offline delivery

With replication off and Bob absent, verify that chat cannot address him. Send a copy to Alice (present) and Bob. End the session and close the sender’s page. Have Bob join alone, then reopen the sender’s workspace on the original device. Verify Bob receives one copy automatically and Alice receives no duplicate. Check that the chat draft stayed unsent.

## Link entry and interrupted connections

Open the base URL for the GM workspace. Verify that personal, guest, spectator and OBS links each go directly to the appropriate flow. While editing a note, disconnect and reconnect. Verify local changes survive and a queued copy reaches its recipient once.

## Compatibility

Open a saved game after an update and rejoin with an existing invitation. Then try an incompatible tab, including during a device switch. Verify the mismatch is explained before admission and no active participant is forced to reload. Open a disposable newer-format workspace in an older release and check that all original files remain unchanged.

## Admission without the GM

With file sync off, give Alice a new invitation while Charlie retains an older roster. Disconnect the GM. Verify Alice can join Charlie from a fresh browser. Then replace Alice’s invitation while both are offline. Bring one updated peer back and verify the old link stops working after the update reaches the group. Reintroduce a stale peer and confirm it cannot restore the old link. Repeat with seat removal. Check that no peer received another player’s invitation.

## Backup to the GM

- With the GM and Alice at the table, change a note on Alice’s device. Check that the file appears under `games/<game>/backups/<Alice’s seat>/` in the GM’s folder and that **Last complete backup** shows a date. Check that other players’ pages hold no copy.
- Open Alice’s link on a second device and choose **Restore all my files**. Change the same note on both devices and check that the app asks which version to keep and marks the newer one.
- Delete a file on Alice’s device. Check that it leaves her backup folder, appears under **Deleted files** and can be restored.
- Turn on Low bandwidth mode on Alice’s phone. Check that nothing is sent until **Back up now**.
- As the GM, untick **Take backups in this game**. Check that Alice is told, that nothing new is copied and that **Restore** still works.
- Disconnect the GM. Check that Alice’s page says the backup waits, and that her editing goes on.

## Recording and log timing

With logging enabled, compare the GM and permanent player logs against the guest and spectator views. Verify that only the first two roles can retain the full archive. Check that a hidden DM never appears in unauthorized chat after a reload.

Have Alice and Bob speak in turn and then overlap. Check both intervals against their audio tracks, including when the layout keeps one speaker enlarged. Repeat with logging off and verify no persistent speech events are written.

Start two recordings at different times. Trigger a common cue, roll blind, reveal later, restart one recording and repeat the cue. Using only the files and log, locate the reveal in each applicable segment. Check alignment near the end, mark gaps and verify the public recording contains no hidden result before its reveal or private messages.

## Record what happened

For each run, note the build, devices, browser versions, participant count, logging policy, failure introduced, interruption duration, what people thought was saved or visible, and what the files and recording actually contained.

Run the same short scene with the GM’s old setup. Compare time to first conversation, GM interventions, lost work and moments when someone stopped roleplaying to operate the software. Use the results to decide which change is worth making next.
