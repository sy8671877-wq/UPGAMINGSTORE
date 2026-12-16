// Wallet rules shared by the server and the UI. Amounts are paisa (1 NPR = 100 paisa).

export const WALLET_METHOD_CODE = "wallet";
export const WALLET_PROVIDER_ID = "wallet";

export const WALLET_MIN_TOPUP_PAISA = 10_00; // NPR 10
export const WALLET_MAX_TOPUP_PAISA = 50_000_00; // NPR 50,000 per top-up
export const WALLET_MAX_BALANCE_PAISA = 100_000_00; // NPR 1,00,000 a customer can fill up to themselves
/** Staff adjustments: any amount, kept well inside the database's number range (balances are 32-bit paisa). */
export const WALLET_MAX_ADJUST_PAISA = 1_00_00_000_00; // NPR 1 crore per adjustment
export const WALLET_HARD_MAX_BALANCE_PAISA = 2_00_00_000_00; // NPR 2 crore in one wallet
export const WALLET_MAX_OPEN_TOPUPS = 3; // unpaid top-ups a customer may have at once
export const WALLET_QUICK_AMOUNTS_NPR = [100, 500, 1000, 2000, 5000];

export const WALLET_TX_LABELS: Record<string, string> = {
  TOPUP: "Money added",
  PURCHASE: "Order payment",
  REFUND: "Refund",
  TOPUP_REFUND: "Top-up refunded",
  ADJUSTMENT: "Adjustment",
};
