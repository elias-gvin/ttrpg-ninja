# Project history

These records describe the project at different points in time. Consult the [current guide](../README.md) for active decisions. The original text and line numbers of the specifications are preserved so that wish IDs still point to the discussions behind them.

## Original web table

- [Requirements](original/PRD.md) and [questions Q01–Q78](original/OPEN-QUESTIONS.md) record the GM’s initial needs, alternatives and decisions.
- [First release scope](original/V1-SCOPE.md) and [development diary](original/DEV-PLAN.md) trace later changes and trade-offs.
- [Interface design](original/UI.md), [virtual tabletop survey](original/research/vtt-ui-survey.md) and [mockup index](original/mockups/README.md) explain the early layouts. The [static designs and screenshots](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/web/docs/mockups) and [research image](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/web/docs/research) remain in Git.

## Engineering history

- [SDK experiment](sdk-spike.md) records the feasibility checks and their results. The [experimental app](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/web/app/spike) predates the working table.
- [Patch notes](implementation-notes.md) retain the original change descriptions and review findings. The [files experiment](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/.night/files1) covered PDF handling, transfer limits, editor undo and the two panel sizes. Keeping one editor mounted across both sizes preserved its draft, undo steps and save state. The browser’s own undo was unreliable after React replaced the text.
- [First review](2026-12-19-review.md), [previous guide](guide-2026-12-20.md) and [detailed app manual](app-manual.md) preserve previous expectations, behavior and test evidence. The [old measurement scripts](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/web/app/test) and [raw development artifacts](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4/.night) are available at the same revision.

## Desktop launcher

The original project combined a Linux launcher for preparation with a web table for play. The GM chose to focus this repository on the browser application. No launcher is needed to join a game. The [launcher specification](launcher/PRD.md), [decision log](launcher/PRD.md#L511), [manual](launcher/README.md) and [wish IDs L01–L07](../wishes.md#desktop-launcher-and-engineering-preferences) preserve the earlier goals and trade-offs.

The [repository before cleanup](https://github.com/elias-gvin/ttrpg-ninja/tree/9f5d39951bf84b1ca3d233bc7bd3327126dc25f4) contains the code, Nix packaging, tests, example presets and both original project indexes. Private game presets were never part of this cleanup.
