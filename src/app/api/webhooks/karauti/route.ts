import { handleKarautiWebhook } from "@/server/fulfillment/auto-delivery";

// Karauti's signed order notifications. See src/server/fulfillment/auto-delivery.ts.
export async function POST(request: Request) {
  return handleKarautiWebhook(request);
}
