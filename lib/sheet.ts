import type { FaqItem } from "./types";

const CACHE_TTL_MS = 60_000;

type SheetCache = {
  items: FaqItem[];
  fetchedAt: number;
};

// Module-level cache — persists for the lifetime of the serverless function
// instance. Not shared across instances/regions, which is fine: worst case
// is an extra fetch on a cold instance.
let cache: SheetCache | null = null;

/**
 * Minimal RFC-4180-ish CSV parser. Handles quoted fields, escaped quotes
 * ("") and commas/newlines inside quotes — enough for Google Sheets'
 * "Publish to web as CSV" export.
 */
function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const text = csv.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function rowsToFaqItems(rows: string[][]): FaqItem[] {
  if (rows.length === 0) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const questionIdx = header.indexOf("question");
  const answerIdx = header.indexOf("answer");
  const categoryIdx = header.indexOf("category");

  if (questionIdx === -1 || answerIdx === -1) {
    console.error("[sheet] CSV header missing required 'question'/'answer' columns", header);
    return [];
  }

  const items: FaqItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const question = (r[questionIdx] ?? "").trim();
    const answer = (r[answerIdx] ?? "").trim();
    if (!question || !answer) continue;

    const category = categoryIdx !== -1 ? (r[categoryIdx] ?? "").trim() : "";
    items.push({ question, answer, category: category || undefined });
  }

  return items;
}

async function fetchFaqFromSheet(): Promise<FaqItem[]> {
  const url = process.env.SHEET_CSV_URL;
  if (!url) {
    throw new Error("SHEET_CSV_URL is not set");
  }

  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Sheet fetch failed: ${res.status} ${res.statusText}`);
  }

  const csv = await res.text();
  return rowsToFaqItems(parseCsv(csv));
}

/**
 * Returns the current FAQ list, cached in-memory for CACHE_TTL_MS.
 * On fetch/parse failure, falls back to the last good cache if one exists;
 * otherwise rethrows so the caller can fall back to default_reply.
 */
export async function getFaqItems(): Promise<FaqItem[]> {
  const now = Date.now();

  if (cache && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.items;
  }

  try {
    const items = await fetchFaqFromSheet();
    cache = { items, fetchedAt: now };
    return items;
  } catch (error) {
    console.error("[sheet] fetch/parse failed", error);
    if (cache) {
      console.warn("[sheet] falling back to stale cache", {
        cacheAgeMs: now - cache.fetchedAt,
      });
      return cache.items;
    }
    throw error;
  }
}

export function formatFaqForPrompt(items: FaqItem[]): string {
  return items.map((item) => `Q: ${item.question}\nA: ${item.answer}`).join("\n\n");
}
