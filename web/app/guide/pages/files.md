# Files and backup

## Save personal files

1. Open **Files**. A permanent player can keep the collection in browser storage or, in browsers supporting folder access, choose a local folder. Opening the table does not require this choice.
2. Choose **Note** for a Markdown note or character sheet. Use **Add files…** for supported pictures, PDFs and notes. GMs can also add board and music files. The **File limits** section shows accepted types and sizes.
3. Wait for the editor to finish saving. **Versions** restores earlier text and preserves the current version separately. Use **Download** or copy the text if a save fails.
4. Close the file before choosing **Change storage…** in **Files** or **Files → File settings → Files & Storage**. **Copy existing files** copies the collection and versions into an unused destination. **Switch without copying** opens the destination as it stands. If permission was revoked, reconnect the original folder.
5. To keep your own copy of everything, choose **Files → File settings → Files & Storage → Export all files**. It saves all your files and the earlier versions of your notes as one `.zip` file. This also works on a phone. Files you removed are not included.

## Open a GM map

During play, choose an Excalidraw file and confirm **Open on the board**. This replaces the working scene and leaves the file intact. A closed board opens privately. If the board is already live, select **Board controls → Hide board from players** first to [prepare the map in private](board.md).

## Send a copy or import from the GM

Save and close a file, choose **Send**, then choose the recipients. The copy contains the version you sent. A queued handout is kept on your sending device until both sides are reachable. Check **Outbox** for pending delivery or to cancel it. A recipient can edit the delivered copy independently.

A file someone sends you waits for your answer in **Files**: it shows who sent it, its name and its size. **Accept** saves it into your files. **Reject** saves nothing, and the sender is told. Nothing is downloaded before you accept.

Where legacy GM-hosted files are available, open **Import from GM** to bring over selected files. Matching names are preserved separately. The GM sees their own collection and any copies sent to them.

## Back up to the GM

A permanent player’s files are copied to the GM’s game folder while the player and the GM are both at the table. Nothing else holds a copy: players do not store files for each other, and the GM’s own files are not backed up.

The backup needs a personal link that can check the GM’s page. An older link, made before the app had this check, cannot. It backs nothing up and says: **To back up your files to the GM, ask the GM for a new personal link.** As a GM, copy each player’s personal link again from **Game settings → People** and send it. The old link keeps working for everything else.

**The GM can read these files.** They are ordinary files in the GM’s folder, not encrypted. Keep out anything the GM must not see, or switch the backup off under **Files → File settings → Files & Storage → Backup to the GM**. Switching it off leaves the backup already with the GM as it is.

The same place shows what the backup did:

- **Last complete backup** is the last time the GM had all your files as they were.
- A file that is too large, or not a note, picture or PDF, is not backed up and is named. So is a file the GM has no room for, and a file whose name the backup already has in other capital letters (`sheet.md` beside `Sheet.md`). By default the GM keeps up to 100 MB and 100 files for each seat.
- **In Low bandwidth mode** nothing is sent until you choose **Back up now**.
- **On a new device**, open your personal link, choose where your files live, and choose **Restore all my files**. The same is offered after you choose another folder on the same device.
- **A file you deleted** stays in the backup for 30 days. Open **Deleted files** to restore it. The backup keeps the last 100 deleted files of a seat.
- **Earlier versions** keeps one version from before the last change of each file. **Restore the version from before the last change** brings it back as a separate file.
- **A file that differs** here and in the backup is never decided for you. This happens when you changed it on two devices. Choose **Keep mine**, **Keep the other** or **Keep both**. The newer one is marked.
- **Two devices are not kept the same.** The app never deletes a file on a device by itself. If you delete a file on your phone, your laptop still has its own copy and backs it up again the next time it is at the table.

As a GM, see who backs up and how much under **Game settings → Files & Storage → Backups of players’ files**. There you can stop taking backups or change the room for each seat. The files are in `games/<game>/backups/`, one folder per seat. The app does not open them. Earlier versions and deleted files take disk space on top of that room. Old deleted files are cleared when their player next sits down, so the folder of a player who left the game stays until you delete it.

A phone or a browser without a folder can also save everything as one file: see [Export all files](#save-personal-files).

[How storage affects privacy](privacy.md#files-and-backups) · [Change the GM workspace](game-master.md#change-appearance-or-workspace)
