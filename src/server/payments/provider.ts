import "server-only";

/**
 * Payment provider contract.
 * - "manual"  providers (Fonepay QR today): customer pays outside the site and uploads proof;
 *             staff verify by hand. Nothing is ever marked paid automatically.
 * - "gateway" providers (future eSewa / Khalti / Fonepay dynamic QR): would implement
 *             `initiate` + `verifyCallback`, and call the SAME approvePayment() service once the
 *             gateway's server-to-server verification succeeds.
 */
export type PaymentKind = "manual" | "gateway" | "wallet";

export interface PaymentProvider {
  id: string;
  kind: PaymentKind;
  displayName: string;
  /** Gateway only: create a payment session and return where to send the customer. */
  initiate?(input: { orderId: string; orderNumber: string; amountPaisa: number }): Promise<{ redirectUrl: string }>;
  /** Gateway only: verify a callback/webhook with the provider's API. Must never trust the browser. */
  verifyCallback?(request: Request): Promise<{ orderNumber: string; amountPaisa: number; reference: string; raw: unknown } | null>;
}

export const manualQrProvider: PaymentProvider = {
  id: "manual_qr",
  kind: "manual",
  displayName: "Manual QR payment (staff-verified)",
};

/** APINepal (Fonepay QR / eSewa / Khalti). The flow itself lives in ./gateway.ts. */
export const apiNepalProvider: PaymentProvider = {
  id: "apinepal",
  kind: "gateway",
  displayName: "APINepal online payment (confirmed automatically)",
};

/** Customer's store-credit wallet (src/server/wallet). Not something staff can create as a new method. */
export const walletProvider: PaymentProvider = {
  id: "wallet",
  kind: "wallet",
  displayName: "Wallet balance (paid instantly)",
};

const providers = new Map<string, PaymentProvider>([
  [manualQrProvider.id, manualQrProvider],
  [apiNepalProvider.id, apiNepalProvider],
  [walletProvider.id, walletProvider],
]);

export function registerPaymentProvider(provider: PaymentProvider) {
  providers.set(provider.id, provider);
}

export function getPaymentProvider(id: string): PaymentProvider | undefined {
  return providers.get(id);
}

export function listPaymentProviders(): PaymentProvider[] {
  return [...providers.values()];
}
