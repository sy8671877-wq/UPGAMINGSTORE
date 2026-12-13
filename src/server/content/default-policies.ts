// Default policy text used until the administrator writes their own in Admin → Content → Policies.
// These are reasonable starting templates, NOT legal advice — have them reviewed for Nepalese law.
export function defaultPolicies(company: string, store: string, email: string) {
  const contact = email ? `email ${email}` : "use the contact details on our Contact page";
  return {
    privacy: `## Who we are
${company} ("${store}", "we") operates this website and sells digital gaming products in Nepal.

## What we collect
- Contact details you give us: name, email address and phone number.
- Game account identifiers needed to deliver your order (for example Player ID, Server/Zone ID or username). We never ask for game passwords.
- Payment proof you upload (screenshot and transaction reference) so our team can verify your payment.
- Basic technical data such as IP address and browser type, used for security and fraud prevention.

## How we use it
We use your information only to process and deliver orders, verify payments, provide support, prevent fraud and meet legal obligations. We do not sell your personal information.

## Who can see it
Payment screenshots and order details are visible only to authorised staff. We may share information with authorities where the law requires it.

## How long we keep it
Order and payment records are kept as long as required for accounting and legal purposes. You may ask us to delete your account; records we must keep by law will be retained.

## Your choices
You can view and update your profile in your account. To request deletion or a copy of your data, ${contact}.`,
    terms: `## About these terms
By placing an order on ${store}, operated by ${company}, you agree to these terms.

## Orders
- You are responsible for entering correct game account details. Top-ups delivered to the ID you entered are final.
- Prices are shown in Nepalese Rupees (NPR) and may change without notice. The price at the time you place your order applies.
- An order is confirmed only after our team manually verifies your payment.

## Payment
Payments are made by Fonepay QR. You must pay the exact amount shown and upload genuine proof of payment. Submitting false or edited payment proof will result in cancellation and may be reported.

## Delivery
Orders are delivered manually by our team, usually within the time shown on each product during support hours. Delivery times are estimates, not guarantees.

## Accounts
Keep your password secure. We may suspend accounts involved in fraud, abuse or chargebacks.

## Trademarks
Game names and logos belong to their respective owners. ${store} is an independent reseller and is not affiliated with any game publisher.

## Contact
For any question about these terms, ${contact}.`,
    refund: `## When you get a refund
- If we cannot deliver your order (for example the package is unavailable), you will receive a full refund.
- If you paid but your payment proof cannot be matched to a payment we received, contact us with your bank statement so we can investigate.
- Duplicate payments for the same order are refunded.

## When refunds are not possible
- Top-ups already delivered to the game ID you entered cannot be reversed, including when the ID was entered incorrectly.
- Gift card codes that have been revealed or delivered cannot be refunded.

## How refunds are made
Refunds are processed manually by our team to the original payment account or another account you confirm with us, usually within 3–7 working days after approval. You'll see the refund on your order page.

## How to request
${contact.charAt(0).toUpperCase() + contact.slice(1)} with your order number and the reason for the request.`,
  };
}
