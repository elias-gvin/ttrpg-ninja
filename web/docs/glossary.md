# Glossary and entity categories

[Guide](README.md) · [Wishes](wishes.md) · [Technical vocabulary](technology.md)

This is the product vocabulary for the target design. A row does not imply a class, database table or new UI. Use the same names in discussions, tests and labels. Where code still combines concepts, describe the difference explicitly.

## The world of one game

```text
GM workspace
  └─ game × many
       ├─ recurring table → zero or one active session → events
       ├─ permanent seats → per-game profiles and personal collections
       ├─ invitations → access to a seat, guest role, audience or output
       └─ preparation → published scene or independent handout

device → browser profile → open page → connection to a table
                       └─ local preferences, files, pending deliveries
```

These arrows describe relationships. In particular, the GM workspace does not need to hold the bytes of a player’s collection.

## Identity and access

| Term | Meaning and boundary |
| --- | --- |
| Person / participant | A human / someone currently present. One person may play in many games without a global account. |
| Seat / permanent player | Continuing membership in one game / the person occupying it. One active participant per seat. Their files and profile can outlive a session. |
| GM | Game master. Controls membership, game policy, Start, End, published visuals, music and reveals. Also participates and owns personal files. Uses the workspace for GM access. |
| Character / sheet | Fictional identity managed by the player / an ordinary file. A seat can represent several characters without dedicated records. |
| Guest | Temporary player through a shared invitation. Participates during play, has no permanent personal collection at this table. |
| Spectator | Human audience member with an optional display name. Has public content and restricted chat. Visible in the spectator list. |
| Recorder / OBS output | Automated consumer of selected media. Has no player role, chat or archive. Its presence does not keep a session alive. |
| Profile | Display name and avatar in this game. A display name alone never proves identity. |
| Invitation / key | A link granting a particular kind of access / the credential it carries. A personal link may also unlock available seat files. Treat the entire URL as sensitive. |
| Roster / presence | Membership and roles known here / which participants are reachable now. Away still counts as connected. |
| Leave / Kick | A person disconnects voluntarily / GM disconnects them. Both allow authorized re-entry. |
| Remove / replace / reset | Retire one seat and its invitation / change a key while preserving membership / renew all game links. Revocation affects future access. |
| Takeover / companion | Move active participation to another device / use a second UI simultaneously. The latter is deferred. GM browser tab takeover is a separate guard. |

## Time, state and settings

| Term | Scope and lifetime |
| --- | --- |
| Workspace | GM-selected folder across games. Changing it changes the game list. Includes credentials and private preparation. |
| Game | Recurring campaign with seats, policy and preparation. A game survives an empty table. |
| Table | Meeting place for the game. Regulars can gather before, during and after play. |
| Session | One period of actual play, normally Start to End. Has a technical identity, timer and event boundaries. No settings or duplicate preparation tree. |
| Idle / active / checking | No session / play underway / this page has yet to learn which. GM presence is independent. |
| Room / connection | Technical rendezvous for peers / a temporary communication path. Losing one connection need not end play. |
| Device | Shorthand for a particular browser profile on a machine. Owns camera, mic, speakers, personal mix, scale, layout and default appearance. |
| Me in this game | Seat-specific name, avatar and materials. The same browser may be used for several games. |
| Game policy | Shared settings including links, call quality, logging and optional enforced theme. A theme override should leave the personal preference intact. |
| Workspace settings | GM-wide choices such as the active folder. Together with device, Me in this game and game policy these form the four settings scopes. |
| Deployment / feature flag | One published build or installation / availability of an optional capability there. A flag sits outside the four user settings scopes. See [proposed rollout rules](technology.md#feature-flags). |
| Link options | Initial choices for a particular visit or output. They cannot grant permissions. Per-link video quality is proposed under U14. |
| Resume / Start fresh | Continue the same session and time line / create a new session boundary. Reloading a page alone means neither. |

## Content and storage

| Term | Meaning |
| --- | --- |
| Owner / author / host | Controls sharing / edits the document / stores bytes. Hosting another seat’s replica grants no ordinary browsing rights. |
| Collection / working copy | A seat’s files for this game / the editable version available here. A missing folder must not imply deletion. |
| Handout / Send a copy | Material given to someone / the action creating an independent document. Future edits do not propagate. |
| Attachment / outbox | Media associated with live chat / pending independent copies retained by the sending device. Chat has no offline delivery queue. |
| Revision / snapshot | A version of a file / a retained local recovery point. Neither requires Git. |
| Replica / synchronization | An additional copy maintained for the same owner / the process of exchanging revisions. Hosting and syncing one’s own files are independent choices. |
| Saved / queued / delivered / replicated | Local write confirmed / waiting on this device / recipient confirmed receipt / a volunteer confirmed a revision. Each claim needs its own evidence. |
| Conflict / unavailable | Divergent edits / no reachable copy right now. Preserve work and distinguish both from an empty collection. |
| Live history / archive | Audience-filtered catch-up during play / optional persistent event record for analysis. Archive access may be broader than live visibility. |

## Communication, visuals and recording

| Term | Meaning |
| --- | --- |
| Public / Direct / Private | Everyone eligible for chat / explicitly addressed with disclosed GM and archive access / reserved for content the GM cannot access. Do not label ordinary DMs Private. |
| Public roll / blind roll / secret GM roll | /r shows all results. /br leaves only GM able to see the result. A GM’s own /br is a secret roll. Everyone sees the occurrence. |
| Reveal | GM publishes an existing result. Preserve the same roll ID and both timestamps. Never reroll during recovery. |
| Event / divider | A time-stamped action or state change / a visible Start or End marker in continuing chat. |
| Stage / layout | Central visual area / personal arrangement of faces and the visual. Speaker big is one such arrangement. |
| Board / scene / viewport | Shared Excalidraw surface / drawing and assets / the area someone is looking at. Panning away from a secret does not hide it. |
| Grid / snapping / annotation | Visible reference lines on the shared drawing / local alignment aid / proposed limited player mark on a published scene. |
| Follow / Back to GM | Track the GM viewport / resume after personal exploration. Recorder follows the GM automatically. |
| Screen share | A captured tab, window or display. Distinct from native board rendering and tab audio for music. |
| Stream / track / mix | A live media source / a video or audio component / audio combined for a listener or output. A source URL does not itself write a file. |
| OBS scene / recording | Composition of OBS sources / saved audio and video. An OBS scene is unrelated to an Excalidraw scene. |
| Speaking interval / speaker highlight | A time range tied to a voice / live visual feedback. Simultaneous speech matters even when one face stays large. |
| Publisher / subscriber | A device sending a source / a device requesting it. One participant can do both, with a different budget in each direction. |
| Capture / bitrate cap / measured bitrate | Media obtained from a device / upper bound requested of a sender / observed bits per second. An output link cannot guarantee resolution or throughput. |
| Mesh / TURN / SFU | Peer connections between participants / relay for a peer connection / Selective Forwarding Unit that distributes a publication to multiple receivers. [SFU support is planned](media.ru.md). |
| Monitoring | Local playback of the outgoing signal. Each listener still has independent volume and network conditions. |
| Distributed recording | Consensual capture on participants’ own devices with optional collection of clips. Independent of OBS and ordinary file replication. Editing and alignment belong to external tools. |
| Launcher preset / quality preset | Desktop app and page setup / choices about media quality. Neither is a session’s own settings folder. |

## Access at a glance

Target from [the decisions](decisions.md). Published content includes only material deliberately offered to that audience.

| Role | Idle table | Active chat | Personal files | Full log if enabled |
| --- | --- | --- | --- | --- |
| GM | Yes | Public, addressed, spectator channel and permitted DMs | Own | Yes |
| Permanent player | Yes | Public and addressed. Cannot target spectators | Own | Yes, except unrevealed results |
| Guest | Wait | Public and addressed | No seat storage | No |
| Spectator | Wait | Reads public, writes to spectators with or without GM | No seat storage | No |
| Recorder | Standby | None | None | No |
