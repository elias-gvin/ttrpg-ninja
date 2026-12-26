import type { FileWorkspace } from './fileWorkspace';

/** Shared by the draft and the applied background, even after the dialog closes. */
export class CameraPicture {
  private writing?: Promise<string>;

  constructor(readonly file: File, public stored?: string) {}

  async save(files: Pick<FileWorkspace, 'saveLocalPicture'>): Promise<string> {
    if (this.stored) return this.stored;
    if (this.writing) return this.writing;
    // A name collision can change the entry name. Keep the actual saved name.
    this.writing = files.saveLocalPicture(this.file.name, this.file).then(entry => entry.name);
    try {
      this.stored = await this.writing;
      return this.stored;
    } finally { this.writing = undefined; }
  }
}
