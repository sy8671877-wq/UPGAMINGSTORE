import "server-only";
import { db } from "@/server/db";
import { BotuwaError, getBotuwaConfig, lookupBotuwaPlayerName, parseNameCheck } from "./botuwa";
import { extractPlayer } from "./auto-delivery";

/**
 * Player-ID checks for games that support a name lookup (Botuwa nickname API).
 *  - verified:    the ID belongs to a real player (name returned)
 *  - invalid:     the ID is malformed or no player has it → the order must not go ahead
 *  - unavailable: the lookup service could not answer → we can't tell, the order may go ahead
 *  - off:         this game has no name check (or Botuwa is not set up)
 */
export type PlayerCheck =
  | { status: "verified"; playerName: string }
  | { status: "invalid"; message: string }
  | { status: "unavailable" }
  | { status: "off" };

export const WRONG_ID_MESSAGE = "No player found with this ID. Please check it and try again.";

// The customer's page checks the name first and the order checks it again a moment later: remember answers briefly.
const cache = new Map<string, { at: number; result: PlayerCheck }>();
const TTL_MS = 10 * 60_000;

export async function checkPlayer(nameCheckSpec: string | null | undefined, values: Record<string, string>): Promise<PlayerCheck> {
  const spec = parseNameCheck(nameCheckSpec);
  const config = getBotuwaConfig();
  if (!spec || !config) return { status: "off" };
  const fields = Object.entries(values)
    .slice(0, 10)
    .map(([key, value]) => ({ key: String(key).slice(0, 40), label: key, value: String(value ?? "").slice(0, 40) }));
  const player = extractPlayer(fields);
  if ("error" in player) return { status: "invalid", message: "Enter a valid ID (numbers only)." };
  if (spec.key === "mlbb" && !player.zoneId) return { status: "invalid", message: "Enter your Zone ID too." };

  const key = `${spec.kind}:${spec.key}:${player.playerId}:${player.zoneId ?? ""}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.result;
  let result: PlayerCheck;
  try {
    const res = await lookupBotuwaPlayerName(config, spec, player.playerId, player.zoneId);
    result = res.ok ? { status: "verified", playerName: res.playerName } : { status: "invalid", message: WRONG_ID_MESSAGE };
  } catch (err) {
    if (!(err instanceof BotuwaError)) console.error("[player-check]", err);
    return { status: "unavailable" }; // not cached: try again next time
  }
  if (cache.size > 2000) cache.clear();
  cache.set(key, { at: Date.now(), result });
  return result;
}

/** Refuses an order when any line has a player ID that the game says does not exist. */
export async function assertPlayersExist(items: { packageId: string; fields: Record<string, string> }[]): Promise<{ ok: true } | { ok: false; message: string }> {
  const packages = await db.productPackage.findMany({
    where: { id: { in: items.map((i) => i.packageId) } },
    select: { id: true, product: { select: { name: true, nameCheck: true } } },
  });
  const byId = new Map(packages.map((p) => [p.id, p.product]));
  for (const item of items) {
    const product = byId.get(item.packageId);
    if (!product?.nameCheck) continue;
    const res = await checkPlayer(product.nameCheck, item.fields);
    if (res.status === "invalid") return { ok: false, message: `${product.name}: ${res.message}` };
  }
  return { ok: true };
}
