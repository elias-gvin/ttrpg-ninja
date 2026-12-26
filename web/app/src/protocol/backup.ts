// Both peers must validate the same wire format before touching a folder.
import { allowed, MAX_SHARED_BYTES, type FileEntry } from '../state/files';
import { validBlock, type Block } from '../state/transfer';

export const PAGE = 25;
export interface Version extends FileEntry { hash: string }
/** A file in the backup. `old`: the version from before its last change. `gone`: deleted by its owner at `since`. */
export interface Entry extends Version { state?: 'old' | 'gone'; since?: number }
export interface Limit { bytes: number; files: number }
/** Why the GM's page did not do what was asked. */
type Refusal = 'off' | 'space' | 'name' | 'changed' | 'failed';

export type BackupControl =
  | { op: 'probe' }
  /** The backup of the asking seat, in pages. Page 0 starts a new listing; the last one has no `more`. */
  | { op: 'index'; i: number; files: Entry[]; more?: true; limit?: Limit; off?: true }
  /** `base`: the version the sender believes is in the backup now; absent when it believes there is none. */
  | { op: 'put'; file: Version; token: string; base?: string }
  | { op: 'saved'; file: Version }
  /** The owner deleted this file. The backup sets it aside. */
  | { op: 'drop'; name: string; base: string }
  | { op: 'no'; why: Refusal; name?: string }
  | { op: 'request'; file: Version; state?: 'old' | 'gone' }
  | { op: 'restore'; file: Version; token: string };
export type BackupBody = Block | (BackupControl & { call: string });

export const isHash = (x: unknown) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const isId = (x: unknown) => typeof x === 'string' && x.length === 36;
/** The backup takes what one person may send another: notes, pictures and PDFs up to the sending size. */
export function eligible(f: FileEntry) {
  return !!f && typeof f === 'object' && typeof f.name === 'string' && allowed(f.name, false)
    && Number.isSafeInteger(f.bytes) && f.bytes >= 0 && f.bytes <= MAX_SHARED_BYTES
    && Number.isSafeInteger(f.at) && f.at >= 0;
}
const isVersion = (f: Version, keys = 4) => eligible(f) && isHash(f.hash) && Object.keys(f).length === keys;
const isEntry = (f: Entry) => f?.state === undefined ? isVersion(f)
  : f.state === 'old' ? isVersion(f, 5)
  : f.state === 'gone' && Number.isSafeInteger(f.since) && isVersion(f, 6);
/** Only what travels: a kept file without the GM's own bookkeeping. */
export const versionOf = ({ name, bytes, at, hash }: Version): Version => ({ name, bytes, at, hash });

export function validBackup(b: BackupBody): boolean {
  if (b?.op !== 'read' && b?.op !== 'data' && !isId(b?.call)) return false;
  switch (b?.op) {
    case 'probe': return true;
    case 'read': case 'data': return validBlock(b);
    case 'index':
      return Number.isSafeInteger(b.i) && b.i >= 0 && b.i < 100 && Array.isArray(b.files) && b.files.length <= PAGE
        && b.files.every(isEntry) && (b.more === undefined || b.more === true) && (b.off === undefined || b.off === true)
        && (b.limit === undefined || (Number.isSafeInteger(b.limit?.bytes) && Number.isSafeInteger(b.limit?.files)));
    case 'put': return isVersion(b.file) && (b.base === undefined || isHash(b.base)) && isId(b.token);
    case 'saved': return isVersion(b.file);
    case 'drop': return typeof b.name === 'string' && allowed(b.name, false) && isHash(b.base);
    case 'no':
      return ['off', 'space', 'name', 'changed', 'failed'].includes(b.why)
        && (b.name === undefined || (typeof b.name === 'string' && allowed(b.name, false)));
    case 'request':
      return isVersion(b.file) && (b.state === undefined || b.state === 'old' || b.state === 'gone');
    case 'restore': return isVersion(b.file) && isId(b.token);
    default: return false;
  }
}
