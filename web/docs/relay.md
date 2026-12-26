# Optional SFU for the GM camera

[Implementation notes](round-two.md) · [Deployment flags](technology.md#feature-flags) · [Media decisions](media.ru.md)

**Default off.** A selective forwarding unit (SFU) can distribute one GM camera upload to several permanent players. Only consenting viewers switch. With three viewers on the relay, one publication replaces three direct camera copies. With zero viewers the publication is extra traffic. Stop it when unused.

The media server receives the camera video. Use a server the group trusts. Voice, music, screen sharing, other cameras, guests, spectators, OBS and game data keep their existing paths. The room still needs its usual signalling and connectivity services. The relay cannot replace the GM, bring the table online on its own or rescue a failed connection to the room.

## Set up a trial

1. Choose a server with WHIP publishing and WHEP playback for a single video track. Require separate publish and read permissions. Provision short-lived credentials out of band. Enforce expiry, revocation and access to streams on the server. An invitation to a game does not authenticate anyone to that server.
2. Use HTTPS. Allow the app origin through CORS, including preflight, POST with `application/sdp`, optional `Authorization`, and DELETE. Expose `Location` and return a distinct session resource on the same origin for cleanup. Enforce idle timeouts on the server in case the browser closes abruptly.
3. Check that clients can reach the advertised ICE candidates from outside the home network. The [client](../app/src/rtc/relay.ts) gathers candidates before POST and expects an SDP answer. It uses no implicit STUN/TURN list for this path, redirects, cookies, PATCH or trickle ICE. A server requiring other negotiation may fail. Check the server’s outgoing capacity and charges for the expected number of viewers.
4. Edit [public/config.js](../app/public/config.js) or the served `config.js`. Preserve the other settings. Use one literal `{stream}` in each path. Leave out queries, fragments, credentials and real tokens. Reload all participating pages between games.

Example for an operator-controlled HTTPS proxy using the [MediaMTX publish](https://mediamtx.org/docs/publish/webrtc-clients) and [playback](https://mediamtx.org/docs/read/webrtc) path conventions. Replace the example hostname.

```js
window.tableConfig.sfu = {
  whip: 'https://media.example.net/{stream}/whip',
  whep: 'https://media.example.net/{stream}/whep',
};
window.tableConfig.features.sfu = true;
```

[Meshcast](https://docs.vdo.ninja/advanced-settings/meshcast-parameters/and-meshcast) is another candidate. The [VDO.Ninja SDK](https://github.com/steveseguin/ninjasdk) examples use paths like `/whip/{stream}` and `/whep/{stream}`. Confirm the actual node, credentials, publication visibility, cleanup and terms first. No hosted service is selected or contacted by default. These path examples are deployment guidance. Neither provider has been tested with a live account.

## During play

- Start a session and turn on the GM camera. In **Video on this device → Experimental camera relay**, check the displayed host. Supply a publish token if required and choose **Publish my camera**. The client generates a fresh random stream name. The roster advertises it only to admitted permanent seats. Tokens stay in memory on the device using them.
- Each player may choose **View GM camera** and supply a read token. This requires full video, no receive limit and **Low bandwidth mode** off. No link enables the feature. Leave it off on constrained devices. There is one shared video encoding with the GM’s sending limits.
- Check **Connection details** for the SFU path. The player acknowledges receipt after decoding video. Only that player's direct GM camera sender pauses. The direct audio connection stays open. **Return to direct video** is available to either party. A brief interruption or overlapping traffic is possible during a switch.
- Lost acknowledgements expire after 7 seconds. The client checks for a stall after 8 seconds without new decoded frames. Connection setup times out after 15 seconds. Checks run on the room timer and can be delayed by a suspended tab. A failure returns to direct video and can increase the GM's upload.
- End the session or stop publishing before changing configuration. To roll back, turn off `features.sfu`, clear the templates and reload. Revoke tokens at the server if needed.

## Verification

Run `node test/media-profiles.mjs` in `web/app`. The Chromium fixture uses real peer connections and a local stand-in for the HTTP endpoints. It checks rejection of a wrong token, decoded video, unaffected OBS, recovery after a missed heartbeat, a stalled feed, publication shutdown and both resource deletions. The session test covers seat eligibility, a stale channel and session end.

Before using a real game, rehearse with synthetic video, two consenting viewers on different networks and a third viewer remaining direct. Compare upload, audio continuity and latency. Try denying read access, interrupt the server, revoke a seat, stop the camera, end play and rejoin. Confirm server cleanup and continued OBS recording. No provider, firewall or Internet path was certified by the local tests.
