import "dotenv/config";
import { Client } from "pg";

// Tests sign in many times; reset rate-limit counters so the limiter doesn't block the suite.
// Never point E2E tests at a production database.
export default async function globalSetup() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query('DELETE FROM "RateLimit"');
  await client.end();
}
