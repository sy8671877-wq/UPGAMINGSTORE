import "server-only";
import { hash, verify } from "@node-rs/argon2";

// Argon2id with OWASP-recommended parameters.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// A real hash used to equalise timing when the user does not exist.
let dummyHash: Promise<string> | null = null;
export async function fakeVerify(password: string): Promise<false> {
  dummyHash ??= hash("timing-equaliser-password", OPTIONS);
  await verifyPassword(await dummyHash, password);
  return false;
}
