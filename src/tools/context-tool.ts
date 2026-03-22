import type Database from "better-sqlite3";
import type { Statements } from "../store/database.js";
import { handleGet } from "./get-tool.js";
import { handleReferences } from "./references-tool.js";

export interface ContextResult {
  target: {
    id: string;
    content: string;
    tokens: number;
  };
  related: Array<{
    id: string;
    relationship: string;
    name: string;
    file: string;
    signature?: string;
  }>;
  references: Array<{
    file: string;
    line: number;
    context: string;
  }>;
  total_tokens: number;
}

/**
 * Smart context assembly — get a symbol/section plus its relationships.
 * Returns the target content + related symbols + usage references,
 * all within a token budget. This is the power tool.
 */
export function handleContext(
  args: { id: string; max_tokens?: number; include_references?: boolean },
  projectRoot: string,
  db: Database.Database,
  stmts: Statements
): ContextResult {
  const maxTokens = args.max_tokens ?? 3000;
  const includeRefs = args.include_references ?? true;

  // Allocate token budget: 60% target, 20% related, 20% references
  const targetBudget = Math.floor(maxTokens * 0.6);
  const relatedBudget = Math.floor(maxTokens * 0.2);
  const refBudget = Math.floor(maxTokens * 0.2);

  // Get the target content
  const target = handleGet({ id: args.id, max_tokens: targetBudget }, projectRoot, stmts);

  // Find related symbols (children, siblings in same file)
  const related: ContextResult["related"] = [];
  let relatedTokens = 0;

  if (target.type === "symbol") {
    // Get children
    const children = stmts.getSymbolChildren.all(args.id) as any[];
    for (const child of children) {
      if (relatedTokens > relatedBudget) break;
      related.push({
        id: child.id,
        relationship: "child",
        name: child.name,
        file: child.file_path,
        signature: child.signature,
      });
      relatedTokens += (child.signature?.length ?? 0) / 4;
    }

    // Get sibling symbols in the same file
    const filePath = target.metadata.file as string;
    if (filePath) {
      const siblings = stmts.getSymbolsByFile.all(filePath) as any[];
      for (const sib of siblings) {
        if (sib.id === args.id) continue;
        if (relatedTokens > relatedBudget) break;
        related.push({
          id: sib.id,
          relationship: "sibling",
          name: sib.name,
          file: sib.file_path,
          signature: sib.signature,
        });
        relatedTokens += (sib.signature?.length ?? 0) / 4;
      }
    }
  } else if (target.type === "section") {
    // Get child sections
    const children = stmts.getSectionChildren.all(args.id) as any[];
    for (const child of children) {
      if (relatedTokens > relatedBudget) break;
      related.push({
        id: child.id,
        relationship: "child",
        name: child.title,
        file: child.file_path,
      });
      relatedTokens += child.title.length / 4;
    }
  }

  // Find references (where this symbol is used)
  const references: ContextResult["references"] = [];
  if (includeRefs && target.type === "symbol") {
    const name = target.metadata.name as string;
    if (name) {
      const refs = handleReferences(
        { name, limit: 10 },
        db,
        stmts,
        projectRoot
      );
      for (const ref of refs.references) {
        references.push(ref);
      }
    }
  }

  return {
    target: {
      id: target.id,
      content: target.content,
      tokens: target.tokens,
    },
    related,
    references,
    total_tokens: target.tokens + relatedTokens + references.reduce((acc, r) => acc + r.context.length / 4, 0),
  };
}
