import type Database from "better-sqlite3";
import type { Statements } from "../store/database.js";

export interface SearchResult {
  id: string;
  type: "symbol" | "section";
  name: string;
  score: number;
  // Symbol-specific
  kind?: string;
  file_path?: string;
  signature?: string;
  line_start?: number;
  line_end?: number;
  // Section-specific
  title?: string;
  level?: number;
  summary?: string;
}

/**
 * Unified search across code symbols and doc sections.
 * Uses FTS5 for keyword search with Porter stemming,
 * falls back to trigram for fuzzy matching.
 */
export function handleSearch(
  args: { query: string; type?: "symbol" | "section" | "all"; limit?: number; fuzzy?: boolean },
  db: Database.Database,
  stmts: Statements
): { results: SearchResult[]; query: string; strategy: string } {
  const limit = args.limit ?? 10;
  const searchType = args.type ?? "all";
  const query = args.query.trim();

  if (!query) {
    return { results: [], query, strategy: "empty" };
  }

  let results: SearchResult[] = [];
  let strategy = "fts5";

  // Try FTS5 first (keyword + stemming)
  try {
    // Build FTS5 query: escape special chars, add prefix matching
    const ftsQuery = buildFtsQuery(query);
    const rows = stmts.searchFts.all(ftsQuery, limit * 2) as Array<{
      entity_id: string;
      entity_type: string;
      name: string;
      score: number;
    }>;

    for (const row of rows) {
      if (searchType !== "all" && row.entity_type !== searchType) continue;

      const result = enrichResult(row.entity_id, row.entity_type as "symbol" | "section", row.name, row.score, stmts);
      if (result) results.push(result);
    }
  } catch {
    // FTS5 query syntax error — fall through to trigram
  }

  // If FTS5 returned too few results or fuzzy was requested, try trigram
  if ((results.length < 3 || args.fuzzy) && results.length < limit) {
    strategy = results.length > 0 ? "fts5+trigram" : "trigram";
    try {
      const trigramQuery = `"${query}"`;
      const rows = stmts.searchTrigram.all(trigramQuery, limit) as Array<{
        entity_id: string;
        name: string;
        score: number;
      }>;

      const existingIds = new Set(results.map((r) => r.id));
      for (const row of rows) {
        if (existingIds.has(row.entity_id)) continue;

        // Determine type from id format (sections have #level suffix)
        const type = row.entity_id.includes("#") ? "section" : "symbol";
        if (searchType !== "all" && type !== searchType) continue;

        const result = enrichResult(row.entity_id, type, row.name, row.score * 0.8, stmts);
        if (result) results.push(result);
      }
    } catch {
      // Trigram query failed — return what we have
    }
  }

  // Sort by score descending, limit
  results.sort((a, b) => b.score - a.score);
  results = results.slice(0, limit);

  return { results, query, strategy };
}

/**
 * Build a safe FTS5 query from user input.
 * Handles multi-word queries, camelCase splitting.
 */
function buildFtsQuery(query: string): string {
  // Split camelCase: parseDate → parse Date
  const expanded = query.replace(/([a-z])([A-Z])/g, "$1 $2");

  // Split on spaces, filter empty, add prefix matching
  const terms = expanded
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => `"${t}"*`);

  return terms.join(" OR ");
}

/**
 * Enrich a search result with full metadata from the appropriate table.
 */
function enrichResult(
  entityId: string,
  type: "symbol" | "section",
  name: string,
  score: number,
  stmts: Statements
): SearchResult | null {
  if (type === "symbol") {
    const sym = stmts.getSymbolById.get(entityId) as any;
    if (!sym) return null;
    return {
      id: entityId,
      type: "symbol",
      name: sym.name,
      score,
      kind: sym.kind,
      file_path: sym.file_path,
      signature: sym.signature,
      line_start: sym.line_start,
      line_end: sym.line_end,
    };
  }

  const sec = stmts.getSectionById.get(entityId) as any;
  if (!sec) return null;
  return {
    id: entityId,
    type: "section",
    name: sec.title,
    score,
    title: sec.title,
    level: sec.level,
    file_path: sec.file_path,
    summary: sec.summary,
  };
}
