import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../env";

/**
 * Storage abstraction. Keys look like "public/products/abc.webp" or "private/payments/xyz.jpg".
 * - public/*  may be served to anyone via /media/[...key]
 * - private/* is ONLY served through authorised route handlers (payment screenshots)
 * Swap LocalDiskStorage for an S3/R2 implementation later without touching callers.
 */
export interface StorageProvider {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

const KEY_PATTERN = /^(public|private)\/[a-z0-9-]+\/[A-Za-z0-9_-]+\.(webp|jpg|png)$/;

export function isValidKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

class LocalDiskStorage implements StorageProvider {
  private root = path.resolve(env.storageDir);

  private resolve(key: string): string {
    if (!isValidKey(key)) throw new Error("Invalid storage key");
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Invalid storage path");
    return full;
  }

  async put(key: string, data: Buffer) {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data, { mode: 0o640 });
  }

  async get(key: string) {
    try {
      return await readFile(this.resolve(key));
    } catch {
      return null;
    }
  }

  async delete(key: string) {
    try {
      await unlink(this.resolve(key));
    } catch {
      /* already gone */
    }
  }
}

export const storage: StorageProvider = new LocalDiskStorage();

export function contentTypeForKey(key: string): string {
  if (key.endsWith(".webp")) return "image/webp";
  if (key.endsWith(".png")) return "image/png";
  return "image/jpeg";
}
