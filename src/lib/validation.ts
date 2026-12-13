import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().max(120).email("Enter a valid email address.");
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+?977[- ]?)?9[78]\d{8}$|^\+?[0-9 -]{7,15}$/, "Enter a valid phone number.");
export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters.")
  .max(128, "Password is too long.")
  .regex(/[A-Za-z]/, "Password must include a letter.")
  .regex(/[0-9]/, "Password must include a number.");
export const nameSchema = z.string().trim().min(2, "Enter your full name.").max(80);

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(128),
});

export const cartLineSchema = z.object({
  packageId: z.string().min(1).max(40),
  quantity: z.coerce.number().int().min(1).max(100),
  fields: z.record(z.string().max(60), z.string().max(200)).default({}),
});

export const checkoutSchema = z.object({
  idempotencyKey: z.string().uuid(),
  customerName: nameSchema,
  customerEmail: emailSchema,
  customerPhone: phoneSchema,
  paymentMethod: z.string().min(1).max(40),
  couponCode: z.string().trim().toUpperCase().max(40).optional().or(z.literal("")),
  customerNote: z.string().trim().max(500).optional().or(z.literal("")),
  agree: z.literal(true, { message: "Please accept the terms and refund policy." }),
  items: z.array(cartLineSchema).min(1, "Your cart is empty.").max(20),
});

export const paymentProofSchema = z.object({
  orderNumber: z.string().trim().max(40),
  accessToken: z.string().max(200).optional(),
  transactionReference: z.string().trim().min(4, "Enter the transaction ID / reference.").max(80),
  payerName: z.string().trim().max(80).optional().or(z.literal("")),
  payerPhone: z.string().trim().max(20).optional().or(z.literal("")),
});

export const trackSchema = z.object({
  orderNumber: z.string().trim().toUpperCase().max(40),
  contact: z.string().trim().toLowerCase().max(120),
});

export type FormState = {
  ok?: boolean;
  message?: string;
  errors?: Record<string, string>;
  redirectTo?: string;
};

export function zodErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
