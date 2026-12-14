import { handleApiNepalWebhook } from "@/server/payments/gateway";

// APINepal's signed server-to-server payment notification (IPN). See src/server/payments/gateway.ts.
export async function POST(request: Request) {
  return handleApiNepalWebhook(request);
}
