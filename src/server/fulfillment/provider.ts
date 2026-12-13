import "server-only";

/**
 * Fulfilment provider contract. MANUAL is the default for every product: after a payment is
 * approved, staff deliver the top-up outside the website and update the order status by hand.
 *
 * A future supplier API (e.g. a game-credit wholesaler) implements `fulfill` and is selected per
 * product via Product.fulfillmentMode = AUTOMATIC + Product.fulfillmentProvider = "<id>".
 */
export type FulfillmentItem = {
  orderItemId: string;
  orderNumber: string;
  productName: string;
  packageName: string;
  supplierProductCode: string | null;
  quantity: number;
  fields: { key: string; label: string; value: string }[];
};

export type FulfillmentResult =
  | { status: "manual_required" }
  | { status: "submitted"; supplierReference: string }
  | { status: "delivered"; supplierReference: string; message?: string }
  | { status: "failed"; error: string };

export interface FulfillmentProvider {
  id: string;
  fulfill(item: FulfillmentItem): Promise<FulfillmentResult>;
}

export const manualFulfillment: FulfillmentProvider = {
  id: "manual",
  async fulfill() {
    return { status: "manual_required" };
  },
};

const providers = new Map<string, FulfillmentProvider>([[manualFulfillment.id, manualFulfillment]]);

export function registerFulfillmentProvider(p: FulfillmentProvider) {
  providers.set(p.id, p);
}

export function getFulfillmentProvider(id: string): FulfillmentProvider {
  return providers.get(id) ?? manualFulfillment;
}
