// Getting a picture ready for the chat, in the sender's browser.
//
// A still picture is scaled down and re-saved, because it travels peer to peer in small
// pieces and every viewer downloads it. Re-saving also drops what a camera wrote into the file. A GIF goes as it is (re-saving would lose the
// animation), up to a size limit. The message itself carries only a small preview.

import { IMAGE_TYPES, MAX_IMAGE_BYTES, type ChatImage } from '../state/chat';

const LONG_SIDE = 1600;
const THUMB_SIDE = 280;

export interface Picture {
  blob: Blob;
  image: ChatImage;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

function draw(source: ImageBitmap, longSide: number): HTMLCanvasElement {
  const scale = Math.min(1, longSide / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * A small PNG that is already compact goes as it is. A photo (JPEG, WebP) is always
 * saved again: the original file can say where and when it was taken.
 */
export const sendsOriginal = (type: string, bytes: number, savedBytes: number, longSide: number) =>
  type === 'image/png' && bytes <= savedBytes && longSide <= LONG_SIDE;

const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1).replace(/\.0$/, '');

/** Throws an Error with words for the person when the file cannot be sent. */
export async function preparePicture(file: Blob): Promise<Picture> {
  if (!IMAGE_TYPES.includes(file.type)) {
    const name = file instanceof File && file.name ? `“${file.name}” was not sent. ` : '';
    throw new Error(`${name}This is not a picture the chat can show (PNG, JPEG, WebP, GIF).`);
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This picture could not be read.');
  }
  try {
    const small = draw(bitmap, THUMB_SIDE);
    const thumb = small.toDataURL('image/jpeg', 0.6);
    let blob: Blob;
    let w = bitmap.width;
    let h = bitmap.height;
    if (file.type === 'image/gif') {
      if (file.size > MAX_IMAGE_BYTES) throw new Error(`This GIF is ${mb(file.size)} MB; the limit is ${mb(MAX_IMAGE_BYTES)} MB.`);
      blob = file;
    } else {
      const canvas = draw(bitmap, LONG_SIDE);
      w = canvas.width;
      h = canvas.height;
      // WebP keeps transparency and is small; JPEG where the browser cannot write WebP.
      const webp = await toBlob(canvas, 'image/webp', 0.85);
      const made = webp && webp.type === 'image/webp' ? webp : await toBlob(canvas, 'image/jpeg', 0.85);
      if (!made) throw new Error('This picture could not be prepared.');
      blob = sendsOriginal(file.type, file.size, made.size, Math.max(bitmap.width, bitmap.height)) ? file : made;
      if (blob.size > MAX_IMAGE_BYTES) throw new Error('This picture is too large to send.');
    }
    return { blob, image: { type: blob.type, w, h, bytes: blob.size, thumb } };
  } finally {
    bitmap.close();
  }
}

/** Is this a picture the chat shows (and shrinks before sending), rather than a file to download? */
export const isPicture = (file: Blob) => IMAGE_TYPES.includes(file.type);

/** Opens the browser's file dialog for one file of any kind (N4); null when the person closes it. */
export function chooseFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
