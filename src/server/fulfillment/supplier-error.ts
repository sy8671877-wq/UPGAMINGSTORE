/**
 * An error from a top-up automation service (Botuwa, Karauti).
 *  - retryable = true: the outcome is UNKNOWN (timeout, 5xx, rate limit). The same request may be
 *    sent again with the same reference; never treat it as failed and never buy with a new reference.
 *  - retryable = false: a definite refusal. The service says nothing was ordered.
 */
export class SupplierApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "SupplierApiError";
  }
}
