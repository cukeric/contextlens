import type Database from "better-sqlite3";
import type { Statements } from "../store/database.js";
import { collectFiles } from "../utils/files.js";
import { isCodeFile, isDocFile, getLanguage } from "../utils/project.js";
import { indexCodeFile } from "../indexers/code-indexer.js";
import { indexDocFile } from "../indexers/doc-indexer.js";

export interface IndexResult {
  files_indexed: number;
  symbols_found: number;
  sections_found: number;
  skipped_unchanged: number;
  duration_ms: number;
}

/**
 * Index or re-index the project. Incremental by default —
 * only re-indexes files whose content hash has changed.
 */
export async function handleIndex(
  args: { path?: string; force?: boolean },
  projectRoot: string,
  db: Database.Database,
  stmts: Statements
): Promise<IndexResult> {
  const start = Date.now();
  const targetPath = args.path ?? projectRoot;
  const force = args.force ?? false;

  const files = collectFiles(targetPath);

  let filesIndexed = 0;
  let symbolsFound = 0;
  let sectionsFound = 0;
  let skippedUnchanged = 0;

  for (const file of files) {
    // Check if file has changed (incremental)
    if (!force) {
      const existing = stmts.getFileHash.get(file.relativePath) as { hash: string } | undefined;
      if (existing && existing.hash === file.hash) {
        skippedUnchanged++;
        continue;
      }
    }

    // Clear old data for this file
    stmts.deleteFileSearchEntries.run(file.relativePath, file.relativePath);
    stmts.deleteFileTrigramEntries.run(file.relativePath, file.relativePath);
    stmts.deleteFileSymbols.run(file.relativePath);
    stmts.deleteFileSections.run(file.relativePath);

    // Upsert file record
    const language = getLanguage(file.absolutePath) ?? "doc";
    stmts.insertFile.run({
      path: file.relativePath,
      hash: file.hash,
      size: file.size,
      language,
    });

    // Index based on file type
    if (isCodeFile(file.absolutePath)) {
      const count = await indexCodeFile(file, stmts, projectRoot);
      symbolsFound += count;
    }

    if (isDocFile(file.absolutePath)) {
      const count = indexDocFile(file, stmts);
      sectionsFound += count;
    }

    filesIndexed++;
  }

  return {
    files_indexed: filesIndexed,
    symbols_found: symbolsFound,
    sections_found: sectionsFound,
    skipped_unchanged: skippedUnchanged,
    duration_ms: Date.now() - start,
  };
}
