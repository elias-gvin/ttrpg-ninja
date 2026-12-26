# Running TTRPG.Ninja

Use Node.js and npm in this directory. The [installation notes](DEPENDENCIES.md) cover the lockfile, disabled install scripts and version warnings.

```sh
npm ci
npm run dev
```

Open [the GM page](http://127.0.0.1:5173/) in desktop Chromium, Chrome or Edge. It needs folder access. Other participants open their invitations. Camera and microphone access require HTTPS or a loopback address. A link pointing at `127.0.0.1` works only on the machine hosting the app.

## Checks

| Command | What it exercises |
| --- | --- |
| `npm run verify` | Check the React hooks rules, run the Pages test suite and build the site, as in pull requests and releases |
| `npm run lint` | Only the two React hooks rules. A rule is switched off in one place only with the reason beside it |
| `npm test -- --no-file-parallelism --testTimeout=20000` | Unit and state tests with the same settings as Pages |
| `npm run build` | TypeScript and the static site in `dist/` |
| `npm run preview` | Serve the built site on port 5173 after stopping the dev server |
| `node test/camera-performance.mjs` | Local Chromium benchmark with a synthetic 720p source. Compare delivered FPS, active workers and main-thread busy time with and without the matching preview on the same machine. |
| `npm run test:browser` | Local GM, player and phone layouts, board recovery, files, recording and media profiles. Actions runs it on pull requests, tags and `develop` |
| `npm run test:extension` | Load the [optional GM extension](../chromium-music/README.md) in a temporary Chromium profile and check real tab audio and changing artwork on port 5473 |
| `python3 test/linux-music/run.py --desktop` | [VLC and PipeWire](../linux-music/README.md) through Native Messaging into the GM page in a temporary profile |
| `npm run test:live` | Serve the existing build on port 5463 and check real VDO.Ninja signalling, guest admission, switching devices and chat attachments |
| `npm run test:live -- https://develop.ttrpg-ninja.pages.dev/` | Run that same scenario against the published `develop` preview |

Browser checks use Puppeteer Core. Set `CHROME` to your Chromium executable if it differs from `/usr/bin/chromium`. The local tests start their own servers on ports 5438, 5426, 5447 and 5473. The live test uses separate profiles, a disposable workspace and generated media. It contacts an external service, so run it separately after transport changes. See [release checks](../docs/hosting.md) and [manual rehearsal](../docs/playtest.ru.md).

For manual testing, [open a disposable GM workspace](http://127.0.0.1:5173/#store=test&fake=1). The browser retains this workspace across reloads. `fake=1` supplies synthetic devices and `auto=1` skips the join form. Use test invitations only.

## Public guide

Open `/guide/` in Vite dev or the built site. The article allowlist and descriptions are in `guide/build.mjs`, and the Markdown sources are in `guide/pages/`. Update the allowlist when adding an article. The build checks local links and exports each page as Markdown, as well as root `llms.txt` and `llms-full.txt`. Add external links to the public allowlist after checking their destinations.

## Storage

The GM's folder includes `table.json` and one directory under `games/` per game. Each game keeps invitations and keys in `game.json`, the board in `board.excalidraw`, session logs in `logs/` and GM files in `files/gm/`. Keep the entire folder private. Back it up before moving a game. Players can keep personal files in browser storage or a dedicated folder.

The board keeps a local recovery draft until the folder write succeeds. If the draft differs from the saved board, the GM can download, discard or restore it. Restoring keeps a copy of the current file. Clearing site data can remove browser files, recovery drafts, replicas and recordings. Export anything important first.

## Deployment configuration

[public/config.js](public/config.js) is a public script read on page load. Serve it with revalidation, keep secrets out of it and reload all participants and OBS sources between games after a protocol update.

The checked-in configuration enables backup of players’ files to the GM, the optional [Chromium music extension](../chromium-music/README.md) integration, temporary board annotations, adaptive bitrate and changes to active OBS streams. Browser recording and SFU are off. Recording still requires individual consent when enabled. The [feature flags](../docs/technology.md#feature-flags) describe fallback values when keys are absent. An [optional camera relay](../docs/relay.md) also needs configured endpoints.

## Code map

- [Protocol](src/protocol/) defines invitation formats and versioned messages.
- [Room](src/rtc/room.ts) connects the SDK to the app. [Media](src/rtc/) handles devices and stream quality.
- [Session](src/state/session.ts) coordinates the table. [Membership](src/state/membership.ts) tracks GM admission. The [roster settings module](src/state/rosterSettings.ts) lists the game settings shared with participants.
- [Chat routing](src/state/chatRouting.ts) determines the audience. The [attachment handler](src/state/chatAttachments.ts) manages transfers, downloads and temporary image URLs.
- [Table files](src/state/tableFiles.ts) keeps the delivery queue with the seat. The [workspace](src/state/fileWorkspace.ts) serializes local writes. A [note draft](src/state/unsaved.ts) owns saving and retries until its last edit reaches disk.
- [Backup messages](src/protocol/backup.ts) define the wire format. The [player](src/state/backup.ts) uses [one comparison](src/state/backupPlan.ts) for uploads and recovery choices. The [GM](src/state/backupHost.ts) checks writes and rotates versions per seat.
- [Board delivery](src/state/board.ts) tracks each viewer. [Board saves](src/state/boardSaves.ts) serializes folder writes and manages local recovery.
- [Table](src/ui/Table.tsx) assembles the views. [Call media](src/ui/useCallMedia.ts), [microphone](src/ui/useMicrophone.ts), [settings](src/ui/useTableSettings.ts) and [controls](src/ui/TableControls.tsx) have separate lifecycles.

See the [design guide](../docs/README.md) for intent and the [earlier manual](../docs/archive/app-manual.md) for the history behind individual behaviors.
