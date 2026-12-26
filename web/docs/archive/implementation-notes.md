# Implementation notes from 18 December 2026

These are the original explanations from the development patches. Later decisions supersede some of the behavior described here. See the [wish register](../wishes.md) for intent and the [original files](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/.night) for the diffs.

## Chat: clickable links and small files (N4)

Web addresses in messages become links (new tab, noopener noreferrer nofollow),
built as React elements, trailing punctuation left out. Any file up to 3.2 MB
goes through the picture path as a "file" item: a chip with name and size that
is only ever downloaded; the GM's page keeps it as media/<id>.<ext> when the
log is on. PROTOCOL 4 -> 5 (old pages would drop chat batches with a file).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## "Speaker big" layout (N6)

A fifth layout: with nothing shared, the person speaking is shown big and the
others sit in the strip (side or top, as Auto picks). The big place changes
only after 1.5 s of continuous speaking by someone else, never to yourself;
the GM is big first. With a share it is Auto. The choice is a pure, tested
function (speaker.ts); Stage places tiles by boxes in one parent so a tile
that moves keeps its video and sound.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Fixes from review of N4/N6

Chat files are held only as octet-stream bytes with no object URL; URLs are
revoked when attachments are let go. Pasted non-pictures ask before sending.
GM saves files as <id>.<ext>.bin and names them only after a successful save;
saved attachments are not kept in the GM's memory, the sender drops its copy
once the message comes back. Downloads tracked in the session (fetchFile).
No links with userinfo or bidi characters; safeFileName strips U+2028/2029
and trailing dots/spaces and is idempotent. Speaker layout slides only after
the first measurement.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Away, the bell and GM mutes (N5)

☕ Away is one mode: mic and camera off, the table dimmed and silent except
the GM's bell, chat usable, "I'm back" restores. It travels as away: true on
the media message. The GM's ☕ ▾ has "Break's over: call everyone back" (a
chat line plus a ring), away tiles get "Ring" on the GM's page, and coming
back offers the call. GM tile menu: Mute. ring/mute are acted on only from
the GM's roster connection. Bell synthesized with WebAudio. No PROTOCOL bump.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Themes: neutral light theme, Custom for everyone, own accent (N7)

The light theme uses neutral greys, darker text and a blue accent. The GM's
"Theme for everyone" gains Custom: a base plus an accent and a background tint,
sent in the roster as optional custom {accent, tint} (strict #rrggbb in
parse(), older pages still get the base). Players get their own accent colour
in Appearance, overridden while the GM sets a theme. Text colours come from
the base. The tint is held back so text keeps at least 4.5:1, and an accent
that is hard to read is moved toward the text colour (ui/colors.ts, unit-tested).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## The board: Excalidraw in the middle, synced through the GM's page (N10)

The GM's share button becomes a menu: Board / Share screen / Nothing. Excalidraw is
loaded lazily; the GM draws, everyone else sees it view only and follows the GM's view
until they move it themselves ("Follow the GM"). Changes go as changed elements in
pieces through the GM's page (state/board.ts), pictures once per page; the board is
saved as games/<id>/board.excalidraw whatever the log switch says. Fonts served from the
site, not a CDN. PROTOCOL 5 -> 6.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Fixes from review of N5/N7

- Bell: wait at most 300 ms for a suspended sound engine, else skip the sound;
  every ring shows a banner (everyone / you, optional `all` on ring) until clicked
  or back from Away, the click resumes audio; speakers remembered only when set.
- A GM mute is not saved as the person's mic choice.
- GM away: the screen share's sound track is paused until back; said on the card.
- Colours: accent checked on tiles, hover and banner backgrounds, faint on every
  surface with words; dark faint and light accent adjusted to pass; tests extended.
- Game settings colour pickers: save on the latest game, flush on close, no reset
  of the draft by a save landing mid-drag.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Fixes from review of N10

Board: a saved board that cannot be read is copied aside and never saved over;
elements and the background are checked one by one (web embeds dropped, colour
names taken); any other version from the GM wins; the board keeps one Excalidraw
across layout changes (portal); bget rate-limited, payloads made when sent,
back-pressure on the data channel, closing drops the queue; background-only
changes saved; refused pictures and too-large boards shown to the GM.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Files and notes: a 📁 panel, everyone's own files on the GM's side (N11)

Players keep Markdown notes and pictures, the GM also .excalidraw files
(open on the board) and music (listed); the GM reads players' files read
only. Stored in games/<id>/files/<person>/, reached by players through
the GM's page (freq/fres/fpart, PROTOCOL 7), authorized by connection.
Autosave with a "changed in the folder" warning; a small safe Markdown
reader; "Save to my files" on chat pictures; deletes moved aside.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Music: an input device as the source, a browser tab as fallback (N12)

The GM's 🎵 menu picks one audio input (the "TTRPG Music" PipeWire sink's
monitor first) or a browser tab's sound; it goes out as <gmId>_music from a
third SDK object, through a gain (the level sent), as stereo Opus aimed at
128 kbps. Everyone gets a music bar with their own volume and Mute for me;
the GM also has the sent level and Stop. Recording pages play it with sound on.
Roster field music (optional, no PROTOCOL bump). Browser check test/music.mjs.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Phone layout for players, first pass (N13)

On players' and spectators' pages under 700 px wide or 480 px high (never the
GM's page): panels cover the screen with a close button, the rail moves into
the bottom bar, the bottom bar shows icons only, the faces fill the screen in
one or two columns (phonePlan/fillGrid in layout.ts), and a share or the board
sits on top (at the left when sideways). Also: the stage measures again when it
switches between placed tiles and the flex layout; N12's labels no longer use
the settings page's "label" class. Browser check added to test/share.mjs.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Fixes from review of N11

Markdown and links without backtracking on a note's text (long lines and
large notes plain); one serial queue per person's folder on the GM's page
with a cap ("busy"), reads included; uploads keyed by request, writes in
turn on the player's page; removed-files capped for players; unsaved note
text kept for the page and retried; "missing" and "exists" made answerable;
kind/size checked before an upload; NFC names and more reserved names;
real host next to address-like link text; lists cut at 1000.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Fixes from review of N12/N13

Music: players' pages ask for stereo in their own answer for the music
connection; Stop during a source switch no longer orphans a publishing SDK
object; the GM's page plays what it sends only for TTRPG Music or "Hear it
here", with a warning for "Monitor of" inputs; ended listeners before the
wait; tab capture excludes system audio and refuses windows/screens.
Phone: mic/camera buttons keep their full state as accessible name; table
inert behind an open panel, Esc closes it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Fixes from the real-connection run

All three failures were in the checks, not the app:

- share.mjs, recording link (OBS): the check waited for 3 playing tiles,
  but Gus joined during the share in an earlier check and stays, so the
  recording page correctly shows 4 (the GM, Ann, Bob, Gus). It now waits
  for 4 and, on a timeout, prints the tiles it saw.
- share.mjs, sound-only recording page: the check wanted exactly one new
  connection on Bob's page. The VDO.Ninja SDK keeps a publisher and a
  viewer connection per peer, so the new page brings two: one where Bob
  sends sound only, and one where he sends nothing. It now counts by kind:
  one more sound-only sender and no new video sender.
- chat.mjs, "Save full game log": unticking during a saved session makes
  the note say "This session is still being saved; the change takes
  effect at the next session start", which is right; the check looked for
  "not being saved". It now looks for "still being saved ... next session".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK

## Fixes from the real-connection run (batch 2)

share.mjs failed on the real connection; two causes in the test, one in the app.

- Board.tsx (app): after a player reloaded with the board shown, their board stayed
  empty about one run in three. Excalidraw gives out its API before it loads its first
  scene, and that load replaces the scene with an empty one (no initialData). After a
  reload the GM's board arrives quickly, was drawn from the API callback, and was then
  wiped; nothing new came, so it stayed empty. Both boards now pass Excalidraw an
  initialData function (called inside that load) and only put a scene in once that load
  is done. On the GM's page this also closes the same window there: had the start wiped
  the loaded board, the empty one would have been sent to everyone and saved over
  board.excalidraw.
- share.mjs (test): the N5 check looked for the chat as `.chat`, but the Settings and
  Files panels share that class; Ann's Settings was still open, so the check read the
  Settings panel and never opened the chat. It now uses `[data-chat]`. Because of that
  failure Ann was still "Away" in the board check, so her zoom hit the away card.
- share.mjs (test): TOTAL was 20 with 21 checks, so the file could never exit 0.

share.mjs now passes 21 of 21, four runs in a row; vitest 224, files.mjs 10 of 10.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EnEpPrzUZgwzHNNvg9CJmK
