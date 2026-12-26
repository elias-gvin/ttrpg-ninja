# Game Master

## Create a game and invite people

Choose a workspace folder to store games, invitations, GM files, boards and logs. The game picker in **Game settings** opens existing games or creates a new one. Use **People** for seats, guest links and spectator links. A personal invitation can also give its holder access to the seat's available files, so send it individually.

- **Permanent player** has a reusable seat, a profile and personal files for that game. The seat can be active on one device at a time.
- **Guest** uses a shared link, waits for a session, and has no permanent files. The GM can require approval for guests and spectators in **People**. Approval is off by default.
- **Spectator** uses the spectator link, waits for the session and sees the published table. Spectators can comment to their own audience and optionally include the GM.
- **OBS** uses a separate recording link. It waits for the session and receives only its selected output.

In **People**, **Disconnect from table** lets the same player rejoin. Replace a personal link to invalidate the old link and keep the seat. Removing the seat leaves its backups in your campaign folder. A new seat with the same name cannot restore them. Both ask first, because the person is cut off at once. Reset links in the relevant settings section if a shared link leaks. Revocation applies when the new access settings reach the table. [Privacy & Security](privacy.md)

Every link also lets its page check that it talks to your page and to nobody who took your place while you were away. You do nothing for this. A guest, spectator or OBS link copied before this check existed still works without it. Copy it once more to protect it.

## Start, leave and end

1. Use **Join table** for the call, chat and public dice before play. As soon as you choose **Start session**, the same table gains access to active-session features.
2. Switch between **Table** and **Game settings** during a session to adjust people, quality, appearance or recording links. The call and timer continue while you change views.
3. Use **End session** to close play for everyone. Regular participants can stay at the table. Guests and spectators are removed from play and OBS waits for the next start. Use **Leave table** to close your own connection.

If the GM's page goes quiet for some seconds, its tile says **reconnecting…**. The screen, the music and the people stay as they are, and chat and dice wait until the page is heard again. If the GM reloads, regular players can continue while connected. The GM can return to the same timer. Restart browser capture when prompted. If everyone who can keep the session alive disconnects, there is a two-minute return window. If regular players remain without the GM, the session warns at 25 minutes and ends at 30 minutes. Spectators and OBS do not extend either window.

## Send character sheets before play

Choose **Join table → Files → Add files…**. Select **Send a copy** for a sheet and choose its player, even if they are offline. Return to this table using this browser so they can accept when they join. [How pending sends work](files.md#send-a-copy)

## Prepare a map during play

Choose **Show → Prepare board privately**, or check **Board controls → Hide board from players** on a live map. While **Board hidden** is visible, the table sees a waiting message. Choose **Show to players** to reveal the [whole scene](board.md).

## Change appearance or workspace

Change your own layout, scale and appearance in **Settings** at the table. In **Game settings → Appearance**, the GM can enforce a theme and choose whether to show large avatars when cameras are off. New games start with large avatars enabled. Existing games keep their setting. An enforced theme applies to the game while your personal preference remains saved. Camera, mic, speakers and personal music volume belong to the browser on that device. A name and avatar belong to the game.

To move a workspace, choose **Leave table** to disconnect the GM, then choose **Workspace → Change folder…**. Choose **Copy files and switch** to keep games and their contents in a new empty folder. Choose **Use destination as it is** to open another workspace as it stands. Back up the folder before moving important games.

## Move a game to another machine

You are responsible for keeping a private backup of the campaign folder. **Game settings → Files & Storage → Campaign backup & transfer** shows the exact folder. Use a Chromium-based browser with a workspace on the other computer.

1. Leave the table and close the campaign.
2. Copy the whole `games/<game id>/` folder into the other workspace’s `games/` folder. This preserves invitations, settings, files, player backups, board and logs. Keep pending sends in mind. They stay in the original browser.
3. Reload the app there and open the existing game. The two folders change independently. Pick one to keep using.

**Advanced · Transfer GM access only** lets you save `game.json`. Anyone with this file can host as GM. On the other machine choose **+ New game → Advanced · Transfer GM access only → Import game.json…**. Importing supplies people, links and settings. It asks before replacing an existing game's settings and leaves local files, backups, board and logs in place. If you change invitations, take the updated file back before using the original computer again.

If the table is already running elsewhere, **Continue hosting here** asks that device to hand over the session. Players stay in the session. Chat history, files, backups and board come from the destination folder. Logs continue there. Show the board, share your screen and start music again. If the switch fails, check the old device and retry. Opening without a handover can end the running session for players.

If **Game settings** says **This game has a new key**, the file `game.json` had lost its key and the app made a new one. Links you sent before may not accept your page as the GM. Copy every link again and send it out, also to OBS, then choose **I have sent new links**.

[Publish a board](board.md) · [Share music](music.md) · [Record a session](recording.md)
