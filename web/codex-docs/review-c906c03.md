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

Filled in at the end of the work on `fix/review-c906c03`.
