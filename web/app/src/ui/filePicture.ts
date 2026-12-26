import { cleanName, MAX_SHARED_BYTES } from '../state/files';
import { sizeText } from '../state/chat';

/**
 * A picture over the limit is made smaller (long side 3000 px, WebP or JPEG) rather than
 * refused: a phone photo of a handout is often 4 MB. A GIF cannot be (it would lose its
 * animation). Throws with words for the person when it still does not fit.
 */
async function fitPicture(file: Blob): Promise<Blob> {
  if (file.size <= MAX_SHARED_BYTES) return file;
  if (file.type === 'image/gif') throw new Error(`This GIF is ${sizeText(file.size)}; pictures can be up to ${sizeText(MAX_SHARED_BYTES)}.`);
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('This picture could not be read.');
  try {
    const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const make = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85));
    const webp = await make('image/webp');
    const out = webp?.type === 'image/webp' ? webp : await make('image/jpeg');
    if (!out || out.size > MAX_SHARED_BYTES) throw new Error(`This picture is too large, even made smaller (up to ${sizeText(MAX_SHARED_BYTES)}).`);
    return out;
  } finally {
    bitmap.close();
  }
}

/** The extension a picture made smaller is saved with. */
const extOfType = (type: string) => (type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : null);

export async function prepareFilePicture(file: File) {
  const blob = await fitPicture(file);
  const ext = blob === file ? null : extOfType(blob.type);
  const raw = cleanName(file.name || 'picture.png');
  const name = ext ? cleanName(raw.replace(/\.[^.]+$/, '') + '.' + ext) : raw;
  return { blob, name };
}
