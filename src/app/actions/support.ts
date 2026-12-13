"use server";
import { z } from "zod";
import { emailSchema, nameSchema, zodErrors, type FormState } from "@/lib/validation";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

const schema = z.object({
  name: nameSchema,
  email: emailSchema,
  phone: z.string().trim().max(20).optional(),
  orderNumber: z.string().trim().toUpperCase().max(40).optional(),
  subject: z.string().trim().min(3, "Add a short subject.").max(120),
  message: z.string().trim().min(10, "Tell us a little more (10+ characters).").max(3000),
  website: z.string().max(0).optional(), // honeypot
});

export async function contactAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  try {
    await enforceRateLimit(RATE_LIMITS.contact);
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, message: e.message };
    throw e;
  }
  const user = await getCurrentUser();
  const { website: _hp, ...data } = parsed.data;
  await db.supportMessage.create({ data: { ...data, phone: data.phone || null, orderNumber: data.orderNumber || null, userId: user?.id ?? null } });
  return { ok: true, message: "Thanks! Your message has been received. Our team will get back to you by email or phone." };
}
