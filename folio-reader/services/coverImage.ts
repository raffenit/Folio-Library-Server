import { Platform } from 'react-native';

// Formats every cover consumer (Kavita thumbnails, Audiobookshelf, browsers)
// handles reliably. Anything else (WebP, AVIF, GIF, BMP, HEIC…) is re-encoded.
const SAFE_MIME = /^image\/(jpe?g|png)$/i;

export function dataUrlMime(dataUrl: string): string | null {
  return dataUrl.match(/^data:([^;,]+)[;,]/)?.[1]?.toLowerCase() ?? null;
}

/** Strip the `data:<mime>[;params];base64,` prefix, tolerating extra params. */
export function stripDataUrlPrefix(dataUrl: string): string {
  const i = dataUrl.indexOf('base64,');
  return dataUrl.startsWith('data:') && i >= 0 ? dataUrl.slice(i + 'base64,'.length) : dataUrl;
}

/** Sniff the real format from the first bytes — servers often mislabel WebP. */
export function sniffImageMime(base64: string): string | null {
  const head = typeof atob === 'function' ? atob(base64.slice(0, 24)) : '';
  if (head.startsWith('\xFF\xD8\xFF')) return 'image/jpeg';
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.slice(4, 12).includes('ftyp')) return 'image/avif';
  return null;
}

export function needsTranscode(dataUrl: string): boolean {
  if (!dataUrl.startsWith('data:')) return false;
  const sniffed = sniffImageMime(stripDataUrlPrefix(dataUrl));
  const mime = sniffed ?? dataUrlMime(dataUrl) ?? '';
  return !SAFE_MIME.test(mime);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Decode with the browser and re-encode as JPEG (white background for transparency). */
async function transcodeToJpeg(dataUrl: string): Promise<string> {
  const img = new (globalThis as any).Image() as HTMLImageElement;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('This image format could not be decoded'));
    img.src = dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable for image conversion');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Turn any cover input (data URL, blob: URI, or remote URL) into something the
 * upload endpoints accept. On web, WebP and other non-JPEG/PNG images are
 * transcoded to JPEG; remote URLs are fetched through the same-origin proxy so
 * they can be inspected and converted too. Remote URLs that can't be fetched
 * are returned unchanged so the server-side proxy can still try.
 */
export async function prepareCoverForUpload(input: string): Promise<string> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return input;

  let dataUrl = input;
  if (input.startsWith('blob:')) {
    dataUrl = await blobToDataUrl(await (await fetch(input)).blob());
  } else if (/^https?:\/\//i.test(input)) {
    try {
      const res = await fetch(`/openlibrary-proxy?url=${encodeURIComponent(input)}`);
      if (!res.ok) return input;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') return input;
      dataUrl = await blobToDataUrl(blob);
    } catch {
      return input;
    }
  }
  return needsTranscode(dataUrl) ? transcodeToJpeg(dataUrl) : dataUrl;
}
