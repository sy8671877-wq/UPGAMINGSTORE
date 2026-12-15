import { handleBotuwaWebhook } from "@/server/fulfillment/auto-delivery";

// Botuwa's signed order notifications. See src/server/fulfillment/auto-delivery.ts.
export async function POST(request: Request) {
  return handleBotuwaWebhook(request);
}
