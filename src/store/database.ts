import Database, { type Statement as BetterSqlite3Statement } from "better-sqlite3";

export type { BetterSqlite3Statement };
import { existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";

const SCHEMA_VERSION = 1;

export interface SymbolRow {
  id: string;
  file_path: string;
  name: string;
  qualified_name: string;
  kind: string; // function | class | method | interface | type | enum | variable | export
  language: string;
  signature: string;
  line_start: number;
  line_end: number;
  byte_start: number;
  byte_end: number;
  parent_id: string | null;
  doc_comment: string | null;
}

export interface SectionRow {
  id: string;
  file_path: string;
  title: string;
  level: number;
  parent_id: string | null;
  byte_start: number;
  byte_end: number;
  summary: string | null;
}

export interface FileRow {
  path: string;
  hash: string;
  size: number;
  language: string;
  indexed_at: string;
}

export function getDbPath(projectRoot: string): string {
  const hash = createHash("sha256").update(projectRoot).digest("hex").slice(0, 16);
  const dirName = `${projectRoot.split("/").pop()}-${hash}`;
  const dir = join(homedir(), ".contextlens", dirName);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return join(dir, "index.db");
}

export function openDatabase(dbPath: string): Database.Database {
  const db = new Database(dbPath);

  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("cache_size = -64000"); // 64MB cache
  db.pragma("foreign_keys = ON");

  const version = db.pragma("user_version", { simple: true }) as number;

  if (version < SCHEMA_VERSION) {
    migrate(db, version);
  }

  return db;
}

function migrate(db: Database.Database, fromVersion: number): void {
  db.transaction(() => {
    if (fromVersion < 1) {
      // Core tables
      db.exec(`
        CREATE TABLE IF NOT EXISTS files (
          path TEXT PRIMARY KEY,
          hash TEXT NOT NULL,
          size INTEGER NOT NULL,
          language TEXT NOT NULL DEFAULT 'unknown',
          indexed_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS symbols (
          id TEXT PRIMARY KEY,
          file_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
          name TEXT NOT NULL,
          qualified_name TEXT NOT NULL,
          kind TEXT NOT NULL,
          language TEXT NOT NULL,
          signature TEXT NOT NULL DEFAULT '',
          line_start INTEGER NOT NULL,
          line_end INTEGER NOT NULL,
          byte_start INTEGER NOT NULL,
          byte_end INTEGER NOT NULL,
          parent_id TEXT REFERENCES symbols(id) ON DELETE SET NULL,
          doc_comment TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_symbols_file ON symbols(file_path);
        CREATE INDEX IF NOT EXISTS idx_symbols_kind ON symbols(kind);
        CREATE INDEX IF NOT EXISTS idx_symbols_name ON symbols(name);
        CREATE INDEX IF NOT EXISTS idx_symbols_parent ON symbols(parent_id);

        CREATE TABLE IF NOT EXISTS sections (
          id TEXT PRIMARY KEY,
          file_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
          title TEXT NOT NULL,
          level INTEGER NOT NULL,
          parent_id TEXT REFERENCES sections(id) ON DELETE SET NULL,
          byte_start INTEGER NOT NULL,
          byte_end INTEGER NOT NULL,
          summary TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_sections_file ON sections(file_path);
        CREATE INDEX IF NOT EXISTS idx_sections_level ON sections(level);
        CREATE INDEX IF NOT EXISTS idx_sections_parent ON sections(parent_id);

        -- FTS5 for full-text search across symbols and sections
        CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
          entity_id,
          entity_type,
          name,
          content,
          tokenize='porter unicode61'
        );

        -- Trigram index for fuzzy matching
        CREATE VIRTUAL TABLE IF NOT EXISTS trigram_index USING fts5(
          entity_id,
          name,
          tokenize='trigram'
        );
      `);
    }

    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  })();
}

// Prepared statement cache for hot paths
export function createStatements(db: Database.Database): { [key: string]: BetterSqlite3Statement } {
  return {
    insertFile: db.prepare(`
      INSERT OR REPLACE INTO files (path, hash, size, language, indexed_at)
      VALUES (@path, @hash, @size, @language, datetime('now'))
    `),

    insertSymbol: db.prepare(`
      INSERT OR REPLACE INTO symbols (id, file_path, name, qualified_name, kind, language, signature, line_start, line_end, byte_start, byte_end, parent_id, doc_comment)
      VALUES (@id, @file_path, @name, @qualified_name, @kind, @language, @signature, @line_start, @line_end, @byte_start, @byte_end, @parent_id, @doc_comment)
    `),

    insertSection: db.prepare(`
      INSERT OR REPLACE INTO sections (id, file_path, title, level, parent_id, byte_start, byte_end, summary)
      VALUES (@id, @file_path, @title, @level, @parent_id, @byte_start, @byte_end, @summary)
    `),

    insertSearchEntry: db.prepare(`
      INSERT INTO search_index (entity_id, entity_type, name, content)
      VALUES (@entity_id, @entity_type, @name, @content)
    `),

    insertTrigramEntry: db.prepare(`
      INSERT INTO trigram_index (entity_id, name)
      VALUES (@entity_id, @name)
    `),

    getFileByPath: db.prepare(`SELECT * FROM files WHERE path = ?`),
    getFileHash: db.prepare(`SELECT hash FROM files WHERE path = ?`),

    getSymbolById: db.prepare(`SELECT * FROM symbols WHERE id = ?`),
    getSymbolsByFile: db.prepare(`SELECT * FROM symbols WHERE file_path = ? ORDER BY line_start`),
    getSymbolChildren: db.prepare(`SELECT * FROM symbols WHERE parent_id = ? ORDER BY line_start`),

    getSectionById: db.prepare(`SELECT * FROM sections WHERE id = ?`),
    getSectionsByFile: db.prepare(`SELECT * FROM sections WHERE file_path = ? ORDER BY byte_start`),
    getSectionChildren: db.prepare(`SELECT * FROM sections WHERE parent_id = ? ORDER BY byte_start`),

    searchFts: db.prepare(`
      SELECT entity_id, entity_type, name,
             rank * -1 AS score
      FROM search_index
      WHERE search_index MATCH ?
      ORDER BY rank
      LIMIT ?
    `),

    searchTrigram: db.prepare(`
      SELECT entity_id, name,
             rank * -1 AS score
      FROM trigram_index
      WHERE trigram_index MATCH ?
      ORDER BY rank
      LIMIT ?
    `),

    deleteFileSymbols: db.prepare(`DELETE FROM symbols WHERE file_path = ?`),
    deleteFileSections: db.prepare(`DELETE FROM sections WHERE file_path = ?`),
    deleteFileSearchEntries: db.prepare(`DELETE FROM search_index WHERE entity_id IN (SELECT id FROM symbols WHERE file_path = ?) OR entity_id IN (SELECT id FROM sections WHERE file_path = ?)`),
    deleteFileTrigramEntries: db.prepare(`DELETE FROM trigram_index WHERE entity_id IN (SELECT id FROM symbols WHERE file_path = ?) OR entity_id IN (SELECT id FROM sections WHERE file_path = ?)`),
    deleteFile: db.prepare(`DELETE FROM files WHERE path = ?`),

    getAllFiles: db.prepare(`SELECT path, hash FROM files`),
    getStats: db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM files) AS file_count,
        (SELECT COUNT(*) FROM symbols) AS symbol_count,
        (SELECT COUNT(*) FROM sections) AS section_count
    `),
  };
}

export type Statements = ReturnType<typeof createStatements>;
