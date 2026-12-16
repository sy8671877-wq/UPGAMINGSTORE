import type { Thing, WithContext } from "schema-dts";

/**
 * Structured data for search engines, rendered as a plain <script type="application/ld+json">
 * (as the Next.js JSON-LD guide recommends; next/script is for executable code).
 * "<" is escaped so text from the database can never close the script tag.
 */
export function JsonLd<T extends Thing>({ data }: { data: WithContext<T> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
