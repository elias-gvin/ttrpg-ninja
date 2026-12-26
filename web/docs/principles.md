# The GM’s goals and first principles

[Contents](README.md) · 20 December 2026

## The evening we are designing for

The [minimum for a real game](decisions.md#minimum-for-the-gms-games) includes a recording the GM can watch afterwards.

The GM describes a locked room. One player reads the map, another sends a secret, a third checks a character sheet. The GM changes the music, asks for a blind roll and watches everyone’s faces. How many times does someone have to stop playing to operate the software?

**Codex’s proposed measure of success** is the number and duration of those interruptions compared with the GM’s existing setup. The former launcher helped before play. The web table should earn its place during play.

## What the GM wants

These are paraphrases of the GM’s stated priorities, drawn from our conversation and the earlier project notes. They carry different levels of commitment. See the [decision record](decisions.md) for what has been settled.

- **Joining should be easy.** One recurring invitation per player and game. No mandatory account, install or password entry. Returning from a different device should feel familiar.
- **Conversation comes first.** People should hear each other, see reactions, recognize who is speaking, step away for tea and hear the GM’s bell when the break ends.
- **The GM sets the scene.** Show art and diagrams, switch to a screen share, play familiar music and optionally show the track. Each person controls their listening level. OBS should support a composed view and separate outputs.
- **Materials should outlive the app.** The GM wants a portable folder of ordinary files, backup and recovery, external editing and a way to receive copies from players. Players need their own sheets, notes and handouts.
- **Failures must be obvious.** A player should know what they can edit, who can see it, whether it was saved and what to do if it was not.
- **Keep the core small.** Avoid a service the GM has to operate. Preserve flexibility without a plugin ecosystem, duplicate settings or a new file hierarchy for every evening.
- **A brief absence should not end the game.** Local player files and optional logs on permanent seats reduce dependence on a single page.

The existing workflow uses VDO.Ninja, Excalidraw or Draw.io, Discord dice, YouTube Music, Obsidian and OBS. These tools reflect the constraints of earlier games. Check which needs they served before carrying their interaction patterns into the app.

**Browser access.** A new group should be able to run a game with just a browser. Test the core experience with no desktop integrations installed, including on the GM’s machine. Optional tools can automate personal workflows. See [desktop tools and recording](decisions.md#browser-access-and-optional-desktop-tools).

## Principles the GM explicitly values

| Principle | Consequence for design |
| --- | --- |
| Consistency | One place to choose what the table sees and one to choose music. Different sources can share controls without pretending they have identical capabilities. |
| Music works without metadata | Every supported GM setup must have at least one way to share music without track data. An optional integration may add a title and cover. Losing those details must leave the sound and volume controls working. See [music availability](decisions.md#music-availability). |
| Idempotency | Reopening a running table should find the same session. Retrying delivery of a roll should return the same result. A deliberate second roll is a new action. |
| Nothing to guess | Show the audience before sending, ownership before editing and recovery options when a save fails. A disabled action should explain what it needs. |
| Simplicity with room to grow | Start with the smallest behavior that works through join, play, disconnect and return. Every optional feature adds combinations to test. |
| Keep risky features optional | The GM wants [feature flags](technology.md#feature-flags) so a group can continue basic play without experimental infrastructure or editing paths. Availability, permission and personal consent are separate decisions. |

### File ownership and recovery

1. Your files live on your device.
2. Your GM can keep a readable backup.
3. Sending a file gives someone their own independent copy.
4. Switching devices moves your seat. Restore available files separately.
5. The GM owns the campaign folder and is responsible for preserving it.

Show the storage location, audience and recovery choices where the person makes each decision. See the [file decisions](decisions.md#files) and [player guide](../app/guide/pages/files.md).

### When a possibility becomes a requirement

**An architectural possibility alone does not make a feature a requirement.** Before adding a feature to the plan, name the concrete problem it solves for the GM or players and weigh that benefit against the added complexity. Keep promising ideas available for later discussion, as with [offline launch and PWA](decisions.md#link-only-entry--revised-scope).

## Applying first principles

| Question to ask before adding a feature | Practical consequence |
| --- | --- |
| Can a stranger host or join without the GM’s desktop setup? | Keep a browser path. Treat automation as an optional convenience. |
| Does this interrupt the conversation? | Give common actions working defaults. Explain failures at the point of action. |
| Who decides, who keeps a copy and who can see it later? | Declare live and archived audiences separately. Keep player backups outside the GM’s normal file list and agent scope. |
| What survives a closed tab, a repeat click or a second device? | Preserve drafts and identity. Reconcile confirmed actions. Mark uncertainty. |
| What is the simplest useful boundary? | Separate a recurring game from one sitting. Prefer an independent handout over a shared editor until ongoing updates justify it. |
| What evidence shows it worked? | Check the saved file, the recipient’s page and the recording. Write down the reason and the evidence separately. |

These applications synthesize the [original principles](archive/original/PRD.md#L84) and later GM decisions. A previous workaround can identify a problem without specifying the preferred solution. In particular, Draw.io tabs and covering rectangles do not define the board design.

## Principles Codex proposes adding

1. **Separate ownership, availability and authority.** A player owns their character sheet, edits a local file and decides whether the GM can keep a readable backup.
2. **Preserve personal work first.** A local save and a remote acknowledgement are distinct facts. Expose that distinction when it matters.
3. **Limit the effect of a failure.** Losing music should leave conversation intact. Losing contact with the GM should leave a cached sheet usable.
4. **Preserve the intended audience.** A missing recipient must never turn a direct draft into a public message. Unpublished board content stays on the GM’s machine.
5. **Preserve the meaning of an action across retries.** Keep one result for one roll and one entry for one message. Distinguish an interruption, a return and a deliberate End.
6. **Prefer recoverable mistakes.** Keep both conflicting documents. Offer export when storage fails. Warn about gaps instead of displaying a false success.
7. **Check the receiving end.** Compare a published map with the player’s view and the recording. Compare the requested bitrate with real traffic. Explain expected differences such as personal volume, free navigation or restricted audiences.

## Constraints no design can remove

- A new laptop cannot retrieve a sheet if every machine holding a copy is offline. A peer can supply only revisions it received.
- A GM archive cannot recover an event once all holders have discarded it. Turning history off limits recovery by design.
- Direct peer communication can continue only among reachable peers. A participant who reloads may need admission again.
- A published file may already have been copied. Removing someone changes future access and cannot recall previously delivered content.
- A single authoritative writer simplifies conflict handling. Simultaneous editing and external filesystem changes require an explicit conflict policy.

The physical-table analogy helps decide where to draw the line. When the GM steps out, people keep their notebooks, dice and conversation. The next secret map stays behind the GM’s screen.

### Earlier sources

[Original wishes](archive/original/PRD.md#L30) · [Complexity, settings and principles](archive/original/OPEN-QUESTIONS.md#L92) · [File ownership and saving](archive/original/DEV-PLAN.md#L832) · [The GM’s decentralization question](archive/original/DEV-PLAN.md#L1218)
