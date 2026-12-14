import "server-only";
import sharp from "sharp";
import { randomToken, sha256 } from "../security/crypto";
import { storage } from "./index";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "gif", "heif", "avif"]);

export class UploadError extends Error {}

export type StoredImage = { key: string; mimeType: string; sizeBytes: number; width: number; height: number; sha256: string };

/**
 * Validates an uploaded image by decoding it (not by trusting its name or MIME type),
 * then re-encodes it. Re-encoding strips EXIF/GPS metadata and any embedded payloads.
 */
export async function storeUploadedImage(
  file: File,
  opts: { visibility: "public" | "private"; folder: string; maxWidth?: number; format?: "webp" | "jpg" },
): Promise<StoredImage> {
  if (!(file instanceof File) || file.size === 0) throw new UploadError("Please choose an image file.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Image must be 5 MB or smaller.");
  const input = Buffer.from(await file.arrayBuffer());
  const originalHash = sha256(input);

  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: 40_000_000 }).metadata();
  } catch {
    throw new UploadError("That file is not a valid image.");
  }
  if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) {
    throw new UploadError("Only JPG, PNG, WEBP or HEIC images are allowed.");
  }

  const format = opts.format ?? "webp";
  let pipeline = sharp(input, { limitInputPixels: 40_000_000 }).rotate().resize({
    width: opts.maxWidth ?? 1600,
    withoutEnlargement: true,
  });
  pipeline = format === "webp" ? pipeline.webp({ quality: 85 }) : pipeline.jpeg({ quality: 88, mozjpeg: true });
  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

  const key = `${opts.visibility}/${opts.folder}/${randomToken(18)}.${format}`;
  const mimeType = format === "webp" ? "image/webp" : "image/jpeg";
  await storage.put(key, data, mimeType);
  return { key, mimeType, sizeBytes: data.length, width: info.width, height: info.height, sha256: originalHash };
}
