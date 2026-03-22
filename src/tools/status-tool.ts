import type Database from "better-sqlite3";
import type { Statements } from "../store/database.js";

export interface StatusResult {
  project: string;
  indexed: boolean;
  files: number;
  symbols: number;
  sections: number;
  db_size_kb: number;
  languages: Array<{ language: string; count: number }>;
}

/**
 * Return project index status and stats.
 */
export function handleStatus(
  projectRoot: string,
  db: Database.Database,
  stmts: Statements
): StatusResult {
  const stats = stmts.getStats.get() as { file_count: number; symbol_count: number; section_count: number };

  // Get language breakdown
  const langQuery = db.prepare(`
    SELECT language, COUNT(*) as count
    FROM files
    GROUP BY language
    ORDER BY count DESC
  `);
  const languages = langQuery.all() as Array<{ language: string; count: number }>;

  // Get DB file size
  const dbSize = db.pragma("page_count", { simple: true }) as number;
  const pageSize = db.pragma("page_size", { simple: true }) as number;
  const dbSizeKb = Math.round((dbSize * pageSize) / 1024);

  return {
    project: projectRoot,
    indexed: stats.file_count > 0,
    files: stats.file_count,
    symbols: stats.symbol_count,
    sections: stats.section_count,
    db_size_kb: dbSizeKb,
    languages,
  };
}
