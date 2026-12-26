import { features } from '../config';
import { make, type BackupMsg, type CopyMsg } from '../protocol/messages';
import type { BackupBody } from '../protocol/backup';
import { Backup } from './backup';
import { BackupHost } from './backupHost';
import type { BackupSettings } from './game';
import type { BackupFolder } from './backupFolder';
import { Copies } from './copies';
import { CopyQueue } from './copyQueue';
import { FileWorkspace } from './fileWorkspace';
import { FileProblem, FilesHost, GM_FILES, type FileDisk } from './files';
import { PersonalFiles } from './personalFiles';

interface Access {
  room: string;
  id: string;
  gm?: { files?: FileDisk; backups?: BackupFolder; game(): { backup?: BackupSettings } };
  playerGm?: string;
  verifiedGm?: () => string | null;
  canEdit(): boolean;
  online(id: string): boolean;
  send(id: string, msg: BackupMsg | CopyMsg): boolean;
  savingData(): boolean;
  congested(): boolean;
  changed(): void;
}

/** One table seat owns its queue. Changing folders invalidates local listings and
 * backup agreements, but must never move or cancel an already queued delivery. */
export class TableFiles {
  readonly workspace: FileWorkspace;
  readonly personal?: PersonalFiles;
  readonly backup?: Backup;
  readonly backupHost?: BackupHost;
  readonly copies?: Copies;
  readonly scope: string;
  private readonly gmHost?: FilesHost;
  private opened = false;
  private offered = false;

  constructor(private access: Access) {
    const { room, id, gm, playerGm, verifiedGm, changed, online, congested, savingData } = access;
    this.scope = JSON.stringify([room, id]);
    this.workspace = new FileWorkspace(() => this.folder(), changed, (...names) => this.backup?.localChange(...names));
    if (gm?.files) this.gmHost = new FilesHost(gm.files);
    else if (playerGm) {
      this.personal = new PersonalFiles(room, id, changed, async () => {
        if (this.storageBlocked) throw new Error(this.storageBlocked);
        await this.workspace.settled();
      }, (location, moved) => {
        this.backup?.useLocation(location, moved);
        this.workspace.resetLocation();
      });
    } else return;

    const ready = () => this.reachable && !this.personal?.busy;
    const send = (to: string, body: BackupBody) => access.send(to, make<BackupMsg>(id, { t: 'backup', ...body }));
    if (features.backup && playerGm && verifiedGm) {
      this.backup = new Backup(this.scope, {
        gm: verifiedGm, ready, savingData, congested, changed,
        send: (uuid, body) => uuid === verifiedGm() && send(playerGm, body),
        list: () => this.workspace.fileList(),
        read: async name => (await this.workspace.fileRead(name)).blob,
        save: (name, blob) => this.workspace.receive(name, blob),
        replace: (name, blob, base) => this.workspace.fileReplace(name, blob, base),
      });
    } else if (features.backup && gm?.backups) {
      this.backupHost = new BackupHost({
        folder: gm.backups, settings: () => gm.game().backup, member: online, congested, send, changed,
      });
    }
    this.copies = new Copies(id, new CopyQueue(this.scope), {
      online, ready, send: access.send, changed,
      save: async (name, blob) => { await this.workspace.receive(name, blob, true); },
    });
  }

  get backupNeedsLink() { return features.backup && !!this.personal && !this.access.verifiedGm; }
  get available() {
    // An admitted player keeps local editing during a GM reconnect.
    return !!this.gmHost || (!!this.personal && this.opened && this.access.canEdit());
  }
  get reachable() { return this.available && !!(this.gmHost ?? this.personal?.host); }
  get waitingForStorage() { return this.offered && !this.reachable; }
  get storageBlocked() {
    return this.workspace.storageBlocked || (this.backup?.busy ? 'Wait for recovery to finish.' : '');
  }

  private folder() {
    if (!this.available) throw new FileProblem('denied');
    if (this.personal?.busy) throw new Error('Wait for the storage change to finish.');
    const host = this.gmHost ?? this.personal?.host;
    if (!host) throw new Error('Open Files and choose where to save files first.');
    return { host, who: this.gmHost ? GM_FILES : this.access.id, gm: !!this.gmHost };
  }

  open() {
    if (this.opened || !this.copies) return;
    this.opened = true;
    void this.personal?.restore();
    void this.copies.start();
  }

  receive(uuid: string, msg: BackupMsg | CopyMsg) {
    if (msg.t === 'backup') return this.backup ? this.backup.receive(uuid, msg) : this.backupHost?.receive(msg.from, msg);
    if (msg.op === 'offer' && !this.reachable && !this.offered) {
      this.offered = true;
      this.access.changed();
    }
    this.copies?.receive(msg);
  }

  tick() {
    // The GM starts admitted. Start I/O on the first tick, outside React render.
    if (this.gmHost) this.open();
    this.copies?.tick();
    this.backup?.tick();
    this.backupHost?.tick();
  }

  stop() {
    this.copies?.stop();
    this.backup?.stop();
    this.backupHost?.stop();
  }
}
