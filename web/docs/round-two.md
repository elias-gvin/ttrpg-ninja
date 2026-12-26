# TTRPG.Ninja · implementation after the GM review

[Review](feedback-2026-12-19.ru.md) · [Wish IDs](wishes.md) · 19 December 2026

## 7 and 8 · Grid, viewer audit and OBS

- G20. Grid size, step and visibility travel in full and incremental board updates and survive autosave. Clients using the previous version ignore this extension. The GM can change the grid without adding an element. Tested via BoardHost, BoardClient and a GM keyboard toggle in Chromium.
- U22. A device-dependent Excalidraw theme could invert colors for just one viewer while a direct canvas recording kept the original colors. Use the original light rendering for the shared map on every page, including OBS. The rest of the table retains its own theme. Chromium mounted the common read-only board with a grid and accepted a grid-only change, including the always-follow viewer. This exercises the component, not four separate remote devices.
- Viewport fitting preserves the GM area and can include extra content at different aspect ratios. Keep secrets off the published canvas. Free pan, GM controls, filtered embeds, unsupported assets and oversized images intentionally differ. Check font fallback, maps with mixed image formats and touch navigation on real devices.
- Table and Recorder share the tile renderer. The recorder can hide names, has its own layout and does not inherit personal volume or mute. Audio-only, person and music outputs subscribe differently. Save data changes subscriptions. Guest and spectator chat filtering, direct audiences and reveal state are covered by the existing tests. No new access rights. Monitor the received mix separately from speaker settings and tab playback.
- M01. Fixed the misleading Call quality hint and removed data-only connections from Auto’s camera divisor. At this step the toggle affected every active recording source. Step 10 below adds explicit profiles that keep their choice. In the OBS fixture a simulated publisher uses three real local WebRTC connections. Two recorder senders change from 2500 to 250 and back to 2500 kbps, the call stays at 250. Cyan and magenta markers reflect checked sender parameters. Run `node test/verify-recording.mjs <file> --caps` after the [OBS rehearsal](delivery.md#6-obs-rehearsal).
- OBS Studio produced a 30.3 second 1280×720 recording. Confirmed both cap transitions, both camera colors and three continuous synthetic tones at one-second samples through the transitions, plus screen tone and board → screen → faces → board. The fixture exercises sender controls and one composed OBS output, bypassing live signalling and roster delivery. Sampling cannot rule out brief glitches. Physical cameras, a distant network and full-session synchronization still need a rehearsal.
- Checks at this stage included 410 unit tests, production build and isolated Chromium. [Manual comparisons](playtest.ru.md#сравнение-с-игроками-и-obs).

## Implementation record

The GM accepted the order below after `e2d3368`. These entries identify the first implementation of each item. Current behavior and limitations take precedence over the earlier proposals.

| Step | Wish | Change and verification target |
| --- | --- | --- |
| 7 · `c1f4151` | G20 | Grid state on join, update and reload |
| 8 · `67a5310` | U22, M01 | Shared scene colors and OBS rehearsal above |
| 15 · `07b9325` | E06 | Six [deployment flags](technology.md#feature-flags), independent of role and consent |
| 1 · `b989e47` | G17 | TTRPG.Ninja on entry, tabs and reports. Retained existing storage keys and links. The GM owns any repository rename. |
| 2 · `39e913e` | F11 | **Files & Storage** for GM and players. **File settings** opens it from the table. Folder access uses the browser picker. Unsaved notes block a dangerous switch. |
| 3 · `0bd774b` | U20 | **People** includes the GM and permanent seats, with separate guest and spectator links. A seat survives a disconnect. |
| 4 · `e6598c3` | U12, U21 | Optional HTTPS feedback page and email, both blank. Copy or save text. Paste, drop or pick up to four local screenshots and attach manually after review. |
| 5 · `06fba97` | G10, G18 | **Monitor outgoing audio** previews tab music after the GM volume control. Off by default to avoid doubling. Personal volume and network effects remain local to each listener. |
| 6 · `402de26` | G08, G19 | **Open** and **Save as** start in GM files. Import, named copies, download and explicit replacement keep autosave separate. |
| 10 · `7139689` | U14 | **Options…** on participant invitations and OBS video links. New URL copies preserve access keys. Audio-only links need no video profile. |
| 11 · `27d29b9` | M01, M03 | Separate capture, send, receive, OBS and local clip settings. Optional confirmed live overrides. |
| 12 · `7702272` | M02, M04 | Opt-in upload budget. Reduce proportionally by default. GM may favor the call or OBS. |
| 13 · `eff73f2` | M04 | **Connection details** samples actual media statistics while open. |
| 9 · `4b0fca3` | G21 | GM permits temporary marks on a separate layer for permanent seats. |
| 14 · this handoff | M05 | [Optional GM camera relay](relay.md). Explicit publish and view, automatic direct recovery. No provider configured. |

## Which quality changes affect a recording?

- **Options…** builds a link for its next opening. Participant links can request a video ceiling of Low, Balanced or High. A URL grants no additional permissions.
- **Default OBS video quality** changes the game default live for all video links without a preset. **Options…** pins a preset in one copy. **Call** follows the current table video quality. **Best**, **Balanced** and **Low** set independent targets subject to the sender's limits and available bandwidth.
- With live controls enabled, choosing a preset in a **Live** row asks for confirmation and overrides only that connected source. **Restore link settings** or a reconnect clears the override. The GM found the earlier **Use link** choice ambiguous and the **Apply to active source** button too large. The four choices now match across the default, each video link and each active source. Audio-only sources have no video control.
- **Video on this device** offers 360p, 720p or 1080p camera targets on reopening. Send and receive limits apply at next join. Each requested connection is bounded by the sender. A device clip requests 500, 950 or 2000 kbps at the next recording. It is encoded locally, separately from OBS.
- **Connection details** samples in both directions every two seconds where supported. Inspect actual kbps, sender cap, dimensions, FPS, cumulative lost packets, round-trip time and route. Device addresses and invitation keys stay out of the panel.

## Experiment boundaries

- `adaptiveBitrate` starts with a device budget of 1, 2.5, 5 (default) or 10 Mbps. Allow 100 kbps for overhead plus 80 per outgoing audio connection or 160 for music. Split the rest among camera and screen senders. An optional 3× weight favors call or OBS demand. This is a soft budget. Protocol overhead, data transfers and audio may still exceed it.
- Two samples above 5% remote loss or 450 ms RTT reduce the budget by a quarter, down to 300 kbps. Three good samples restore 5% of the configured maximum. Under pressure, replica and clip transfers wait an extra 750 ms between blocks. A single struggling receiver can reduce everyone’s video. These initial thresholds need a test on a constrained network.
- `boardAnnotations` allows **Pin**, **Arrow**, **Pen** and labels. The GM validates edits against the active scene and sender. Each permanent player controls their own marks, up to six. The GM controls all marks. The layer holds 20 marks, each up to 24 points and a 48-character label. Guests, spectators and OBS view only. Closing, replacing or disabling clears it. Named saves omit it. Rendered video can include it.
- `sfu` and `liveStreamReconfiguration` also start off. Peer sync remains available with individual consent. After this round the GM chose to make [browser recording](decisions.md#recording-scope) opt-in at deployment too. No installation or additional service is required for ordinary play.

## Checks at handoff

- 423 tests in 38 suites, production build and isolated Chromium checks passed. `idle-gm.mjs` covered the file settings shortcut on desktop and a phone viewport, invitation copies, pasted screenshot removal, tab monitor toggling, grid-only edits, named boards, annotation controls, local recording and workspace switching. `isolated.mjs` covered simulated admission, local WebRTC and rendering.
- `media-profiles.mjs` exercised two real Chromium video connections. Observed sender limits in kbps were 500 and 1250 proportionally, 954 and 795 favoring the call, then 1000 and 250 with a live override. Incoming and outgoing counters advanced. The [relay fixture](relay.md#verification) used simulated HTTP endpoints with real WebRTC.
- Repeated the synthetic OBS file check above. Real microphones, tab echo, provider connectivity, mobile hardware, network loss and an entire game remain [manual rehearsal items](playtest.ru.md).
