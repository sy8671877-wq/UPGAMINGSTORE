/**
 * Create or promote an administrator.
 *   npm run admin:create -- --email owner@example.com --name "Store Owner" [--role super_admin]
 * The password is read from the ADMIN_PASSWORD env var or prompted (hidden) on the terminal.
 */
import { hash } from "@node-rs/argon2";
import { createInterface } from "node:readline";
import { prisma } from "./prisma-script-client";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function promptHidden(question: string): Promise<string> {
  // Print the question ourselves first: some Node/terminal versions never show
  // the readline prompt once output is muted.
  process.stdout.write(`${question}\n(typing is hidden — type it and press Enter)\n`);
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const out = rl as unknown as { _writeToOutput: (s: string) => void };
  out._writeToOutput = () => {};
  return new Promise((resolve) => {
    rl.question("", (answer) => { rl.close(); process.stdout.write("\n"); resolve(answer); });
  });
}

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  const name = arg("name") ?? "Store Admin";
  const roleName = arg("role") ?? "super_admin";
  if (!email) throw new Error("Usage: npm run admin:create -- --email you@example.com [--name \"Name\"] [--role super_admin|admin|support]");
  const role = await prisma.role.findUnique({ where: { name: roleName } });
  if (!role) throw new Error(`Role ${roleName} not found. Run "npm run db:seed" first.`);
  const password = process.env.ADMIN_PASSWORD ?? (await promptHidden("Password (min 12 chars): "));
  if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new Error("Use at least 12 characters with letters and numbers.");
  const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, name, passwordHash, roleId: role.id },
    update: { roleId: role.id, passwordHash, isActive: true },
  });
  await prisma.session.deleteMany({ where: { userId: user.id } });
  console.log(`✔ ${email} is now ${role.label}.`);
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); }).finally(() => prisma.$disconnect());
