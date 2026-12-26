# Decisions to review

[Contents](README.md) · 26 December 2026 · [Decision record](decisions.md) · [Wishes](wishes.md) · [Review of c906c03](review-c906c03.md)

The [review of c906c03](review-c906c03.md) checked the code against the GM’s recorded decisions. Seven of those decisions looked weak, unfinished or in conflict with each other. This page explains each one in plain words, with an example, and says what is left to decide.

Nothing here is decided by this page. Write the answer under each item. Then move it to the [decision record](decisions.md) with its date.

| # | Subject | Needs an answer | State |
| --- | --- | --- | --- |
| 1 | Seats are checked, the GM was not | No | Answered on 26 December |
| 2 | Feature flags are on | No | Answered on 26 December |
| 3 | Who is “the group” | No | Built on `feat/gm-check-shared-links` |
| 4 | Updates come from the development site | Before the first stable release | Reminder |
| 5 | The release flow was never run | Before the first stable release | Reminder |
| 6 | Storage rules for copies | No | Answered on 26 December |
| 7 | A game that lost its key | No | Built: a warning in Game settings |
| 8 | Old copies of other people’s files in players’ browsers | No | Answered on 26 December. Built behind the switch `removeOldCopies`, off until the release after the backup |
| 9 | Backup on a link that cannot check the GM | No | Answered and built on 26 December |

Each recommendation below is the reviewer’s. It is a proposal.

## 1. Seats are checked, the GM was not

**In plain words.** The GM said the group is trusted friends, so the app does not need to guard against them. But the app does guard one thing with care: each player’s page proves with a signature that it holds its seat. The GM is the most important identity at the table, and it was recognised only by an ID that sits in every link.

**Example.** Bob cannot pretend to be Ann, because Ann’s seat needs her key. But Bob could open a page under the GM’s ID while the GM was away. Ann’s page would greet it as the GM, send it her key and obey its roster.

**Where it stands.** The branch `fix/review-c906c03` closes this for personal links. Such a page now trusts the GM only after the GM’s page proved the game’s key ([wish G15](wishes.md)). Item 3 covers the other kinds of links, protected since on `feat/gm-check-shared-links`.

**What to decide.** The principle. There are two consistent positions.

- **A. Friends need no checks.** Then the seat signatures are extra weight, and the code could be simpler.
- **B. Identity is checked, behaviour is trusted.** Nobody can take another person’s place by accident or as a joke. What a person does in their own seat is not policed. Forged chat and dice stay possible, as [decided](decentralization.md).

**Recommendation.** B. It is what the code does after the fix. It only needs to be written down, so the next review does not read it as a contradiction.

**Discussion, 26 December.** The GM asked what the reviewer would choose, and gave the reason for the checks: they come “not from distrust to people, but from fear that someone outside can join”. That reason gives a clearer rule than A or B: **a link is the way in, and a link can leak. The checks make sure that a leaked or forwarded link cannot be used to take another person’s place, the GM’s included. People who are in are trusted.** This is B with its reason. It also answers item 3, because spectator links are the ones most likely to leak. Not final until the GM confirms the wording.

**Your answer:** B, with a boundary (GM, 26 December 2026). Cheating that needs a changed page or hand-made messages is accepted for now, while the group of friends is small. Security may become a bigger question if more people use the app. Anything that can be done from the normal interface, or by accident, must be fixed and forbidden. The reviewer found no such way for dice or chat by reading the code. Not every control was tried.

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
| `backup` | On | Backup of players’ files to the GM. It replaced `peerSync` on 26 December. See item 6. |
| `browserRecording` | Off | |
| `sfu` | Off | |

**What to decide.** For each flag that is on: has it been played with enough to stay on?

**Recommendation.** Keep on what the group has used in a real session without trouble. Switch the rest off. If the answer is “all four are fine”, change the rule in the docs to match, so the rule and the site agree again.

**Discussion, 26 December.** The GM wants to discuss. Two facts for that talk.

- There is one `config.js` for both sites. A release copies the flags of the development site to the stable site as they are. So “on for now, to look at them” becomes “on for the real group” at the first release.
- Only `adaptiveBitrate` can spoil a session for the whole table. `musicExtension` does nothing without the extension and an explicit share. `boardAnnotations` can at worst leave scribbles. `liveStreamReconfiguration` touches only OBS pages.

Proposed rule: a flag may be on at the development site to be tried. Before a release, each flag that is on is either confirmed from a real session or switched off. The question to the GM: which of the four has run in a real session?

**Your answer:** The three harmless flags stay on. `adaptiveBitrate` stays on too, but its budget is now a choice: **Maximum upload speed** starts at **No limit**, and only a device whose owner picks a number gets the shared budget (GM, 26 December 2026). Before, every device got 5 Mbps without being asked.

## 3. Who is “the group”

**In plain words.** The trust rule covers trusted friends. But guests, spectators and OBS recorder pages join with links that anyone can pass on. Those links carry no key. Their pages still accept whoever holds the GM’s ID as the GM.

**Example.** The GM posts a spectator link in a Discord channel. Someone there opens a page under the GM’s ID while the GM is away. Every spectator’s page believes it is the GM. It can show them a board and send them a roster.

**Where it stands.** Built on the branch `feat/gm-check-shared-links` on 26 December, as choice B. Guest, spectator and OBS links now carry the GM’s public key and ask for the same proof as personal links. A link copied earlier still works without the check.

**What to decide.** Are guests and spectators trusted friends?

- **A. Yes.** Then nothing changes. Say so in the docs, and do not post these links in public places.
- **B. No.** Then guest, spectator and OBS links also carry the GM’s public key, and their pages ask for the same proof as personal links.

**Recommendation.** B, if spectator links ever leave the circle of friends. The key is public, so adding it costs nothing in secrecy. If every link stays among friends, A is enough.

**Discussion, 26 December.** The GM agrees in general but does not want a unique link for each guest. B does not need that. The GM’s public key is the same for everybody, so it goes into the one shared guest link, the one spectator link and each OBS link. Guests still share one link, and the GM still approves each visit as today. Links copied before the change keep working without the check, like old personal links do. To get the check, the GM copies the links once more. The only real work is pasting the new addresses into OBS sources.

**Your answer:** Protect the GM for OBS links and for guest and spectator links in the same way, but only if it adds no work for either side, such as copying a recording link every time (GM, 26 December 2026). Built that way: the key is the same for the life of the game. The GM also agreed to close the remaining gap, the GM’s screen share and music. That is built: a page shows the GM’s screen or plays the GM’s music only from the connection that the GM’s proved page vouched for with a token known to that viewer alone. A first version relied on an unguessable stream name. An independent review showed that a changed page could still send tracks under that name, so the name is no longer what is trusted.

## 4. Updates come from the development site

**In plain words.** The Linux music helper and the browser extension fetch their updates from the development site. The updates are signed with a key that is named after it.

**Example.** After the first release the real group installs the helper from the stable site. It still updates itself from `develop.ttrpg-ninja.pages.dev`. A half-tested build, pushed there for an experiment, lands on their machines.

**Where it stands.** Harmless today. The [stable site](https://ttrpg-ninja.pages.dev/) is live, but it runs an old build, commit `2f30665`, 40 commits behind `develop`. That build has no helper and no extension download. The first release publishes both on the stable site, and from then on the example above is real. The addresses are in [`music-helper.py`](../app/public/linux/music-helper.py) and [`package-music.py`](../package-music.py). Nothing reminds anyone to change them.

**What to decide.** Nothing now. Before the first stable release: a stable feed address and a stable signing key.

**Recommendation.** Add one line to the release checklist in the [release guide](hosting.md). Better, let the release check fail while the helper still points at the development site.

**Your answer:**

## 5. The release flow was never run

**In plain words.** There are two sites. The development site follows the `develop` branch. The stable site follows the `main` branch. A release is designed to work like this: the GM puts a version tag such as `v1.0.0` on a tested commit of `develop` and pushes the tag. [GitHub Actions](../../.github/workflows/ci.yml) runs the checks and then moves `main` forward to that commit by itself. Cloudflare sees the new `main` and builds the stable site. This has not run even once. There are no version tags, and `main` has no workflow files.

**Example.** On the evening of the first release the GM pushes `v1.0.0`. The checks pass. The last step pushes to `main`, and GitHub refuses it: the push would add the workflow file to `main`, and the built-in token is usually not allowed to add or change workflow files. The stable site stays on the old build. The GM finds out at the worst moment. The same can happen at any later release that changes the workflow file.

**Where it stands.** Not rehearsed. The stable site still runs commit `2f30665` from before this flow existed. The reviewer could not test the flow without pushing to a remote.

**What to decide.** When to rehearse it.

**Recommendation.** Run it once on a throwaway copy of the repository before it is needed. If it fails as expected, create `main` by hand once, or give the workflow a token that may change workflow files.

**Your answer:**

## 6. Storage rules for copies

**In plain words.** Peer sync was on for everyone. Nobody had decided how much it may store, when old copies are deleted or who may read them.

**Example.** Ann deletes an old map. It stays in the GM’s browser for good and still counts against her limit. After a few sessions the limit is full of dead files, and her new map gets no copy.

**Where it stands.** Mostly settled on 26 December. Peer sync is switched off. The plan that replaces it is [backup to the GM](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm) (F17), with a rule for each of these questions. It was built on 26 December.

**What to decide.** Two details that F17 leaves open.

- How many old versions of a file the GM keeps, if any. Today a bad edit replaces the good copy.
- Whether a phone on mobile data backs up by itself or only when asked.

**Recommendation.** Keep one previous version. On a phone, back up by itself only outside Low bandwidth mode, as today.

**Your answer:** Agreed to both, because they add no choice for the player (GM, 26 December 2026). They are rules 15 and 16 of [F17](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm).

## 7. A game that lost its key

**In plain words.** Since the fix in item 1, a personal link trusts the GM only if the GM’s page proves it holds the game’s secret key. That key lives in `game.json` in the game folder. If the file loses it, the app quietly makes a new key the next time the game is opened. The players’ links still expect the old one.

**Example.** The GM’s disk dies. The GM restores the game folder from an old backup, made before the game had a key, or repairs `game.json` by hand. The GM’s page now has a new key. Every player sees “The GM’s page could not be confirmed with your invitation. Ask the GM for a new personal link.” They stay at the table without the GM until new links arrive.

**Where it stands.** Open. This is the unfinished half of wish G15. Before the fix the same players would probably have joined as usual. The reviewer read this in the code and did not reproduce it.

**What to decide.** The rule for this case.

- **A. Tell the GM.** When a game with players gets a new key, the GM’s page says: “This game has a new key. Old personal links will not accept you. Send everyone a new link.”
- **B. Only document it.** “Back up the whole game folder. After a rebuild, send new links.”
- **C. Let players accept a new key.** A player’s page offers “Trust this GM anyway”. This is the weakest choice, because it is exactly what an impostor would ask for.

**Recommendation.** A, together with B. Not C.

**Discussion, 26 December.** The GM asked whether a password could solve this. The reviewer read the idea as: the GM types a password and the lost key comes back. It can work, with three costs.

- The GM’s key is not the only one. Each seat has its own random key in the same file. If the file loses them, old links fail the seat check as well. So every key would have to be made from the password, which is a redesign of how invitations are made.
- The GM’s public key is in every link. Anyone who holds a link can try passwords at home, as many as they like. A short password would make the game weaker than it is with a random key.
- It is one more thing to remember for years, for a case that should happen once or never.

The plain alternative costs less: back up the game folder, and after a disaster send new links, which takes a few minutes for a small group. The reviewer’s proposal stays A with B, and records “all keys from one recovery phrase” as a later wish if the GM wants it. If the GM meant something else, such as players typing a password to accept a new GM, that is choice C with a password and has the same weakness.

**Your answer:** A warning is enough (GM, 26 December 2026). No password.

## 8. Old copies of other people’s files in players’ browsers

**In plain words.** The public site still runs peer sync. With it, a player’s browser keeps copies of other players’ files in its own hidden storage. Backup to the GM replaces peer sync, and its first rule is that players no longer store each other’s files. The new code does not read the old copies, and it does not delete them either.

**Example.** Bob played three sessions on the public site. His browser holds a copy of Ann’s character sheet. After the update Bob’s page never shows or uses that copy, but it stays in his browser until he clears the site data.

**Where it stands.** Open. Found by the independent review on 26 December 2026. Nothing is lost today, because nothing has been published.

**What to decide.**

- **A. Delete them at the update.** The first time the new app opens, it removes the old copies from that browser. One small change.
- **B. Leave them.** They stay until the person clears the site data.

**Recommendation.** A, but only after everyone’s own files are safe. A player whose device died may today have their only spare copy in another player’s browser, and only the old app can fetch it. So: publish the backup first, let each player sit down once so the GM’s folder has their files, and delete the old copies in the release after that.

**Your answer:** Do as recommended (GM, 26 December 2026). The removal is [built](../app/src/state/oldCopies.ts) and waits behind the switch `removeOldCopies` in [config.js](../app/public/config.js), which is off. Turn it on in the release after the one that publishes the backup, as the [release guide](hosting.md#production-releases) says.

## 9. Backup on a link that cannot check the GM

**In plain words.** New personal links can check that the GM’s page is the real one (item 1). Links made before that cannot: they trust whoever sits on the GM’s place. The backup is on by default and sends a player’s files to “the GM”. On an old link, that is whoever holds the GM’s place.

**Example.** Ann’s old link leaks into a public chat. A stranger with a changed page takes the GM’s place while the real GM is away. Bob, Lee and Ann sit down with their old links. Their pages back up all their files to the stranger, without a question.

**Where it stands.** Open. Found by the independent review on 26 December 2026. The same stranger could already pose as the GM on old links, but until now nothing was sent to them by itself. Every link in players’ hands today is an old one.

**What to decide.**

- **A. Back up only to a GM that proved itself.** On an old link the page says: “To back up your files, ask the GM for a new personal link.” Everything else on the old link works as before. The GM sends new links once.
- **B. Keep it as built.** Old links back up to whoever holds the GM’s place.

**Recommendation.** A. It matches the reason for the checks: someone outside must not get in. The cost is one round of new links, which a game needs anyway to get the GM check.

**Your answer:** A (GM, 26 December 2026). Built: a link that cannot check the GM has no backup, and its **Files & Storage** says what to ask the GM for.
