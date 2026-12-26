# TTRPG.Ninja · web app

See the [current handoff](guide-2026-12-20.md) for recent decisions and
[delivery notes](../delivery.md) for verification and known limits.
The [original requirements](original/PRD.md), [v1 scope](original/V1-SCOPE.md) and
[development diary](original/DEV-PLAN.md) preserve earlier milestones.

## Deployment configuration

Edit [public/config.js](https://github.com/elias-gvin/ttrpg-ninja/blob/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/web/app/public/config.js) before building or the deployed `config.js` after building.
Serve this small same-origin script with revalidation. It is public. Never put secrets in it.
Reload between games to apply changes. See [flag scope](../technology.md#feature-flags).
Browser recording is off by default. To enable it, set `features.browserRecording` to
`true` and reload participating pages. Older deployments must replace the retired
`distributedRecording` key to keep offering capture. Each participant still chooses
whether to record and share clips. OBS links and the game log work independently.

Disabling peer sync or browser recording prevents new work and hides the controls.
Re-enable on the same origin to access retained data. Finish and export clips before disabling.
Manual file copies still work with peer sync disabled.

| Optional setting | What becomes available |
| --- | --- |
| `features.browserRecording` | Local recording, per-source clip quality, export and optional clip transfer to the GM |
| `features.boardAnnotations` | Temporary shared marks with GM approval on the current board |
| `features.adaptiveBitrate` | Device upload budget and GM priority for calls or OBS |
| `features.liveStreamReconfiguration` | Confirm a quality change for one active OBS source |
| `features.sfu` and both `sfu` endpoints | [Optional GM camera relay](../relay.md) with separate publication and viewing choices |

The [second round](../round-two.md) lists the controls, measured results and remaining checks.

## Run it

See [dependency installation and verification](../../app/DEPENDENCIES.md) for the clean install defaults.

    npm ci
    npm run dev            # http://127.0.0.1:5173

The page without a link is the **GM's side**. It asks for a storage folder once, then
shows Game settings. Create a game, add players and copy each player's personal link.
Choose **Join table** for a call before play, or **Start session** to begin immediately.
Players open their links in a modern browser. No companion app is required.

The GM's side needs Chromium, Chrome or Edge (it saves files into a folder; Firefox and
Safari cannot). Camera and microphone work only on `localhost`/`127.0.0.1` or over HTTPS.

## What is stored where

The storage folder (chosen by the GM, changeable in Game settings):

    table.json                  format version, app version, GM name
    games/<game-id>/game.json   room credentials, invitation keys, signing keys and seat rules
    games/<game-id>/logs/<start time>.jsonl   one log per session (see below)
    games/<game-id>/board.excalidraw   the game's board (N10), a normal Excalidraw file
    games/<game-id>/files/gm/          the GM's own files and notes (N11)
    games/<game-id>/files/<player-id>/ previous seat files, read only during import
    games/<game-id>/removed-files/<person>/<time> <name>   files deleted in the app (moved, not erased)
    removed/<game-id>-<time>/   games removed with "Remove game" (moved, not erased)

The folder holds room secrets and link keys: keep it private. A folder written by a
newer version of the app opens read-only. The browser tells a page only the folder's
name, not its full path, so that is all Game settings can show.

In the browser (per browser, not in the folder): which folder was chosen, device and
volume choices, the name typed for each link, verified public seat rules and recent session timing.
Keep both the workspace and personal invitation URLs private. The workspace holds
the authority to issue invitations. A personal URL grants access as that seat.

## Who is let in

Ways in, besides the GM's own page:

- **Player link** carries a single seat’s ID, key and signed invitation.
- **Guest player link**: one per game, shared. Guests are shown as "Name (Guest)".
- **Spectator link** is shared. Spectators appear on the list and may send text to
  spectators or to spectators and the GM. They publish no camera or microphone.
- **Recording links (OBS)** are made in Game settings → Streaming and recording from a few
  choices (what it shows, names on tiles, sound), all with one shared key of their own
  (guest link `rec`). Underneath they are spectator links plus `rec=1` and the choices.
  The page (`src/ui/Recorder.tsx`) has no join screen and no buttons, joins by itself,
  and after "End session" waits for the next one. The GM's page knows it by its key and
  marks it `rec: true` on the roster: nobody shows it or counts it as a spectator, it gets
  no chat, and every sending page applies the game's recording quality. The source
  choices determine its subscriptions via `recWant` in `src/protocol/link.ts` (Room option `want`).
  Sound only requests no camera video. One person requests that participant's camera
  and microphone for playback or speaker detection. A failed join is retried after 5, 10, 20,
  40, then every 60 seconds.
  The Board or shared screen and Faces presets are silent. Use Sound only for the full mix,
  or combine per-person sources with Music only for separate audio. The latter excludes
  shared screen sound. Existing URLs retain their original sound flag. A custom visual
  source with sound enabled includes the full mix. Do not mix it twice.

## Table and session

The table belongs to a game. It can stay connected through successive sessions.

| State | Participants | Available actions |
| --- | --- | --- |
| Checking session | Joining or recovering | Wait for the GM or verified permanent players to confirm the current state. |
| Session not started | GM and permanent seats | Voice, video, text, dice, personal files and Send a copy. The timer and log are off. |
| Active session | Also admitted guests, spectators and OBS | The GM can show the board, share a screen, play music and end the session. |

A regular can open a fresh personal invitation at an empty table, even on a first
visit without the GM. Re-copy personal links from Game settings after upgrading.
Older personal links still work with the GM present. Other regulars verify the
GM's signed invitation and a connection challenge. No player receives another
player's invitation secret from the app. A signed replacement or removal overrides
older invites once received. Disconnected groups can temporarily disagree.

When present, the GM checks each link and issues a roster. **Disconnect from table**
ends one connection. That person can rejoin. **Replace link** changes one invitation.
Guests, spectators and OBS wait for an active session and GM admission before
subscribing to table media. A waiting guest's outgoing tracks carry silence and black
frames. **End session** stops presentation, music, the timer and the session log.
Regulars and the GM stay connected. Guests and spectators leave. OBS waits for the
next Start. **Leave table** disconnects the GM from an idle table.

Regulars may keep playing during a GM outage. The initial timeout warns after 25
minutes and ends play after 30. A separate two-minute grace period begins when the
last GM or regular disconnects. Temporary viewers and guests cannot extend it.
If all tabs close, the next page checks elapsed time. A GM heartbeat older than
two minutes needs a returning permanent seat with the same active session ID
within eight seconds. An idle GM tab reconnects on reload in that tab. Active
recovery uses the same browser profile. These are local observations. A network
partition can delay or prevent recovery.

There is no password to type. Every link carries a hidden room secret (`pass`), from
which the room's address on the signalling server is derived. **Reset all links** makes a
new secret and new keys for everyone; during a game it ends the session first. This is
way to move future play to fresh room credentials. These admission checks are
for a trusted group. Anyone holding room credentials can use a modified client.
To retire a shared guest invitation, replace that link too.

The name a player types on the join screen wins over the name the GM gave them, and is
saved back into the game.

## Chat, dice and the log

With the GM online, that page rolls the dice, routes messages to their audience and
writes the session log if enabled. In the GM's absence, regulars send text and
public rolls directly to each other. The sender rolls once. Direct messages go
only to the recipient. Blind rolls and chat attachments need the GM. Send a copy
still works between regulars.

Start and End insert timestamped dividers. Each connected page keeps its own
visible scrollback. New arrivals during play receive eligible history from this
Start only. New idle arrivals start with an empty chat. When the GM returns,
regulars can contribute missing public text and public rolls from the current
session. Direct messages exchanged without the GM stay outside the GM archive.
There is no permanent peer archive or guaranteed replay after all pages close.

- Switching between Chat, Files and Settings keeps the unsent text, its recipient
  and any file awaiting confirmation in this tab. Leaving the table or reloading
  clears the draft. Changing panels never sends it.
- During play, current pages acknowledge received chat batches. A missed batch
  or receipt triggers a retry to the same connection with the same message IDs
  and dice results. After five seconds the sending page shows a delay. A receipt
  confirms the receiving page processed a packet. It says nothing about whether
  someone read it or saved it. Older protocol 9 pages keep their existing behavior.
- If a player sends a message or roll to the GM and no response arrives, the
  player sees a warning after about five seconds. Check with the GM before
  rolling again. The app never automatically repeats a roll command.
- `/r 2d6+1` rolls for everyone (notation of `@dice-roller/rpg-dice-roller`: `4d6kh3`,
  `3d6!`, `4dF`, `(2d6+3)*2`). The page making the roll loads the library on demand.
- `/br d20` is a blind roll: only the GM sees the result, and can reveal it. On the GM's
  page it is a secret roll: the others see only "rolled in secret".
- A roll never follows "To" (GM, 2026-12-17): `/r` is seen by everyone, `/br` in result by the
  GM alone; the input says so while a roll is being typed.
- 📎 (or pasting, or dragging a file onto the chat panel) sends a picture: PNG, JPEG, WebP or GIF. Stills are shrunk to 1600 px in
  the sender's browser; a GIF goes as it is, up to 3.2 MB. The message carries a small
  preview; the full picture is kept by the GM's page as a file in `games/<id>/media/` and
  is fetched in pieces when someone opens it. A picture the GM's page no longer has (a
  reload with the log off) is answered with `gone` ("This picture is no longer available");
  a fetch that hears nothing for 20 s fails and can be tried again.
- Any other file up to 3.2 MB (N4) goes the same way (`sayFile`, `file` on `say` and on the
  chat item: name made safe and at most 120 characters, type, size). It is shown as a chip
  "📄 name · size" with a Download button: the click fetches its pieces, then the page hands
  it to the browser as a download (always as `application/octet-stream`). The page never
  shows or opens it, and holds it only as plain bytes, with no object URL. The GM's page keeps
  it as `media/<id>.<ext>.bin` (`<id>.bin` without a plain extension), only when the log is on.
  A pasted file that is not a picture asks "Send name · size?" first; a pasted picture, the
  paperclip and a drop send at once.
- Memory: with the log on, the GM's page keeps no chat picture or file in memory once it is
  saved, and reads it back from the folder when someone asks for it (or the GM opens it). A
  player's page lets go of what it sent once the message comes back from the GM, and of a
  file once it is handed over as a download.
- Web addresses (http and https) in messages are links that open in a new tab
  (`rel="noopener noreferrer nofollow"`; `src/ui/links.ts`), built as React elements, never
  as HTML. Trailing punctuation stays outside the link. No previews. No link for an address
  with a user name or password, nor in a message with direction-changing characters.
- Direct messages keep their recipient if that person disconnects. Send is blocked until
  they return or the author explicitly changes the recipient. Rolls retain their own audience.
  New games show DMs in the GM’s live chat by default. Existing games keep their setting.
  A message is included in GM chat only when both sides agreed at send time. Changing the
  setting does not expose older messages. The GM log includes routed DMs even with live display off.
- The initial chat view renders the latest 300 entries. Earlier messages can be opened above
  them. Reveal and late joins use the full available session history. With logs off the GM
  holds that history and its attachments in memory while the page is open.
  A congested connection pauses catch-up for that one recipient. A disconnected
  or removed participant stops receiving batches.
- A failed log write keeps the pending lines in the GM tab and shows a retry action.
  Keep the tab open and restore folder access before switching workspaces or closing it.
- Spectators read the chat and cannot write.

The log is JSON Lines, one object per line with `at` and `type`: `start`, `resume`, `end`,
`join`, `leave`, `rename`, `remove`, `share`, `chat` (the whole message, hidden results
included; for a picture its preview and file name, for a file its name and file name) and `reveal`. The folder therefore holds private messages: one more reason to keep it private.

The GM chooses **Save full game log** for each game. The choice at Start holds for
that session, including after reload. With logging off, chat history and attachments
depend on open pages. The GM browser keeps a session marker in localStorage
(`table.gm.live`). A reload can lose attachments, direct messages and unrevealed
rolls that were only on that page.

On resume the GM sees a reminder that history may be incomplete. Where available,
`resume.lastSeen` records the previous GM heartbeat in Unix milliseconds. The
interval up to the resume event is a possible gap. A `chat` event with
`recovered: true` came from another seat during catch-up. Use `item.at` for
the original time and the log line's `at` for when the GM received it.

## Screen share, the board, layout, settings

What the players see in the middle is the GM's choice in one menu (the button with the
screen-and-arrow icon in the bottom bar, `data-act=show-menu`, menu `data-menu=show`):
**Board**, **Share screen** or **Nothing** (item 73: the board or a screen share, never
both; pictures go onto the board). Only the GM shares. The screen share goes out as a second stream named after the GM's stream with `_screen` at the end,
through its own SDK object (the SDK sends one stream per object). The GM's roster message
says whether a share is on; a page fetches the screen stream only while it says so, so a
late joiner gets it at once and a missed "stop" heals by itself. The log gets a `share`
line for start and stop (and a `rename` line when a player changes their name).

**Board files.** Use **Open** or **Save as** on the board, or Ctrl/Cmd+O and Ctrl/Cmd+S.
Both start in the current game’s GM files. **Replace board** changes the scene for everyone.
Save a named copy first if needed. The working board autosaves separately. You can also import
an external .excalidraw file or download a copy. Grid settings and the published scene colors
are shared. Different aspect ratios can expose more of the drawing around the edges.
Keep unrevealed material off the published board.

With the annotation flag enabled, the GM can turn on **Annotations → Allow annotations**.
Permanent players may add pins, arrows and short pen strokes, edit their own labels and
remove their marks. The GM can clear the layer. The marks appear in the rendered view
and board recording. Turning the feature off or closing or replacing the board clears them.
Saved scene files exclude these temporary marks.

**The board (N10)** is Excalidraw (`@excalidraw/excalidraw`, MIT), in `src/ui/Board.tsx`,
loaded only when a board is shown (`BoardSlot.tsx` imports it lazily: about 1.1 MB of
script, 370 kB compressed, plus its CSS and fonts; the table itself does not grow by
it). Its fonts are served from this site (`excalidraw-assets/`, copied by `vite.config.ts`),
not from Excalidraw's CDN; only the Chinese, Japanese and Korean font is left out. The
roster says `board: true` while it is shown. The GM's page draws; everyone else (players,
spectators, the recording link) sees it in view mode. Pages that show it send `bget` to the
GM's page, which answers with the whole scene and from then on sends only the elements
whose version changed (150 ms after the GM stops for a moment), and each picture on the
board once per page; everything as JSON text cut into `board` pieces like chat pictures,
made only when its turn in one queue comes, waiting while the data channel holds over 1 MB
(`Room.buffered`), at most one whole copy per page every 5 s
(`src/state/board.ts`: `BoardHost` on the GM's page, `BoardClient` elsewhere, pure and
unit-tested). The GM's view goes out as `bview` (the centre and the visible width and height
in board units, 200 ms after it stops moving); each page fits that part into its own space.
A person who moves the view themselves stops following and gets "Follow the GM"
(`data-act=board-follow`); the recording link always follows. The GM's page saves the board
as `games/<id>/board.excalidraw` a second after the last change and when it is closed,
**whatever "Save full game log" says** (the board is game content, not the session log),
and opens it from there; a saved board that cannot be read is copied aside as
`board.unreadable-<time>.excalidraw` and never written over. `Stage` draws the board through
a portal into one element that only moves between layouts, so Excalidraw is not made anew
when the layout changes. A board that was shown stays shown after a reload of the GM's page
(`table.gm.live` remembers it). Pictures dropped or pasted onto the board work as in
Excalidraw; one over 3.2 MB, or not PNG/JPEG/WebP/GIF, is not sent, nor are web embeds,
and a board too large to send is not counted as sent (the GM's board says each of these).
Elements are checked one by one: one that is not taken is dropped alone. The log gets `board` lines for on and off.

Grid visibility, spacing and major lines travel with the shared scene, including
grid-only changes and late joins. Older viewers may ignore the grid fields.

`src/ui/layout.ts` works out the layout from the free space: a grid of faces that always
fits, and with a share the share in the middle and the faces in a strip at the side or
on top, whichever leaves the share larger. Settings can force "side", "top" or "grid".
"Speaker big" (N6) shows one person big and the others in the strip while nothing is shared
(with a share it is Auto): `src/ui/speaker.ts` (`nextSpeaker`, a pure function, and the hook
`useSpeaker`) picks the person from `Voices` (only after 1.5 s of speaking without a break,
never this page's own person, the GM first), and `Stage` places every tile in one parent by
boxes from `place()` in `layout.ts`, so a tile that moves keeps its video and sound going.

The ⚙ in the side rail opens the settings in the same panel as the chat. Groups: "you in
this game" (name and picture; the GM's are the same two as in Game settings) and "this
device" (microphone with level, sensitivity and voice cleanup; camera; speakers; layout;
theme, own accent colour). The theme belongs to the device; the GM can set one for everyone
in Game settings, which travels in the roster and greys out each person's own switch.
"Custom" (N7) is a base (dark or light, sent as the plain `theme`, so an older page still
gets the base) plus `custom: { accent, tint }` in the roster (`themeCustom` in the game
file), each exactly `#rrggbb` or dropped by `parse()`. `src/ui/colors.ts` works the colours
out against the base's values (`BASES`, kept equal to `styles.css` by a unit test): text
colours always come from the base; the tint is mixed into the surfaces only as far as text
and dim text keep 4.5:1 and faint text 3:1 on every surface with words; an accent that would
not read as words at 4.5:1 on the page, panels, raised parts, tiles, hover and the warning
and error banners is moved towards the base's text colour; words on accent-coloured
buttons are black or white. A person's own accent goes through the same check, and the
GM's theme (any of the three) overrides it while it is set. `ui/theme.ts` sets the results
as inline CSS variables on `<html>` (`data-theme-custom` = `custom` or `accent`).

**Report a problem** includes a description, app and protocol versions, role, browser
and time. Copy or save the text locally. Operators may set `feedback.url` to an HTTPS
issue page and `feedback.email` to a contact address in [config.js](https://github.com/elias-gvin/ttrpg-ninja/blob/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/web/app/public/config.js).
Both start empty. Users can paste, drop or pick up to four PNG, JPEG or WebP screenshots
(up to 10 MiB each), preview and save them. Review for private information and attach
images manually in the issue tracker or mail program. The app never uploads them.

Game settings has a section "Being tried": switches of the game for things not decided yet.
The first is "Big pictures when the camera is off" (it travels in the roster, like the theme).

**Call Quality → Video quality** (Auto / Low / Balanced / High) travels in the roster
too. Every sending page caps what it sends **per viewer** (`src/rtc/quality.ts` has the
numbers): the SDK's own bitrate option applies one value to every viewer, so `room.ts`
sets `maxBitrate` and `maxFramerate` on each connection's video sender itself, found
through `sdk.connections`, every two seconds (so new connections get theirs) and only
where the value differs. Auto divides 2500 kbps by the number of counted connections
and limits each camera copy to 250–800 kbps. Screen shares have separate caps.

**Audio quality** follows the same live GM settings for microphones and screen audio,
including the sound sent to OBS. Auto restores the browser's original encoding settings.
Voice limits each audio copy to 24 kbps and High fidelity allows up to 96 kbps.
Changing this setting leaves local microphone processing and the separate stereo music
stream unchanged. The actual bitrate depends on the browser and the connection.

**Options…** beside an invitation or video recording link makes a configured copy.
A per-connection receive limit can reduce the video requested. An OBS link can
pin **Best** or **Same as the call**. Copying a
profile leaves current connections and other links alone. Access still comes from
the original invitation.

**Best / Same as the call** under Record everything controls **links following the game
default**, including already connected ones. Best is the default. It caps each
recording video sender at 2500 kbps and 30 fps and excludes those connections from Auto.
Same as the call applies the call limits and counts recording connections in Auto.
Changing it updates live video caps without replacing URLs or commanding OBS to stop.
It leaves previously recorded footage, audio settings, board data and local recording
settings alone. Actual quality depends on the device and network. See the
[comparison with VDO.Ninja](../media.ru.md).

**Audio & Video** groups camera resolution with the camera picker. The next time
the camera opens, the browser requests that resolution. The GM and players can click
**Preview** to check framing and see the actual capture size. Preview uses the current
camera when available and keeps the table's camera on/off setting unchanged.

**Advanced bandwidth limits**
sets this device's send and receive limits for video per connection on the next join.
With adaptive bitrate enabled, **Total upload budget** covers all outgoing connections.
The app reserves bandwidth for audio before dividing the remaining capacity between
video streams. Under **Call Quality → Upload priority**, the GM can choose Balanced
(proportional reduction), Call or Recording (OBS).

**Connection statistics** shows live audio and video rates, route, frame size, FPS,
round-trip time and cumulative loss where available. When browser recording is enabled,
the bitrate for the next local recording has a separate control.
With live reconfiguration enabled, **Apply to active source**
can temporarily override an OBS profile after confirmation. **Use link** restores it.

Microphone sensitivity "set by hand" runs the microphone through a small audio worklet
(`src/rtc/gate-worklet.js`) that passes sound only above the threshold; on "Auto" the
plain microphone track is sent and nothing is in between.

## Away, the bell, the GM's Mute (N5)

**☕ Away** (the ☕ in the bottom bar; the GM's is ☕ ▾): mic and camera off, the faces dimmed
under a card, every incoming sound muted (tiles and the shared screen) except the bell, the
chat as usual. "I'm back" turns the mic and camera back to what they were. The state travels
as `away: true` on the `media` message, so every page shows "☕ Away" on that tile and in the
chat's "To" list. Players and the GM have it; spectators and free rooms do not.

**The bell** (`src/rtc/bell.ts`): two sine notes made with WebAudio, no sound file, in its
own `AudioContext` (so the muted tiles do not silence it), on the speakers chosen in Settings
where the browser allows (`AudioContext.setSinkId`). Only the GM's page rings: a `ring`
message to everyone or to one page. The GM's ☕ ▾ has "🔔 Break's over: call everyone back"
(a chat line from the GM through the chat as usual, plus a ring for everyone); an away
person's tile shows "🔔 Ring" on the GM's page; coming back from Away the GM gets the offer
"Call everyone back?". **Mute** in the GM's tile menu sends `mute` to that page only; it
turns its own mic off and says "The GM muted you"; the person can turn it on again. A page
acts on `ring` and `mute` only when they come over the connection the GM's roster came
over (`Session.rosterUuid`), and only once let in. The session counts them (`rang`,
`mutedByGm`); the table plays or acts when the count goes up. Every ring also shows a banner
("🔔 The GM is calling everyone back" / "🔔 The GM is calling you", from the optional `all`
on `ring`) until it is clicked or the person comes back from Away: a page reloaded and not
clicked since may not be allowed to make sound (the bell waits at most 300 ms for the sound
engine to start, then stays quiet), and the click lets it start for the next ring. While the
GM is away, the GM's screen share keeps its picture but its sound track is disabled.

## Files and notes (N11)

The GM and each permanent seat have a personal collection. Guests, spectators and OBS
have no Files panel. The GM still admits people to the game. Once admitted, a player
can keep reading and editing local files through a GM disconnect.

- Use **File settings** in Files to reach **Files & Storage**. This is where the GM and
  permanent players manage their own folders and peer sync. **Open folder**
  uses a browser picker where supported. The GM's collection lives under
  `games/<game-id>/files/gm/` in the workspace. Board and music files stay local.
- Players choose storage when they first open Files. **Choose folder** makes a dedicated
  `Table-…` subfolder for this game and seat where directory selection is supported.
  **Use browser storage** uses the origin private file system. With either option,
  **Download** exports the last saved file. Save and close open notes before using
  **Change storage**. When switching, choose whether to copy your files.
  Both options leave originals in place. A missing folder or a missing grant requires user action.
- With peer sync available, permanent players start with **Sync my files** on. The GM
  starts with **Store copies for others in this browser** on (100 MB per seat).
  The other switch starts off for each role. Each saved switch takes precedence for
  that seat in this browser. Older versions saved both switches together, so an
  existing game can still have both off. You can turn either one on individually.
  The GM and any permanent players who enable storage can read synced notes,
  pictures and PDFs through their browser storage. Disabling sync leaves existing
  copies in place. Low bandwidth mode pauses automatic exchange.
- A personal link on another device opens the same seat with that device’s storage.
  Use **Restore** to retrieve an available copy. Clearing site data can remove browser
  files, saved permissions, receipts and pending copies. Keep a separate backup.
- To bring over previous files, connect to the GM, open **Import from GM** and choose
  each file. Only the admitted owner can request their old folder. The source stays
  on the GM’s disk. Existing files in the destination keep their names and contents.

### Sending a copy

Close the file, choose **Send** on its row and select one or more permanent seats or the GM.
The browser captures those bytes in a persistent outbox per game and sender.
Later edits stay local. Chat attachments use the existing live chat path.
An offline destination waits for the original sending browser and recipient to be
at the table together. The recipient needs a working storage location. **Outbox**
shows pending deliveries and allows cancellation. Cancellation cannot recall a copy
already saved or prevent a final write already in progress.

The GM sends seat IDs, names and admitted connection IDs only to permanent seats.
Without the GM, verified regulars can exchange copies directly. A fresh browser
only knows the seats it has encountered until it receives the GM directory.
The receiver asks for one chunk at a time. A repeated offer resumes a partial transfer
while the receiver still has it in memory. The sender clears its item on receipt.
The recipient chooses a free filename, checks the saved bytes and stores the receipt
in IndexedDB before acknowledging. Retries with an existing receipt skip the write.
A crash between the filesystem write and receipt commit, or switching the receiving
device after a lost acknowledgement, can leave an extra copy. This is a trusted group
model. An invitation and a connection ID do not provide end-to-end file secrecy.

Wire protocol 9 separates table presence from session state. Reload all pages after
upgrading. The GM workspace now stores signed access rules in `game.json`. `freq`, `fres` and `fpart` serve legacy imports only.
`seats` and `copy` carry the directory and direct transfer messages. There is no server
mailbox. The outbox holds up to 100 pending recipients across all sends in one seat.

### Editing and recovery

Each collection allows 100 files. Players keep Markdown notes up to 200 kB, pictures
(PNG, JPEG, GIF, WebP) and PDFs up to 3.2 MB. The same caps apply to transfers.
A larger still image can be resized on import. The GM can also keep PDFs up to 20 MB,
Excalidraw boards and music. The app checks names, sizes and content before saving
incoming copies. Only direct children appear in Files. Subdirectories, settings,
history and archived files are excluded from sending.

Notes autosave after one second of inactivity and periodically during continuous typing.
A changed timestamp asks for a decision before overwriting an external edit.
Concurrent writes from other programs can still race the final write. Unsaved text
survives closing the panel while the tab remains open. Check the warning before leaving.
Markdown preview uses the app’s bounded renderer in `src/ui/markdown.ts`.

**Versions** restores an earlier Markdown note to a new file. Within the current
folder, `note-history/<filename>/` keeps up to five snapshots of prior nonempty
contents for each filename. Ordinary saves take at most one snapshot every five
minutes. Explicitly overwriting a conflict also attempts a snapshot. Renaming a file
leaves history under the old name. A history failure is shown separately from a save
failure. Deletion moves files into `removed-files`. Player archives remain in their
local folder. The app does not manage a Git repository.

## Music (N12)

The app does not play music itself (OPEN-QUESTIONS 75). The GM plays music in any player
program routed to a virtual sound device, "TTRPG Music", and the GM's 🎵 menu in the bottom
bar (`data-act=music-menu`, menu `data-menu=music`) takes one **input** as the music source:
the browser lists the device's monitor as "Monitor of TTRPG Music", which is offered first
(the input used last wins over it). **"Music from a browser tab…"** is the fallback that
needs nothing installed: the browser's share picker, of which only the sound is kept (Chrome
needs a picture for tab capture; it is stopped at once). Setting up the device on Linux
(PipeWire or PulseAudio), once per login:

    pactl load-module module-null-sink sink_name=ttrpg_music sink_properties=device.description="TTRPG Music"

then send the player program to "TTRPG Music" (pavucontrol, the desktop's sound settings, or
`pactl move-sink-input`). A null sink is silent on its own; the GM hears the music through
the table page (see below), or adds a loopback to their speakers.

The music goes out as a third stream of the GM's page, `<gmId>_music` (one SDK object per
stream, M0), sound only. The input is opened with echo cancelling, noise suppression and
automatic volume off and two channels, goes through a gain (the **level sent to everyone**,
`MusicMix` in `src/rtc/music.ts`), and is sent as stereo Opus aimed at 128 kbps: the SDK's
`audioBitrate` puts a 128 kbps cap on the sender, and the music SDK object edits every answer
it receives to say `stereo=1; sprop-stereo=1; maxaveragebitrate=128000` (`musicSdp`;
without it Chrome sends mono at about 32 kbps). Every page that receives the music makes the
same edit to its own answer before using it (`stereoMusicViews` on the main SDK object, for
connections viewing a `_music` stream), because Chrome's Opus decoder takes its channel
count from the receiver's own description. The roster says `music: true` while it plays,
and pages fetch the stream only then (like the screen). Recording pages play it wherever
their sound is on, except a one-person link.

**The music bar** gives players a volume slider and **Mute for me** or **Unmute for me**.
The browser remembers their volume (initially 70%) and mute setting. The GM has two rows.
**Table volume** and **Stop** affect everyone. **My volume** and **Mute for me** affect
only the GM's local playback. Each new source starts muted for the GM. **Unmute for me**
plays the outgoing mix after the table volume adjustment. A tab may still play its own
audio and cause an echo. The app warns about “Monitor of …” inputs because they can
send players' voices back to them. The tab picker
asks for a tab only (`systemAudio: 'exclude'`, a window or screen is refused). ☕ Away silences the music for the person away; the
GM away sends silence until back. Title, cover and play/pause come later with an optional
helper on the GM's machine (MPRIS over a localhost WebSocket).

## On a phone (N13)

Players' and spectators' pages switch to a phone layout under 700 px wide or 480 px high
(`PHONE_QUERY` in `src/ui/phone.ts`, class `.table.phone`). Panels
cover the screen with a ✕, the rail moves into the bottom bar, the bottom bar shows icons
only, the faces fill the screen in one or two columns (`phonePlan` in `src/ui/layout.ts`),
and a share or the board sits on top of them (at the left when the phone is sideways).

**Low bandwidth mode** is available only in the mobile layout before joining and at
the table. It keeps voice, chat and the board, turns off cameras, pauses automatic
file sync and lets players request screen sharing and music separately. The desktop
layout ignores the saved mobile preference and the `data=1` hint in older invitations.
Switching to desktop during a call leaves the local camera off.

## Checks

    node test/idle-gm.mjs                  # Chromium, disposable GM workspace, local transport and phone layout on :5438
    node test/media-profiles.mjs           # local WebRTC, bitrate, stats, simulated WHIP/WHEP and recovery on :5447
    node test/isolated.mjs                 # Chromium, disposable storage, simulated admission, local WebRTC and Vite on :5426
    npm test                               # unit tests (links, messages, admission rules, chat, dice, layout, speaker, video caps, bell, theme colours, board sync, files and notes, Markdown, music)
    npm run build && npm run preview &     # serve the built site on :5173
    node test/call.mjs                     # M1: 3 fake-camera pages: join, mute, leave, reload
    node test/gm.mjs                       # M2: game, links, refusals, remove, end session
    node test/chat.mjs                     # M3: chat, private messages, rolls, history, log
    node test/share.mjs                    # M4: screen share, layout, settings panel, theme; N1/N2: video caps, recording link; N5: away, bell, mute; N7: custom theme, own accent; N10: the board; N13: phone layout
    node test/files.mjs                    # N11: files and notes
    node test/music.mjs                    # N12: music from an input or a tab, the music bar

## Layout

- `src/rtc/`: the only code that touches the VDO.Ninja SDK (`room.ts`) and the
  camera/microphone handling (`media.ts`), the music source and its level (`music.ts`).
- `src/protocol/`: the join link and every message pages send each other, versioned.
- `src/state/`: games and the rules for letting people in (`game.ts`), the storage folder
  (`store.ts`), the connected table (`session.ts`), play times (`tableClock.ts`),
  invitations and admission (`access.ts`, `seatPeers.ts`), browser choices (`prefs.ts`),
  the rules for everyone's files (`files.ts`).
- `src/ui/`: the screens.
- `spike/`: the M0 test page. Throwaway; kept until M1 has been tried by hand.

## Link flags for testing

Any link plus `fake=1` (moving test picture and a quiet tone
instead of camera and microphone; on the GM's page also a drawn picture instead of a real
screen share, and a stereo tone instead of a browser tab's music) and `auto=1` (skip the join screen).
On the GM's side, `#store=test` uses a private folder inside the browser instead of a
real one (for the automated check). A link with only `room` and `pass` is a free room
without a GM, which `test/call.mjs` uses.
