# Recording & OBS

## Record the full table

1. Tell participants that you plan to record and who will see the recording or log. In **Game settings → Recording & Logs**, choose **Full table → Copy link**.
2. In OBS, add a **Browser** source. Paste the link, set its dimensions to your intended recording size and enable **Control audio via OBS** to mix it there.
3. Start the session. The source waits while the table is idle and then follows the GM's board view. Record a short test with each voice, the music and a board or screen change.
4. Stop the test and play the actual file. Check voices, music level, sync, map edges and names. The OBS source receives media. OBS's recording control writes the video file.

A recording link is sensitive. Use **Reset recording links** if one leaks. A source that shows **This recording link cannot confirm the GM's page** during a session needs a new link from **Game settings**. The automated source has no chat, own microphone or camera, and no effect on the session's expiry timer.

## Build a scene from separate feeds

When the GM [hides the board](board.md), OBS browser sources that include the board and the built-in board recorder show a waiting message. Capturing the GM's window or desktop directly in OBS can still reveal private edits.

Open **Separate streams** for **Board or shared screen**, **Faces**, **Sound only**, **Music only** and individual voices and cameras. Expand **Custom OBS source** to choose tiles, names and audio. Individual links for a particular person are available for the GM and permanent seats.

Select one **Sound only** for voices, music and shared audio, and keep the visual inputs silent. If you mix individual voices, use **Music only** for music and set shared audio deliberately. Keep duplicate sources out of your mix. **Music only** carries no voice. [Diagnose music without voices](troubleshooting.md#obs-has-music-but-no-voices).

## Choose a quality profile

Choose **Default video quality** for OBS. It starts at **Best**. **Match call** follows the table’s video quality. **Balanced** and **Low** reduce bandwidth.

Each video source shows **Default** and the current profile. These links follow changes to the default even while live. To give a source its own profile, pick it beside that source and choose **Copy link**. For example, use **Match call** as the default and **Best** for the GM camera. Paste the new link into OBS to use it. Earlier copies keep their settings. Device limits and network conditions still apply. Audio-only links have no video preset.

**Experimental** — when live stream reconfiguration is available, the GM can change quality for an active video source in the **Live** section. **Restore link settings** hands control back to the link. Requested limits and observed throughput can differ. Compare **Connection statistics** and play back a short recording after changing quality.

## Game log and music timeline

**Save full game log** is on by default and changes apply from the next session. The log timestamps session events, speech intervals including overlap, scene loads, media transitions, rolls and reveals.

- As GM, open `games/<game-id>/logs/` in your workspace folder and choose the `.jsonl` file named for the session start. Each line is a separate JSON event. The `offsetMs` field counts milliseconds from the start of the session. Use a known roll or scene change to align that timeline with the recording.
- As a permanent player, expand the session log status in **Chat** and choose **Export logs** to download the logs saved in your browser.

For music, filter for `type: "music"` and `version: 2`. Read the rows in session order. The common log schema stays at 1.

- `action: "start"`, `"switch"` and `"end"` describe the GM's audio share. A player can stop while the share remains open.
- `action: "observe"` records a change in player state or track details. The state can be `playing`, `paused`, `ended`, `stopped` or `unknown`. A transition from paused to playing on the same item suggests a resume. A missing title or `track: null` alone does not mean the audio stopped.
- `positionMs` is the available position in the track. `offsetMs` is when the GM table received the observation relative to session start. Browser polling and provider delays limit precision.
- `movement: "seek"` means the player signalled a seek. `"jump"` means sampled positions diverged from normal progress. `previousPositionMs` is the last sample when available. `"item"` marks a different media element or player item. None of these proves an automatic repeat. Compare adjacent rows with the recording to identify replays.

[Restore track details](music.md#check-audio-title-and-cover) · [Who can read logs](privacy.md#chat-and-logs)

## Record on each device

**Experimental** — browser recording is off by default. When enabled on the deployment, the GM can open **Record → Request recording** during play. Participants choose **Decline**, **Record on this device** or **Record and send to GM**. Low bandwidth mode allows local recording only. The GM can choose **Also record my board, screen share and music separately**.

1. At the end, choose **Finish recordings and collect last clips**. Let transfers finish before choosing **End request for everyone**.
2. Open **Recordings**, expand the session and choose **Export to folder** where supported. You can also download the manifest and clips individually.
3. After a disconnect, completed clips remain on the device. Recording again requires consent. The interface can send saved clips during the same session if the connection returns.

Browser recording saves separate clips and timestamps. Use an editor to assemble them. OBS is available independently of this experiment.
