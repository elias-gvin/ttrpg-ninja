# TTRPG.Ninja documentation

Start with the [glossary and access matrix](glossary.md) for the distinction between a game, a table, a session and a seat. The [wish register](wishes.md) records intent, including ideas that were replaced or deferred. A wish marked **Keep** can still need implementation.

## Current work

The [architecture review of e47728a](review-e47728a.md) covers guest admission, note saving, recovery and the remaining risks in game settings and session timing.

The [support backlog](wishes.md#documentation-and-support) includes the approved public guide (E07) and its agent-readable formats (E09). Agent diagnostics and reporting (E08) remain open. The documentation MCP server (E10) and Ask AI (E11) are deferred.

[Stabilization on develop](stabilization.ru.md) follows the [review of 25f4201](review-25f4201.ru.md). It covers board recovery, delivery to slow viewers, file restoration, protocol compatibility and the separation of call and chat logic. Check the [release guide](hosting.md) before assuming a change is on either public site.

Peer sync is gone. [Backup to the GM](wishes.md#file-backup-from-peer-sync-to-backup-to-the-gm) (F17) replaced it on 26 December 2026, together with export of all files (F16) and Accept or Reject for a sent file (F19). Two-way sync between a player’s devices (F18) and a cloud drive as storage (F15) are parked.

[Decisions to review](open-decisions.md) explains seven GM decisions that the review found weak or unfinished, each with an example and a place for the answer.

The [review of c906c03](review-c906c03.md) covers the whole repository. It keeps the first findings, the correction against the GM's recorded decisions and the fixes made on `fix/review-c906c03`.

The [20 December playtest](feedback-2026-12-20.ru.md) records the bugs and the twelve changes sent for testing. Interface scaling **U24** is deferred. Full board co-editing **G24** is parked. Matching Excalidraw to the local app theme **U30** is approved for implementation. See [the register](wishes.md#playtest-on-20-december-2026).

## Where to look

| Question | Read |
| --- | --- |
| What matters during a game? | [Principles](principles.md) and [GM decisions with reasons](decisions.md) |
| What did players and the GM ask for? | [All wishes](wishes.md) and original feedback from [19 December](feedback-2026-12-19.ru.md) and [20 December](feedback-2026-12-20.ru.md) |
| What works without the GM? | [Decentralization and file ownership](decentralization.md) and [recovery scenarios](rehearsal.md) |
| How do calls and recording work? | [VDO.Ninja and quality choices](media.ru.md), [optional SFU](relay.md) and [feature flags](technology.md#feature-flags) |
| How do I develop and verify a change? | [App guide](../app/README.md), [technical choices](technology.md), [playtest checklist](playtest.ru.md) and [releases](hosting.md) |
| Why did the design change? | [Original requirements and history](archive/README.md), [first delivery](delivery.md), [follow-up tasks](round-two.md) and [earlier review](review-0aabb43.md) |

## Working across agents

Keep the interface, warnings and accessibility labels in English on all devices (U19). Discussion and playtest notes can be in Russian.

Use the latest explicit GM decision for a subject. Preserve the earlier wish, its ID and its rationale when replacing it. Distinguish user feedback, proposals, accepted decisions and verified behavior. Record the revision, checks and remaining limitations with each handoff. Keep invitations, private presets and real session data out of examples.

The [previous guide](archive/guide-2026-12-20.md) preserves the earlier implementation checkpoints. The desktop launcher has been retired from this repository. Its [requirements and decisions](archive/launcher/PRD.md#L511) remain available for reference.
