# Decisions to review

[Contents](README.md) · 26 December 2026 · [Decision record](decisions.md) · [Wishes](wishes.md) · [Review of c906c03](review-c906c03.md)

The [review of c906c03](review-c906c03.md) checked the code against the GM’s recorded decisions. Seven of those decisions looked weak, unfinished or in conflict with each other. This page explains each one in plain words, with an example, and says what is left to decide.

Nothing here is decided by this page. Write the answer under each item. Then move it to the [decision record](decisions.md) with its date.

| # | Subject | Needs an answer | State |
| --- | --- | --- | --- |
| 1 | Seats are checked, the GM was not | A principle, not urgent | Mostly fixed on `fix/review-c906c03` |
| 2 | Feature flags are on | Yes | Open |
| 3 | Who is “the group” | Yes | Open |
| 4 | Updates come from the development site | Before the first stable release | Reminder |
| 5 | The release flow was never run | Before the first stable release | Reminder |
| 6 | Storage rules for copies | Two details | Mostly settled on 26 December |
| 7 | A game that lost its key | Yes | Open |

Each recommendation below is the reviewer’s. It is a proposal.

## 1. Seats are checked, the GM was not

**In plain words.** The GM said the group is trusted friends, so the app does not need to guard against them. But the app does guard one thing with care: each player’s page proves with a signature that it holds its seat. The GM is the most important identity at the table, and it was recognised only by an ID that sits in every link.

**Example.** Bob cannot pretend to be Ann, because Ann’s seat needs her key. But Bob could open a page under the GM’s ID while the GM was away. Ann’s page would greet it as the GM, send it her key and obey its roster.

**Where it stands.** The branch `fix/review-c906c03` closes this for personal links. Such a page now trusts the GM only after the GM’s page proved the game’s key ([wish G15](wishes.md)). Item 3 covers the links that are still unprotected.

**What to decide.** The principle. There are two consistent positions.

- **A. Friends need no checks.** Then the seat signatures are extra weight, and the code could be simpler.
- **B. Identity is checked, behaviour is trusted.** Nobody can take another person’s place by accident or as a joke. What a person does in their own seat is not policed. Forged chat and dice stay possible, as [decided](decentralization.md).

**Recommendation.** B. It is what the code does after the fix. It only needs to be written down, so the next review does not read it as a contradiction.

**Your answer:**

## 2. Feature flags are on

**In plain words.** The agreed rule is that a risky new feature stays off until it has proved itself. On 19 December the GM asked to turn the flags on “for now”, except the SFU, to look at them. That state was then committed and described in the docs as the normal one.

**Example.** `adaptiveBitrate` is the feature that could reduce video for the whole table because of one slow viewer. That fault is fixed on the branch, but the feature can still swing on a weak uplink. By the rule it should be off. The test site ships it on.

**Where it stands.** In [`public/config.js`](../app/public/config.js) today:

| Flag | State | What it does |
| --- | --- | --- |
| `musicExtension` | On | Music from the optional Chromium extension. |
| `boardAnnotations` | On | Players draw on the board. |
| `adaptiveBitrate` | On | A shared upload budget for all video. |
| `liveStreamReconfiguration` | On | Change a running OBS source. |
| `peerSync` | Off since 26 December | See item 6. |
| `browserRecording` | Off | |
| `sfu` | Off | |

**What to decide.** For each flag that is on: has it been played with enough to stay on?

**Recommendation.** Keep on what the group has used in a real session without trouble. Switch the rest off. If the answer is “all four are fine”, change the rule in the docs to match, so the rule and the site agree again.

**Your answer:**

## 3. Who is “the group”

**In plain words.** The trust rule covers trusted friends. But guests, spectators and OBS recorder pages join with links that anyone can pass on. Those links carry no key. Their pages still accept whoever holds the GM’s ID as the GM.

**Example.** The GM posts a spectator link in a Discord channel. Someone there opens a page under the GM’s ID while the GM is away. Every spectator’s page believes it is the GM. It can show them a board and send them a roster.

**Where it stands.** Open. Personal links are protected since the fix in item 1. The other three kinds are not.

**What to decide.** Are guests and spectators trusted friends?

- **A. Yes.** Then nothing changes. Say so in the docs, and do not post these links in public places.
- **B. No.** Then guest, spectator and OBS links also carry the GM’s public key, and their pages ask for the same proof as personal links. Old links of these kinds would have to be sent again.

**Recommendation.** B, if spectator links ever leave the circle of friends. The key is public, so adding it costs nothing in secrecy. If every link stays among friends, A is enough.

**Your answer:**

## 4. Updates come from the development site

**In plain words.** The Linux music helper and the browser extension fetch their updates from the development site. The updates are signed with a key that is named after it.

**Example.** One day there is a stable site for the real group. Their helper still updates itself from `develop.ttrpg-ninja.pages.dev`. A half-tested build, pushed there for an experiment, lands on their machines.

**Where it stands.** Correct for now, because no stable site exists. The addresses are in [`music-helper.py`](../app/public/linux/music-helper.py) and [`package-music.py`](../package-music.py). Nothing reminds anyone to change them.

**What to decide.** Nothing now. Before the first stable release: a stable feed address and a stable signing key.

**Recommendation.** Add one line to the release checklist in the [release guide](hosting.md). Better, let the release check fail while the helper still points at the development site.

**Your answer:**

## 5. The release flow was never run

**In plain words.** A release is designed to work like this: push a version tag, and GitHub moves `main` forward by itself. This has not run even once. There are no version tags, and `main` has no workflow files.

**Example.** On the evening of the first release the GM pushes `v1.0.0`. GitHub refuses the automatic push to `main`, because it would add a workflow file and the built-in token is usually not allowed to do that. The GM finds out at the worst moment.

**Where it stands.** Not rehearsed. The reviewer could not test it without pushing to a remote.

**What to decide.** When to rehearse it.

**Recommendation.** Run it once on a throwaway copy of the repository before it is needed. If it fails as expected, create `main` by hand once, or give the workflow a token that may change workflow files.

**Your answer:**

## 6. Storage rules for copies

**In plain words.** Peer sync was on for everyone. Nobody had decided how much it may store, when old copies are deleted or who may read them.

**Example.** Ann deletes an old map. It stays in the GM’s browser for good and still counts against her limit. After a few sessions the limit is full of dead files, and her new map gets no copy.

**Where it stands.** Mostly settled on 26 December. Peer sync is switched off. The plan that replaces it is [backup to the GM](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm) (F17), with a rule for each of these questions. It is not built yet.

**What to decide.** Two details that F17 leaves open.

- How many old versions of a file the GM keeps, if any. Today a bad edit replaces the good copy.
- Whether a phone on mobile data backs up by itself or only when asked.

**Recommendation.** Keep one previous version. On a phone, back up by itself only outside Low bandwidth mode, as today.

**Your answer:**

## 7. A game that lost its key

**In plain words.** Since the fix in item 1, a personal link trusts the GM only if the GM’s page proves it holds the game’s secret key. That key lives in `game.json` in the game folder. If the file loses it, the app quietly makes a new key the next time the game is opened. The players’ links still expect the old one.

**Example.** The GM’s disk dies. The GM restores the game folder from an old backup, made before the game had a key, or repairs `game.json` by hand. The GM’s page now has a new key. Every player sees “The GM’s page could not be confirmed with your invitation. Ask the GM for a new personal link.” They stay at the table without the GM until new links arrive.

**Where it stands.** Open. This is the unfinished half of wish G15. Before the fix the same players would probably have joined as usual. The reviewer read this in the code and did not reproduce it.

**What to decide.** The rule for this case.

- **A. Tell the GM.** When a game with players gets a new key, the GM’s page says: “This game has a new key. Old personal links will not accept you. Send everyone a new link.”
- **B. Only document it.** “Back up the whole game folder. After a rebuild, send new links.”
- **C. Let players accept a new key.** A player’s page offers “Trust this GM anyway”. This is the weakest choice, because it is exactly what an impostor would ask for.

**Recommendation.** A, together with B. Not C.

**Your answer:**
