# Files and backup

## Save personal files

Your working files live on your device. Each permanent player has a separate collection for each game. Guests and spectators can join without setting up files.

1. Open **Files** when you need it. Choose **Choose folder…** where supported or **Use this browser** on any device. Clearing site data can erase browser files and pending sends.
2. Check **Back up my files to the GM** before adding anything private. The GM can read those copies. You can turn backup off here or later in **File settings**.
3. Choose **New note** for a Markdown note or character sheet. **Add files…** accepts pictures, PDFs and Markdown notes up to 10 MB each. GMs can also keep larger PDFs, boards and music locally. Hover over **Add files…** or drag a file over the panel to see the limits.
4. **Saved on this device** confirms the local save. **✓ GM** beside a file means the GM has confirmed this version. Without a check, its backup is unconfirmed. If saving fails, download or copy your text before leaving. **Versions** restores earlier text to a separate file. For long notes, choose **Read** to preview and **Edit** to keep writing.

Close the file and choose **File settings → Files & Storage → Change file location…** to switch folders. **Copy files and switch** copies files, versions and removed files to an empty destination. **Use destination as it is** opens what’s already there. Your original files stay where they were. The two locations change independently. If you lose permission, choose **Reconnect folder**.

**Export all files** in the same settings saves your files and earlier note versions as a ZIP, including on phones. It excludes removed files. Keep this archive private. If the files and their history approach 4 GB, copy the folder instead. They may exceed the size of one ZIP export.

## Open a GM map

During play, choose an Excalidraw file and confirm **Open on the board**. This replaces the working scene and leaves the file intact. A closed board opens privately. If the board is already live, select **Board controls → Hide board from players** first to [prepare the map in private](board.md).

## Send a copy

1. Save and close a file. Choose **Send a copy**, select one or more recipients and choose **Send**. They get the version you chose, even if you edit your file later. You can send notes, pictures and PDFs up to 10 MB each.
2. An offline recipient can accept when you are both back at the table with Files set up. Return in the **same sending browser**. You can cancel undelivered copies under **Pending sends**. No active session is required.
3. The recipient sees the sender, name and size. **Accept copy** saves an independent file. If the name is taken, both files are kept. **Decline** saves nothing and tells the sender. The receipt disappears after five seconds. **New** stays until you open the file.

Recipients can edit, export or back up their own copy. **Their GM backup may include what you sent**, even if you turned yours off.

The GM can recover files saved by earlier versions from `games/<game id>/files/<seat id>/`. Use **Add files…** and **Send a copy** to return them to the player.

## Back up to the GM

The GM keeps readable copies in the campaign folder. Each browser remembers your backup choice for this seat. On a new device, check it again. Backup starts on when available. It runs while both you and the GM are at the table. The GM’s own files have no automatic backup. Turning backup off stops uploads from this device. Earlier GM copies may remain.

- **Waiting for GM** means your local files are still available. Return together to complete backup or recovery.
- In **Low bandwidth mode**, choose **Back up now** to send pending changes.
- For a partial backup, open **Restore from GM backup** to see skipped files or errors. Notes, pictures and PDFs have size limits. A full backup folder or a name that differs only in capital letters can also prevent a backup. **Last complete backup** shows when all eligible local files were confirmed with none skipped.
- If the app asks for a new personal link, the current link cannot verify the GM. Ask the GM to copy your link again from **Game settings → People**. You can still play with the old link.

### Restore from GM backup

Switching devices moves your seat. Your files stay on the original device. On the new device, choose a file location and open **Files → Restore from GM backup** while the GM is at the table. If backup is off, choose **Check for GM backups**. This leaves uploads off.

- **Missing files** can be restored together or individually. If space is limited, choose the files you need first.
- If versions differ, **Restore from GM backup** shows both dates and sizes. **Keep both** saves the GM copy separately. The other actions explicitly replace either the local file or the GM backup. With uploads off, you can still save the GM copy separately.
- **Delete file** moves the local file to `removed-files`. The next successful backup can move the matching GM copy to **Deleted files**. Up to 100 deleted files per seat remain recoverable for up to 30 days. Even with an empty file list, check **Restore from GM backup → Deleted files**. Other devices keep their copies and can back them up again.
- **Previous versions** restores the last GM copy before a change as a separate file. The editor’s **Versions** shows local note history.

### Manage the campaign folder

As GM, open **Game settings → Files & Storage → Backups of players’ files** to see how much each seat uses, set storage per seat or stop accepting uploads. The default is 100 MB per seat. Each seat can back up to 500 files. The same 10 MB per file applies to sent copies and backups. Previous and deleted copies use extra space.

You are responsible for preserving the entire campaign folder. Player backups are ordinary files under `games/<game>/backups/`, one folder per seat. Removing a seat leaves its folder behind. Expired files are cleared when the player next connects, so check the folders of players who have left.

[How storage affects privacy](privacy.md#files-and-backups) · [Move a campaign](game-master.md#move-a-game-to-another-machine)
