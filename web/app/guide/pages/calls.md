# Calls and devices

## Test your microphone and speakers

1. At the table, open **My settings → This device → Microphone**. Select your mic, mute it at the table and choose **Check mic**.
2. Watch the meter while speaking. This local test is separate from the mic switch for the call. A moving test meter while muted is expected. Choose **Stop** or close the settings to end the test.
3. Under **Speakers**, choose your headphones or speakers where the browser supports output selection. Use **Test sound** and try **Left** and **Right**. If the picker is absent, use your operating system's default output.
4. To speak at the table, turn on the microphone in the table controls. The person speaking is highlighted, including when you speak. The **Speaker big** layout keeps the last speaker large between turns.

On desktop, the arrows beside mic and camera open device pickers. Use **Start camera** if you joined without acquiring a camera. Browser permissions and HTTPS or a loopback address are needed for access.

## Camera effects

Click the arrow beside the camera and choose **Backgrounds & effects** to open a private preview. You can also reach it from **My settings → This device → Camera → Preview & background**.

1. Choose **Soft blur**, **Blur** or a recent background. Choose **None** to show your room again. Use **My files** to search pictures in your own game files. **Upload**, drag and drop, or paste a picture to try a new one.
2. Select **I have a green screen** only for a physical green backdrop. You can add a picture or remove it while keeping green-screen removal.
3. Choose **Apply to camera** to change the call. **Cancel** discards your draft. Until you apply, the table sees the previous feed. Applying while muted leaves your camera off.

With storage available, applying a new upload saves it in your own files. The [backup](files.md#back-up-to-the-gm) then copies it to the GM’s game folder. Choosing an existing picture uses the same file. Guests and players without storage can try a temporary picture. Removing the picture in the preview leaves the file intact.

Applying an effect sets your camera to **off** for the next join on this browser, including an automatic GM rejoin. After a reload, choose a background again before turning on your camera. Turning the camera on without an effect lets the table see your room.

Processing runs locally. The processed feed is capped at 1280 × 720, and other participants and OBS receive it as ordinary video. For green-screen removal, use an evenly lit backdrop and choose an optional replacement image. The output is opaque. If your device struggles, choose **None** in the background picker and apply it.

## Change the call quality

The GM sets **Game settings → Call Quality** for everyone. Changes apply during the call. **Auto** adjusts video to the number of people. Audio quality also applies to OBS.

- **Call Quality → Advanced · Bandwidth → Video limits on this device** can reduce what this browser sends to each viewer or receives from each sender. These limits apply when you next join. You can also find them in **My settings** at the table.
- New invitations follow the table’s quality. Older links can still limit incoming video. To lift that limit, copy the same invitation again from **People**.
- **Camera resolution** controls capture. Restart your camera to apply it. **Connection statistics** shows requested caps and measured traffic.

**Experimental** — deployments with adaptive bitrate let each device set a **Maximum upload speed** under **Video limits on this device**. It starts at **No limit** and changes apply the next time you join. With a number, the device keeps all the video it sends under it, and the GM’s **Call Quality → Advanced · Bandwidth → Upload priority** can favour the call or OBS. **Balanced** reduces both proportionally. With **No limit**, priority has no effect on that device. The optional camera relay requires a configured server and explicit opt-in. The normal call uses peer connections and may need a relay for connectivity. On any device, use [Low bandwidth mode](players.md#low-bandwidth-mode) at entry or under **My settings → This device** to keep playing with voice, chat and the board.

[Fix call audio](troubleshooting.md) · [Set recording quality](recording.md#choose-a-quality-profile)
