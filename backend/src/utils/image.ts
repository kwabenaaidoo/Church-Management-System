import { AppError } from './errors.js';

const SIGNATURES: Record<string, number[]> = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/webp': [0x52, 0x49, 0x46, 0x46],
};

/** Accepts a base64 data URL and checks the bytes really are the claimed image type. */
export function parseImage(dataUrl: string, maxBytes = 600_000) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new AppError(400, 'Upload a JPEG, PNG or WebP image.', 'INVALID_IMAGE');
  const mimeType = match[1];
  const data = Buffer.from(match[2], 'base64');
  if (data.length > maxBytes) throw new AppError(413, 'Image is too large.', 'IMAGE_TOO_LARGE');
  if (!SIGNATURES[mimeType].every((byte, i) => data[i] === byte)) {
    throw new AppError(400, 'The file is not a valid image.', 'INVALID_IMAGE');
  }
  return { mimeType, data: new Uint8Array(data) };
}
