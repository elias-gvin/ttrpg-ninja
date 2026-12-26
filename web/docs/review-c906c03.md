# Review of the whole repository at `c906c03`

[Contents](README.md) · 25 December 2026 · `develop` at `c906c03` · [Decision record](decisions.md) · [Wishes](wishes.md)

This file keeps three things together: the review as first written, the correction after reading the GM's chat history, and what the branch `fix/review-c906c03` changed.

The first review judged the code against a stricter threat model than the one the GM chose. The correction is in [Part 2](#part-2-correction-after-reading-the-chat-history). Read Part 1 as the raw list, not as the verdict.

## How it was checked

- `npm run verify`: 489 tests in 46 files passed and the build passed.
- `npm run test:browser`: all four local Chromium scripts passed.
- `ci/test` and the offline tests of the Linux music helper passed.
- Not run: `npm run test:live` (real signalling), real phones, Firefox, Safari, real OBS, a long session.

Each finding carries one of three marks.

| Mark | Meaning |
|---|---|
| Reproduced | A test or a browser run showed the failure. |
| Confirmed in code | The lines were read and the failure follows from them. |
| Reviewer-read | A second reviewer read it. It was not checked again. |

## Part 1. The review as first written

**Goal.** Run and record a tabletop game in one browser tab with no backend. The normal path does that. The first review said the default bitrate policy can black out video for the whole table and that the trust model has two real holes.

### Bugs and regression risks, in the first order

| # | Finding | Where | Trigger and result | Mark |
|---|---|---|---|---|
| 1 | One bad viewer kills video for everyone | `rtc/bandwidth.ts` `observe`, `rtc/room.ts` `applyCaps`, `adaptiveBitrate: true` in `public/config.js` | One viewer with more than 5% loss or 450 ms round trip marks the whole sample as strained. The single budget falls 25% per two samples to 300 kbps in about 40 seconds. With five listeners the audio reserve is larger, so every video copy is capped at 1 kbps. | Confirmed in code |
| 2 | `auto=1` in a link joins with microphone and camera on, with no click | `protocol/link.ts` `parseLink`, `ui/JoinScreen.tsx` | Anyone sends a returning player a link to a room the sender sits in. The browser already granted the devices to the site. | Reproduced |
| 3 | Anyone with any link can pose as the GM while the GM is away | `state/session.ts` `sayHello`, `receive`; `state/game.ts` `admit` | The GM is known only by a stream ID that sits in every link. A custom client publishes under it. The player page sends it `hello` with the personal key, accepts its roster and sends it private messages. The step "claim a free stream ID on real signalling" was not shown. | Reproduced with the in-memory room |
| 4 | A regular can forge chat and dice under any name, through the GM | `state/session.ts` `hearTableChat`, `state/chatRouting.ts` `peerUpdates` | A changed client sends `tableChat` with `history: true`. The author check is skipped for history. The GM page logs and relays it. | Reproduced |
| 5 | A sync conflict is permanent, and slow pushes loop | `state/replicas.ts`, `state/transfer.ts` | After one missed `saved` reply and an edit, the file shows "Different copies found". Restore never writes the base hash, so the file is never backed up to that peer again. A push is dropped after 60 seconds, so a file that needs longer restarts forever. | Reproduced |
| 6 | A read-only "newer format" workspace still gets written | `state/store.ts` `filesOf().versions`, `state/files.ts` | Saving a note writes into `note-history/` and rotates old snapshots before the save itself fails. Board, log and media writes do not check the format of the game. | Reproduced |
| 7 | The first production release will probably fail at the push to `main` | `.github/workflows/ci.yml` | `origin/main` has no `.github/` and there are no `v*` tags. GitHub normally rejects a `GITHUB_TOKEN` push that adds a workflow file. | Not run |
| 8 | On a slow GM uplink a large board never finishes for a viewer | `state/board.ts` `BoardHost.deliver` | The 30 second wait for the answer starts when the last piece is queued, with up to 1 MB still in the buffer. | Confirmed in code |

### Smaller findings

| Finding | Where | Mark |
|---|---|---|
| GMs on a stable site would take helper and extension updates from the `develop` feed | `public/linux/music-helper.py`, `web/package-music.py` | Confirmed in code |
| A small chat picture goes out as the original file, with EXIF and GPS | `ui/picture.ts` | Confirmed in code |
| With browser storage blocked, Join throws and the page goes blank with the camera still captured | `ui/App.tsx` `tabId` | Reviewer-reproduced |
| A screen or music picker answered after leaving can still publish | `rtc/room.ts` `shareScreen`, `shareMusic` | Reviewer-read |
| Two GM tabs can overwrite each other's `game.json` | `ui/gmLive.ts`, `state/store.ts` | Reviewer-read |
| A blurred camera may drop to about one frame per second in a hidden tab | `rtc/cameraBackground.ts` | Reviewer-read |
| A VLC title can be a file path or URL and reach the table and the log | `web/linux-music/host.py` | Reviewer-read |

### Not bugs: open storage questions

- Hosted replicas are never pruned. The 100-file cap counts files the list does not show.
- Unsaved note text lives only in memory. The board has a saved draft, notes do not.
- Deleted files in browser storage have no limit and no screen.

### Cleanup named in the first review

- Four chunked transfer protocols (`Transfers`, `Copies`, `BlobParts`, pictures) and four IndexedDB wrappers.
- `Store.writeFile`, `renameFile` and `removeFile` repeat `personalDisk` with weaker safety. `store.copyDir` repeats `storageCopy.copyTree`.
- "Attach a stream and play it" exists four times (`Tile`, `Music`, `Stage`, `Recorder`).
- `session.ts` has 2,151 lines. "Who is the GM" and "who may add chat" are each checked in several handlers.

### What was good

- Peer content never reaches `innerHTML`. Markdown and link code rejects `javascript:` and `data:`. Pictures are checked data URLs.
- A failed camera effect turns the camera off. It never falls back to the raw picture.
- Blind rolls hold in live chat, catch-up, the peer path and seat archives. Hidden board scenes do not leak.
- File names from peers never become paths unchecked. Copies are read back and compared before the receipt.

### First verdict

Targeted fixes, no rewrite, with one part of the design called out for rework: live GM identity and chat authorship. Change now: 1, 2, 5, 6 and a rehearsal of 7. Change before strangers get spectator links: 3 and 4. Defer: 8, storage, cleanup.

## Part 2. Correction after reading the chat history

**What was read.** 15 top-level Codex chats for this repository, 19 to 25 December, about 400 messages from the GM. Subagent and guardian threads were skipped. Compacted parts of long chats are encrypted, so a decision made only there is not visible.

**What changed.** The GM chose a trust model, said it twice and it is written into the documents. The first review ignored it.

- 19 December: "It's a group of trusted friends."
- 19 December: "in the game group all MIGHT relies on trust to not overcomplicate implementation."
- [Wish G15](wishes.md): "Prefer invisible GM message verification if it adds no friction. Trust among friends is acceptable."
- [Roll calculation](decentralization.md): under the trusted-friends assumption the player calculates a public roll and sends the result.

### Each finding against the record

Four labels are used. "No trace" is not the same as "decided".

| # | Finding | Label | Reasoning |
|---|---|---|---|
| 4 | Forged chat and dice by a regular | **GM decided: by design** | A regular already calculates their own public rolls. Protection against a member's own changed client was rejected as too complex. Not a bug. |
| 3 | Fake GM while the GM is away | **Known open item, accepted** | G15 and the first [remaining question](decisions.md#remaining-questions) name it. It is not an oversight. The personal link already pins the GM's public key, so a check costs the player nothing. That makes it the "invisible, no friction" check G15 asks for. |
| 1a | `adaptiveBitrate` is on | **Drifted in, then documented** | The agreed rule on 19 December was that risky features sit behind flags, off by default. The GM asked to turn the flags on "for now" to look. They stayed on and went into commit `aae7f9c` with a general "commit everything". The state was written into `technology.md` afterwards. Nobody decided to ship it on. |
| 1b | One bad viewer collapses everyone's video | **Bug** | No discussion. `technology.md` names this exact risk as the reason for the flag. |
| — | Update feed on `develop` | **Deliberate for this stage** | The GM asked for self-hosting with updates and a deploy to the test site. The key is named `music-develop`. No stable release exists. It belongs on the release checklist. |
| 7 | Tag release never ran | **GM's design, untested** | The GM asked for releases by tag. Nobody rehearsed the push to `main`. |
| 2 | `auto=1` joins with devices on | **Oversight** | No trace. The hook is from 16 December, before the first chat. The trust model does not cover it, because the sender needs no seat at the table. |
| 5 | Permanent conflict, push loop | **Bug** | No trace. |
| 6 | Read-only workspace gets written | **Bug, and against a written rule** | `technology.md`: "Guard newer formats". |
| 8 | Board never finishes on a slow uplink | **Bug** | No trace. Read from code, not reproduced. |
| — | EXIF, blocked storage, late capture, two GM tabs, hidden-tab blur, VLC title | **Oversights** | No trace. |
| — | Replica pruning, quotas, the 100-file cap | **Open by the GM's choice** | [Remaining question 4](decisions.md#remaining-questions). |

One question stays with the GM. Do guest and spectator link holders count as "the group"? The chats do not say. If they do, nothing in the trust area is urgent.

One inconsistency is worth knowing. Players prove their seats to each other with signatures, yet nobody checked the GM. That is uneven, not dangerous among friends.

### Corrected verdict

Targeted fixes, no rework. The design matches what the GM decided. The claim that the trust model needs rework is withdrawn.

| When | What |
|---|---|
| Fix now | 5, 6, 2 |
| Before the first stable tag | Fix 1b or turn the flag off. Rehearse 7. Point the update feed at a stable address. |
| When convenient | 8, G15 (finding 3), the small oversights |
| Leave alone | 4. The storage questions until the GM decides them. |

## Part 3. What the branch changed

The branch `fix/review-c906c03` starts at `c906c03`. Nothing was pushed, merged or deployed. Each fix is its own commit, so any one can be dropped.

### Fixed

| Finding | What changed | Proof |
|---|---|---|
| 6. Writes into a newer-format folder | One rule in [`store.ts`](../app/src/state/store.ts): `frozen(gameId)` answers for the folder and for one game, and `guard` stands in front of every method that writes. Note history, board, media, files, the folder dialog and game removal all pass it. The log is skipped. A game saved by a newer app is shown, not played: the settings page shows the notice and offers no table, and `GmApp.tsx` refuses to open or resume one. Two copies of the old check in `GmApp.tsx` are gone. | Unit tests with a folder that counts writes and new folders. A step at the end of `test/idle-gm.mjs`. |
| 5. Permanent sync conflict, looping pushes | Restore writes the base hash, so the next save is a normal update. A push stays pending while the receiver still asks for blocks. Transfers are keyed by their token, not by the peer, so two transfers with one peer cannot mix. | Three unit tests in `replicas.test.ts` (removed with peer sync on 26 December 2026; [backup.test.ts](../app/src/state/backup.test.ts) covers what replaced it). They fail on the old code. |
| 2. `auto=1` joins with real devices | [`link.ts`](../app/src/protocol/link.ts) reads `auto` only together with `fake=1`, and builds it only then. | Unit test. |
| 1b. One slow viewer collapses video | [`bandwidth.ts`](../app/src/rtc/bandwidth.ts) backs off only when most connections that report on received media are strained. A connection with no report has no vote. | Unit test with one, two and many viewers. |
| 8. Large board on a slow uplink | [`board.ts`](../app/src/state/board.ts) gives up on a viewer only after two checks in a row saw nothing leave the send buffer. | Unit test. It fails on the old code. |
| 3. Fake GM, wish G15 | A personal link already pins the GM’s public key. Such a page now asks the connection under the GM’s ID to sign a fresh nonce with that key ([`gmCheck.ts`](../app/src/state/gmCheck.ts)). Before the proof it sends no hello, obeys no roster, sends no private message and does not show that page as the GM. A wrong answer, or 15 questions that were delivered and not answered, shows a notice. Protocol 12. | Unit tests for the check and a session test with an impostor. The session test fails with the check switched off. |
| Chat picture with location data | Every still picture is drawn again before it is sent. A compact PNG stays a PNG, a photo becomes WebP. Only a GIF goes unchanged. | A step in `test/isolated.mjs` with extra bytes in the file. |
| Blank page with blocked storage | Two helpers in [`prefs.ts`](../app/src/state/prefs.ts), `recall` and `keep`, replace bare storage calls in `App.tsx`, `Table.tsx`, `Panel.tsx` and `GmApp.tsx`. | A new step in `test/isolated.mjs`. It fails on the old code. |
| Picker answered after leaving | [`room.ts`](../app/src/rtc/room.ts) stops the captured tracks and publishes nothing. | Unit test. |
| Stale docs | `technology.md` named protocol v10. Wish G15 is now Partial. | |

### Review of the branch itself

Two independent reviewers read the branch, one after the other. Neither was given the conclusions, only the commits.

- **Round one** found no way to lock a player out and eight weaker points. Fixed: the GM was asked too rarely after a reload, an unproved page was drawn as the GM, a newer game could still be started, data-only connections outvoted a strained uplink, and small PNG files still went out unchanged.
- **Round two** read only the round-one fixes and found that two of them were incomplete. Start session was disabled, but Join table and a reload still led into a session that could not be saved. The GM check counted questions that never left the page, so a slow GM was reported as unconfirmed. It also found that re-saving every PNG as WebP softened screenshots, that “+ New game” was blocked by one newer game, and three tests that passed without the change they were written for. All of these were fixed.

What neither round led to a change for is in the next two sections.

### Not fixed, and why

| Item | Reason |
|---|---|
| 4. Forged chat and dice through the GM | By design. The table trusts its regulars ([decision](decentralization.md)). |
| 1a. `adaptiveBitrate` is on in `public/config.js` | The GM’s switch. The agreed rule says off by default. The flag was turned on to look at it and then stayed. |
| 7. First release push to `main` | Cannot be rehearsed without pushing to a remote. Still not run. Public reports say GitHub checks the pushed commits for workflow files, fast-forward or not. Rehearse on a fork, or let the first release create `main` by hand. |
| Update feed of the helper and the extension points at `develop` | Correct while no stable site exists. It must change before the first stable release. |
| VLC title that is a path or URL, cover cache through a symlink | Any change to `host.py` needs a new signed helper release with the GM’s private key. |
| Two GM tabs overwrite `game.json` | Needs a decision: merge or refuse. A simple time check could block a save in the middle of a game. |
| Blurred camera in a hidden tab | Read by a reviewer only. Needs a real device before any change. |
| Storage questions | Open product questions, listed in Part 1. |
| Cleanup named in Part 1 | Out of scope. Each item is a refactor of working code with weak tests around it. |

### What is still weak after the branch

- **Guest, spectator and OBS links carry no key.** They trust the stream ID as before. Whether these people count as “the group” is not decided.
- **A restored folder without its key.** Old personal links show the notice and stay at the table without the GM until new links are sent. This is the open part of G15.
- **Protocol 12.** Pages on protocol 11 and pages on 12 ignore each other until they reload. This is the existing rule for every protocol change.
- **The GM’s page signs every question it gets.** A page with an out-of-date link asks every ten seconds for as long as it stays open. With a table of friends the cost is nothing. A page that floods questions is not limited.
- **Screen share and music are found by stream ID.** They are shown only while a proved GM is present, but the streams `<gmId>_screen` and `<gmId>_music` themselves prove nothing. This was so before the branch. Connection statistics also list an unproved page under the name it gave itself.
- **The board check measures the buffer level, not bytes sent.** Other traffic on the same channel can hide progress, and then the scene is sent again as before. A viewer who vanished is noticed after up to 45 seconds, not 30.
- **The bitrate budget** can still swing on a weak uplink. With two viewers, one strained viewer is not a majority.
- **Transparency is lost where the browser cannot write WebP** and the PNG copy is larger than the JPEG. This was so before the branch for large PNG files.
- **Transfer offers** stay in memory for 60 seconds after the last block. They hold a file reference, not a copy.
- **Blocked storage** is checked for a room link only, not for a personal link or the GM’s page. Older hand-written `try`/`catch` storage code remains in `gmLive.ts`, `boardSaves.ts`, `tableClock.ts`, `seatPeers.ts`, `replicas.ts`, `CameraPictures.tsx` and `JoinScreen.tsx`.

### Decisions behind the findings

Seven of the GM’s decisions looked weak, unfinished or in conflict with each other. They are explained one by one, with examples, in [Decisions to review](open-decisions.md).

### Checks on the branch

- `npm run verify`: 503 tests in 47 files passed and the build passed.
- `npm run test:browser`: all four local Chromium scripts passed, with three new steps (blocked storage, chat pictures, a game from a newer app). The phone step in `test/idle-gm.mjs` was changed, because its simulated GM now has to prove the key.
- `ci/test` passed.
- Not run: `npm run test:live`, real phones, Firefox, Safari, real OBS, a long session. GM verification in particular has not met real signalling.
