import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export const env = {
  get databaseUrl() {
    return required("DATABASE_URL");
  },
  get appUrl() {
    return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  },
  get storageDir() {
    return process.env.STORAGE_DIR ?? "./storage";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get trustProxy() {
    return process.env.TRUST_PROXY === "true";
  },
  smtp: {
    get host() {
      return process.env.SMTP_HOST;
    },
    get port() {
      return Number(process.env.SMTP_PORT ?? 587);
    },
    get user() {
      return process.env.SMTP_USER;
    },
    get pass() {
      return process.env.SMTP_PASS;
    },
    get from() {
      return process.env.SMTP_FROM ?? "UP Gaming Store <no-reply@localhost>";
    },
  },
};
