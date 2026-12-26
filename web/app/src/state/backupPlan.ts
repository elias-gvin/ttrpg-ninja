import { MAX_LISTED, nameKey, type FileEntry } from './files';
import type { Entry, Version } from '../protocol/backup';

export interface Conflict { name: string; mine: Version; theirs: Version }
export interface Collection {
  files: ReadonlyArray<FileEntry>;
  versions: ReadonlyMap<string, Version>;
}

export function listing(entries: Entry[]) {
  const files = new Map<string, Version>(), older = new Map<string, Entry>(), gone: Entry[] = [];
  for (const f of entries) {
    if (f.state === 'gone') gone.push(f);
    else if (f.state === 'old') older.set(f.name, f);
    else files.set(f.name, f);
  }
  return { files, older, gone };
}

export const sameVersion = (local: Version, remote?: Version) => local.hash === remote?.hash;

export const emptyComparison = () => ({
  total: 0, bytes: 0, skipped: [] as string[], older: [] as Entry[],
  conflicts: [] as Conflict[], missing: [] as Version[], gone: [] as Entry[], confirmed: 0,
});

/** A missing name means deletion only after this location confirmed that exact version.
 * Omit agreements for a read-only check. No implicit permission to change either copy. */
export function compareFiles(local: Collection, remote: ReturnType<typeof listing>, bases?: ReadonlyMap<string, string>,
  choices?: ReadonlyMap<string, Conflict>) {
  const names = new Set(local.files.map(f => nameKey(f.name)));
  const uploads: { file: Version; base?: string }[] = [], drops: Version[] = [];
  const result = emptyComparison();
  // A choice applies only to the exact pair the player saw.
  const approved = new Map<string, Conflict>();
  result.total = local.files.length;
  result.skipped = local.files.filter(f => !local.versions.has(f.name)).map(f => f.name);
  result.older = [...remote.older.values()];
  const agreements = new Map<string, string | undefined>();
  for (const [name, file] of local.versions) {
    result.bytes += file.bytes;
    const theirs = remote.files.get(name);
    const choice = choices?.get(name);
    if (choice && choice.mine.hash === file.hash && choice.theirs.hash === theirs?.hash) approved.set(name, choice);
    if (sameVersion(file, theirs)) {
      result.confirmed++;
      if (bases && bases.get(name) !== file.hash) agreements.set(name, file.hash);
    } else if (theirs && (!bases || (bases.get(name) !== theirs.hash && !approved.has(name)))) {
      result.conflicts.push({ name, mine: file, theirs });
    } else if (bases) {
      uploads.push({ file, base: theirs?.hash });
    }
  }
  if (local.files.length < MAX_LISTED) {
    for (const file of remote.files.values()) {
      if (names.has(nameKey(file.name))) continue;
      if (bases?.get(file.name) === file.hash) drops.push(file);
      else result.missing.push(file);
    }
  }
  for (const f of remote.gone) {
    if (local.versions.get(f.name)?.hash !== f.hash) result.gone.push(f);
    if (!remote.files.has(f.name) && !names.has(nameKey(f.name)) && bases?.get(f.name) === f.hash) {
      agreements.set(f.name, undefined);
    }
  }
  return { result, uploads, drops, agreements, approved };
}
