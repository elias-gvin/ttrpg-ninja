# Game Master

## Create a game and invite people

Choose a workspace folder to store games, invitations, GM files, boards and logs. The game picker in **Game settings** opens existing games or creates a new one. Use **People** for seats, guest links and spectator links. A personal invitation can also give its holder access to the seat's available files, so send it individually.

- **Permanent player** has a reusable seat, a profile and personal files for that game. The seat can be active on one device at a time.
- **Guest** uses a shared link, waits for a session, and has no permanent files. The GM can require approval for guests and spectators in **People**. Approval is off by default.
- **Spectator** uses the spectator link, waits for the session and sees the published table. Spectators can comment to their own audience and optionally include the GM.
- **OBS** uses a separate recording link. It waits for the session and receives only its selected output.

In **People**, **Disconnect from table** lets the same player rejoin. Replace a personal link to invalidate the old link and keep the seat. Removing the seat retires it. Both ask first, because the person is cut off at once. Reset links in the relevant settings section if a shared link leaks. Revocation applies when the new access settings reach the table. [Privacy & Security](privacy.md)

Every link also lets its page check that it talks to your page and to nobody who took your place while you were away. You do nothing for this. A guest, spectator or OBS link copied before this check existed still works without it. Copy it once more to protect it.

## Start, leave and end

1. Use **Join table** for the call, chat and public dice before play. As soon as you choose **Start session**, the same table gains access to active-session features.
2. Switch between **Table** and **Game settings** during a session to adjust people, quality, appearance or recording links. The call and timer continue while you change views.
3. Use **End session** to close play for everyone. Regular participants can stay at the table. Guests and spectators are removed from play and OBS waits for the next start. Use **Leave table** to close your own connection.

If the GM's page goes quiet for some seconds, its tile says **reconnecting…**. The screen, the music and the people stay as they are, and chat and dice wait until the page is heard again. If the GM reloads, regular players can continue while connected. The GM can return to the same timer. Restart browser capture when prompted. If everyone who can keep the session alive disconnects, there is a two-minute return window. If regular players remain without the GM, the session warns at 25 minutes and ends at 30 minutes. Spectators and OBS do not extend either window.

## Prepare a map during play

Choose **Show → Prepare board privately**, or check **Board controls → Hide board from players** on a live map. While **Board hidden** is visible, the table sees a waiting message. Choose **Show to players** to reveal the [whole scene](board.md).

## Change appearance or workspace

Change your own layout, scale and appearance in **Settings** at the table. The GM can enforce a game theme in **Game settings → Appearance**, including colors and big avatars. An enforced theme applies to the game while your personal preference remains saved. Camera, mic, speakers and personal music volume belong to the browser on that device. A name and avatar belong to the game.

To move a workspace, choose **Leave table** to disconnect the GM, then choose **Workspace → Change folder…**. Choose **Copy existing files** to keep games and their contents in a new empty folder. Choose **Switch without copying** to open another workspace as it stands. Back up the folder before moving important games.

## Move a game to another machine

**Game settings → Game → Move to another machine…** shows both ways and the exact folder name. The app copies no files between machines by itself. The other machine needs a Chromium-based browser with a workspace folder.

- **The whole game.** Copy the folder `games/<game id>/` from your workspace into `games/` of the workspace on the other machine, then reload the page there. This brings people, links, files, the board and logs.
- **Only the GM's access.** Choose **Save game.json**. On the other machine open the game list, choose **+ New game**, then **Add its game.json…** and pick the file. This brings people and links. Files, the board and logs stay behind. If that game is already there, the app asks before it replaces its people, links and settings. Its files, board and logs stay.

The links you have sent keep working on both machines, because the keys behind them are in `game.json`. Do not create the game again on the other machine. A new game has new keys, and every link you sent stops working.

The table runs on one machine at a time. If it is still open on the first machine, the second says **The table is already open on another device**. Choose **Switch to this device**: the first machine leaves the table and the running session goes on with you. The players stay in it. Your chat so far, the board and the files come from the game folder on the machine you switched to, so a folder that was not copied starts empty. Show the board, share the screen and start music again after the switch. The session log continues in that folder.

The switch needs an answer from the first machine. If it is off or has no connection, the table opens on the second machine without the running session, and that session ends for the players. Start a new one. If the first machine is on but its page does not answer, the same message comes back: leave the table there first.

If you add, remove or re-invite people on one machine, take `game.json` back to the other the same way. Whoever has that file can run the game as the GM, so keep it private.

If **Game settings** says **This game has a new key**, the file `game.json` had lost its key and the app made a new one. Links you sent before may not accept your page as the GM. Copy every link again and send it out, also to OBS, then choose **I have sent new links**.

[Publish a board](board.md) · [Share music](music.md) · [Record a session](recording.md)
