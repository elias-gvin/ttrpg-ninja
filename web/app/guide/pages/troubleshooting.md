# Troubleshooting

## The mic meter moves while I am muted

**Check mic** listens locally and can show a level even when your call microphone is off. Other participants and OBS cannot hear the local test. Choose **Stop** or leave the settings to end the test. Then check the mic button in the table controls and ask someone to listen. [Test devices](calls.md#test-your-microphone-and-speakers)

## I cannot join or use my camera

If the table reports a version mismatch, save drafts and reload the older tab. Try the same invitation again. If you were switching devices, keep the first device at the table until the switch succeeds. For an outdated OBS Browser source, refresh it between recordings.

Check that you have the latest personal link for your seat. Guests and spectators wait for the session, and GM approval may be enabled. An already open seat may ask you to confirm takeover. If camera or mic permission is denied, use your browser's site controls to change it, then reload. Use HTTPS for a remote game. A loopback link works only on the host computer.

If the table says **The GM's page could not be confirmed with your invitation**, the page that answers as the GM does not hold this game's key. If it stays after the GM has joined, ask the GM for a new link. As GM, this happens when `game.json` came back from an old backup or was repaired by hand and lost its keys. A link that opens **This invitation is incomplete** was cut short on the way. Copy the whole link again. [Move a game to another machine](game-master.md#move-a-game-to-another-machine)

Check [Low bandwidth mode](players.md#low-bandwidth-mode) at the top of the table or under **My settings → This device**. Turn it off and use the camera control to start video, or leave it on and play with voice and the board. If you cannot choose a folder on your browser, use browser storage as a player. The GM needs a desktop browser with folder access.

## Music plays but no one hears it

Ask a player to check their local music mute and **Low bandwidth mode**. As GM, check the selected input and **Table volume**. Choose the active tab and share its audio in the browser picker. For VLC, play into **TTRPG Music Output** and capture **TTRPG Music**. For the extension, open it on the playing tab for **Share audio**. Track details and cover art can disappear independently of the audio. [Music setup](music.md)

## OBS has music but no voices

1. Open **Game settings → Recording & Logs** and check the URL you used for the OBS Browser source. A **Music only** link has no voices.
2. Add **Sound only** for the mixed voices, music and shared audio, or use **Full table** with its built-in mix. If you keep individual voices, give each person exactly one active audio route.
3. In OBS, enable **Control audio via OBS** on the Browser source. Check whether each voice moves the meter while speaking, including the GM's. Check mute and tracks in the OBS mixer. Ask each participant to confirm their table mic is on.
4. Record 30 seconds and play the saved file. If you hear an echo, mute duplicate music or voice routes and use headphones.

[Set up an OBS scene](recording.md#build-a-scene-from-separate-feeds)

## A board or personal file is missing

Wait for the GM to reconnect if a board image or a chat attachment is still being fetched. If a folder is unavailable, restore the original folder permission. Save or download a board recovery draft or unsaved note text before reloading or clearing site data. On a new device, open **Files → Restore from GM backup** and restore the missing files while the GM is at the table. In **Low bandwidth mode** nothing is backed up until you choose **Back up now**. [Files and backup](files.md#back-up-to-the-gm)

## Report a problem

Choose **Report a problem** in **Settings** or **Game settings**. Add the expected result, what actually happened and the steps that reproduce it. You can paste a screenshot, remove it before exporting, and copy or save the report. Contact details are optional and screenshots stay on your device until you share them. Review the report and remove invitations and personal material before sending it yourself. [Privacy & Security](privacy.md)
