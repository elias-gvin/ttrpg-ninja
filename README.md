# TTRPG.Ninja

A browser table for online tabletop roleplaying games. Run a call, draw a map, roll dice, share handouts and play music in the same window.

**[VDO.Ninja](https://vdo.ninja/) is the main inspiration for TTRPG.Ninja.** Its approach to joining by link and bringing individual feeds into OBS shaped the table. The app uses the [VDO.Ninja SDK](https://github.com/steveseguin/ninjasdk) for connections between browsers.

## Play

- **GM** — [open the table](https://ttrpg-ninja.pages.dev/) in a desktop Chromium browser, choose storage, create a game and send each player their personal invitation. Use **Join table** to meet before play or **Start session** to begin.
- **Player** — open your invitation, check your microphone and camera, and join. You can use a phone. Keep the link private because it grants access to your seat.
- **Recording** — add a full table or separate feeds to OBS as Browser Sources. Check the mix before the session. A separate audio source can duplicate sound already present in another feed.

The GM keeps game data locally. Players have their own files. A permanent player’s files are also backed up to the GM’s game folder, where the GM can read them. Review **Files & Storage** before adding private material. The call uses external signalling and may use relays.

## Develop

From the repository root, with Node.js and npm installed, run

```sh
cd web/app
npm ci
npm run dev
```

Open [the local table](http://127.0.0.1:5173/). See the [app guide](web/app/README.md) for storage, feature flags, tests and build commands.

Use `develop` and [Conventional Commits](web/codex-docs/hosting.md#conventional-commits), for example `fix(chat): wrap long filenames`. Run `npm run verify` in `web/app` before publishing. App changes update the test site automatically. [Production releases](web/codex-docs/hosting.md#production-releases) require a new version tag.

## Project notes

- [Documentation guide](web/codex-docs/README.md) · [Glossary](web/codex-docs/glossary.md) · [Wishes](web/codex-docs/wishes.md) · [Decisions](web/codex-docs/decisions.md)
- [Test site](https://develop.ttrpg-ninja.pages.dev/) from `develop` for disposable games · [Branches and releases](web/codex-docs/hosting.md)
- [Original requirements and design history](web/codex-docs/archive/README.md)

## License

TTRPG.Ninja is available under the [MIT License](LICENSE). Third-party libraries and fonts retain their own licenses.
