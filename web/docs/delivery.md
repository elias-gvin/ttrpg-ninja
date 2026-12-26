# Implementation handoff · web-app-v1

The GM requested seven independent commits after the storage change at `36ccdb9`. The order from the last planning conversation is player archives, speech and scene events, spectators, mobile and Low bandwidth mode, optional file replication, an OBS recording rehearsal, then distributed recording. The UI stays in English. Automatic editing remains outside scope.

## 1. Session archives on permanent seats

With logging enabled, each permanent seat stores received events in this browser’s IndexedDB, scoped to the game and seat. **Chat → Export logs** downloads its available sessions as JSON Lines, including direct messages hidden from live chat. This archive is separate from the seat’s chosen files folder. Clearing site data removes it. Guest, spectator and OBS connections get no archive feed.

A schema 1 line has a session start in milliseconds (`period`), `eventId`, `actor`, ISO `at`, `offsetMs` relative to the session start, `audience` and the event payload. Deduplicate by period and event ID. The GM keeps original blind totals. Seat archives get a placeholder and a later `reveal` with the result. Attachments are referenced, their bytes stay with the GM.

The GM sends the current session’s feed to admitted seats and replays available records on a new connection. While disconnected, a seat with a known logging policy saves the chat it sees. Other participants may have gaps, especially for direct messages and near the end of a session. An exported archive is never fed back into a player’s live chat. Logging off and idle conversation create no log entries.

## 2. Timing and visual changes

Speech events are independent start/stop edges observed from the GM’s actual voice meters. They include the speaker ID and can overlap. Screen sharing and the board have their own on/off events. Music v2 uses `start`, `switch`, `observe` and `end` within the existing record envelope. [The timeline guide](../app/guide/pages/recording.md#game-log-and-music-timeline) describes optional provider observations. Interpret repeats after the session. A successful board load from Files adds a `scene` with its filename. No strokes, raw audio or scene contents are written to the log. Browser interruptions and microphone thresholds affect observed times.

Steps 1–2 passed the unit suite (399 checks), production build and the archive export scenario with local WebRTC. Physical microphone thresholds still need a rehearsal.

## 3. Spectators

Leave the spectator name blank for a generated label. Open the eye count at the top to inspect names. Recording links stay out of this list. Spectators use a text-only composer with **Spectators only** and **Spectators and GM**. The GM can select **Spectators**. Players cannot address that group. The GM browser relays the messages and keeps this session’s commentary in memory for reconnecting spectators. A GM reload can lose this history.

Spectator commentary is excluded from the permanent seat feeds. A separate setting under Game log allows the GM to retain all spectator commentary locally, including remarks hidden in the GM’s live chat. This defaults off and is disclosed at the composer. It requires session logging.

## 4. Phone and Low bandwidth mode

The join screen and **My settings → This device** offer Low bandwidth mode to players, guests and spectators on any device. The top bar shows it while active or in a compact touch layout. The initial setting uses the saved browser preference first, then an explicit invitation hint, then the small touch screen default (up to 700 px wide or 480 px high). Resize and rotation affect only the layout. Low bandwidth mode omits camera capture at entry, renegotiates audio-only subscriptions, stops camera publication and makes music and screen streams opt-in. The board remains available, including its scene assets. Disabling the mode never starts the local camera by itself. A compact phone view shows voices, a people toggle and recent public chat. Mute stays accessible in panels. Explicit copies show their size before download.

Verified initial audio-only and renegotiated SDK requests, a late video track, explicit copy approval and a 390×844 simulated phone joining without a GM. Actual data savings and audio interruptions on changing network mode need device measurements.

## 5. Optional P2P file sync

By default the GM stores copies for others and permanent players sync their own files. Both switches remain independent and saved choices take precedence. On phones only personal backup and recovery are available. Low bandwidth mode pauses automatic exchange, with a manual one-minute exception. Send a copy works independently.

With the owner online, peers check for changes every 15 seconds. Only the first 100 eligible notes, images and PDFs within the sharing size limits are considered. No settings, links, game state, music, logs or recordings. Each participating host stores up to 100 MB per owner in separate browser storage. The UI lists copies only for their owner. A trusted host with access to the browser data can read the bytes.

Every transfer is checked against its SHA-256 digest. Only the last agreed version can be updated. On another device, enable personal backup with the same seat and choose Restore while a host is online. Different versions stay separate. Restore never replaces a local file. Deleting a local file or disabling sync does not erase existing replicas. This first version has no automatic merge, deletion propagation or remote cleanup. Browser storage can be evicted. Keep an independent backup.

Verified with two local WebRTC peers without a GM, including byte-for-byte recovery and isolation from the host's Files. Unit tests cover conflicting versions, Low bandwidth mode, lost blocks and corrupted transfers.

## 6. OBS rehearsal

The test uses the real Recorder, Stage and Excalidraw viewer with synthetic Room events, two moving canvas feeds and four distinct audio tones. It does not open a real game or request camera, mic or desktop access.

1. Run `npm run dev` from `web/app`. In a temporary OBS scene add a Browser Source at `http://127.0.0.1:5173/test/recording.html`, 1280×720. Enable **Control audio via OBS**. Disable desktop and microphone capture.
2. Record a fresh load for 30 seconds. Expect the board with both cameras, a screen share at 10 seconds, both faces at 16 seconds and the board at 20 seconds. The optional query `?show=person` or `?show=music` isolates a source without switching scenes.
3. Stop recording. Run `node test/verify-recording.mjs /path/to/recording.mkv` with FFmpeg installed. This checks the recorded frames and tests the mix for GM, player, music and screen tones.

Verified with OBS Studio 33.0.3 Flatpak, H.264 and stereo AAC at 1280×720, 30 fps. A finalized 30.4-second MKV passed the four-source check. Hardware accelerated Browser Source failed on the headless virtual display. Software browser rendering worked in the temporary profile. The test bypasses internet signalling, hardware capture and real room acoustics. A full-length group session remains on the [playtest checklist](playtest.ru.md).

## 7. Distributed recording

**Record → Request recording** is available to the GM during play. The request starts no recorder. Each permanent seat can decline, record locally or record and send. The GM sees each response. Guests, spectators and OBS pages cannot participate. The local recording indicator opens the stop controls. Low bandwidth mode disables uploads. Enabling uploads again takes an explicit action.

Each browser records its own outgoing camera and microphone together, respecting mute and device changes. The GM can also opt into separate screen, music and board clips. The board capture samples the Excalidraw drawing canvas at 5 fps, omitting controls and cursor overlays. Tracks use MediaRecorder and live in per-game, per-seat IndexedDB, separate from documents and replicas. There is no automatic editing.

- Use **Finish recordings and collect last clips** first. This stops local recorders and lets previously authorized uploads finish. Keep the table open until transfers finish. **End request for everyone** or ending play stops the exchange immediately. Incomplete uploads stay local. A missing GM connection or missed heartbeats for 15 seconds stop capture on affected seats. Rejoining requires a new recording choice.
- The receiver requests and verifies blocks and acknowledges only after storage succeeds. Transfers retry while the request is live. A new request in the same play session permits a manual resend of unsent personal clips. This includes local-only clips if explicitly selected via **Send all**. No permission survives a reload.
- Each clip is an independent WebM or MP4, normally about 15 seconds. The current clip may be lost if the tab crashes. Browser scheduling can introduce gaps. The first implementation caps each clip at 12 MB and all saved clips for one seat in one game at 4 GB. The browser may run out of space earlier, particularly on the collecting GM's device. Export regularly. Clearing site data deletes local recordings.
- Open **Recordings**, expand a session, and use **Export to folder** where supported. Individual downloads and a JSON manifest also work without directory access. The manifest includes source and seat IDs, local capture time, approximate session offsets, gap estimates, durations and SHA-256 digests. Offset uses the first GM invitation timestamp and can be off by network delay or clock drift. Use a common audio cue for precise alignment.

Verified two independently playable audio/video clips sent to the GM over a local WebRTC data channel, including the last partial segment, and a second seat declining. Also verified GM board capture and folder export with matching manifest byte counts. All media were synthetic. Physical microphones, real phones, long recordings, storage exhaustion and lossy networks still need a [group rehearsal](playtest.ru.md).
