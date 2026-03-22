import type { SymbolRow } from "../store/database.js";
import type { Statements } from "../store/database.js";
import type { FileEntry } from "../utils/files.js";
import { getLanguage } from "../utils/project.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";

// Resolve the bundled grammars directory relative to this file
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const BUNDLED_GRAMMARS_DIR = join(__dirname, "..", "..", "grammars");

/**
 * Language-specific tree-sitter queries for symbol extraction.
 * Each query targets the node types that represent meaningful symbols
 * (functions, classes, interfaces, types, exports, methods).
 *
 * We use a unified approach: walk the AST and match node types,
 * rather than S-expression queries (which vary per grammar version).
 */

interface ExtractedSymbol {
  name: string;
  qualifiedName: string;
  kind: string;
  signature: string;
  lineStart: number;
  lineEnd: number;
  byteStart: number;
  byteEnd: number;
  parentName: string | null;
  docComment: string | null;
}

// Node types that represent symbols, by language family
const SYMBOL_NODE_TYPES: Record<string, Record<string, string>> = {
  typescript: {
    function_declaration: "function",
    arrow_function: "function",
    method_definition: "method",
    class_declaration: "class",
    interface_declaration: "interface",
    type_alias_declaration: "type",
    enum_declaration: "enum",
    lexical_declaration: "variable",
    export_statement: "export",
  },
  tsx: {
    function_declaration: "function",
    arrow_function: "function",
    method_definition: "method",
    class_declaration: "class",
    interface_declaration: "interface",
    type_alias_declaration: "type",
    enum_declaration: "enum",
    lexical_declaration: "variable",
    export_statement: "export",
  },
  javascript: {
    function_declaration: "function",
    arrow_function: "function",
    method_definition: "method",
    class_declaration: "class",
    lexical_declaration: "variable",
    export_statement: "export",
  },
  jsx: {
    function_declaration: "function",
    arrow_function: "function",
    method_definition: "method",
    class_declaration: "class",
    lexical_declaration: "variable",
    export_statement: "export",
  },
  python: {
    function_definition: "function",
    class_definition: "class",
    decorated_definition: "function",
  },
  go: {
    function_declaration: "function",
    method_declaration: "method",
    type_declaration: "type",
  },
  rust: {
    function_item: "function",
    impl_item: "class",
    struct_item: "class",
    enum_item: "enum",
    trait_item: "interface",
    type_item: "type",
  },
};

/**
 * Extract the name from an AST node based on its type.
 * Different node types store the name in different child nodes.
 */
function extractName(node: any, source: string): string | null {
  // Try common name child fields
  const nameNode =
    node.childForFieldName?.("name") ??
    node.childForFieldName?.("declarator");

  if (nameNode) {
    return source.slice(nameNode.startIndex, nameNode.endIndex);
  }

  // For variable declarations, dig into the declarator
  if (node.type === "lexical_declaration" || node.type === "variable_declaration") {
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child?.type === "variable_declarator") {
        const varName = child.childForFieldName?.("name");
        if (varName) {
          return source.slice(varName.startIndex, varName.endIndex);
        }
      }
    }
  }

  // For export statements, look for the declaration inside
  if (node.type === "export_statement") {
    const decl = node.childForFieldName?.("declaration");
    if (decl) {
      return extractName(decl, source);
    }
  }

  return null;
}

/**
 * Extract signature (first line or up to opening brace).
 */
function extractSignature(node: any, source: string): string {
  const fullText = source.slice(node.startIndex, node.endIndex);
  const braceIdx = fullText.indexOf("{");
  if (braceIdx > 0) {
    return fullText.slice(0, braceIdx).trim();
  }
  // Return first line if no brace
  const newline = fullText.indexOf("\n");
  if (newline > 0) {
    return fullText.slice(0, newline).trim();
  }
  return fullText.slice(0, 200).trim();
}

/**
 * Look for a JSDoc/docstring comment immediately before a node.
 */
function extractDocComment(node: any, source: string): string | null {
  const prev = node.previousNamedSibling;
  if (!prev) return null;

  if (prev.type === "comment" || prev.type === "block_comment") {
    const text = source.slice(prev.startIndex, prev.endIndex);
    // Only keep JSDoc-style or significant comments
    if (text.startsWith("/**") || text.startsWith("///") || text.startsWith('"""')) {
      return text.slice(0, 500); // Cap at 500 chars
    }
  }

  return null;
}

/**
 * Walk the AST and extract symbols from matching node types.
 */
function walkTree(
  node: any,
  source: string,
  language: string,
  filePath: string,
  parentName: string | null = null
): ExtractedSymbol[] {
  const symbols: ExtractedSymbol[] = [];
  const nodeTypes = SYMBOL_NODE_TYPES[language];

  if (!nodeTypes) return symbols;

  const kind = nodeTypes[node.type];
  if (kind) {
    let name = extractName(node, source);

    // For export statements, unwrap to get the actual declaration
    if (node.type === "export_statement") {
      const decl = node.childForFieldName?.("declaration");
      if (decl && nodeTypes[decl.type]) {
        // Skip the export wrapper — the inner declaration will be caught
        // Just mark it as exported by using the inner node
      } else if (name) {
        // Named export without a recognized inner declaration
        symbols.push({
          name,
          qualifiedName: parentName ? `${parentName}.${name}` : name,
          kind: "export",
          signature: extractSignature(node, source),
          lineStart: node.startPosition.row + 1,
          lineEnd: node.endPosition.row + 1,
          byteStart: node.startIndex,
          byteEnd: node.endIndex,
          parentName,
          docComment: extractDocComment(node, source),
        });
      }
    } else if (name) {
      symbols.push({
        name,
        qualifiedName: parentName ? `${parentName}.${name}` : name,
        kind,
        signature: extractSignature(node, source),
        lineStart: node.startPosition.row + 1,
        lineEnd: node.endPosition.row + 1,
        byteStart: node.startIndex,
        byteEnd: node.endIndex,
        parentName,
        docComment: extractDocComment(node, source),
      });

      // For classes, recurse with the class name as parent
      if (kind === "class" || kind === "interface") {
        const body = node.childForFieldName?.("body");
        if (body) {
          for (let i = 0; i < body.childCount; i++) {
            const child = body.child(i);
            if (child) {
              symbols.push(...walkTree(child, source, language, filePath, name));
            }
          }
          return symbols; // Already recursed into children
        }
      }
    }
  }

  // Recurse into children
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child) {
      symbols.push(...walkTree(child, source, language, filePath, parentName));
    }
  }

  return symbols;
}

// Tree-sitter parser + language instances (lazily initialized)
let TreeSitterParser: any = null;
let TreeSitterLanguage: any = null;
const languageParsers = new Map<string, any>();

// Map our language names to tree-sitter grammar package names
const GRAMMAR_MAP: Record<string, string> = {
  typescript: "typescript",
  tsx: "tsx",
  javascript: "javascript",
  jsx: "javascript", // JSX uses JS grammar
  python: "python",
  go: "go",
  rust: "rust",
  c: "c",
  cpp: "cpp",
  java: "java",
  ruby: "ruby",
  c_sharp: "c_sharp",
};

/**
 * Initialize tree-sitter with WASM support.
 * Called once, subsequent calls return the cached parser.
 */
async function getParser(language: string): Promise<any | null> {
  if (!TreeSitterParser) {
    // web-tree-sitter v0.25+ exports Parser and Language as named exports
    const mod = await import("web-tree-sitter") as any;
    TreeSitterParser = mod.Parser;
    TreeSitterLanguage = mod.Language;

    if (typeof TreeSitterParser.init === "function") {
      await TreeSitterParser.init();
    }
  }

  const grammarName = GRAMMAR_MAP[language];
  if (!grammarName) return null;

  if (!languageParsers.has(language)) {
    // Load WASM grammar — check bundled dir first, then user's custom grammars
    const wasmPaths = [
      join(BUNDLED_GRAMMARS_DIR, `tree-sitter-${grammarName}.wasm`),
      `${process.env.HOME}/.contextlens/grammars/tree-sitter-${grammarName}.wasm`,
    ];

    let loaded = false;
    for (const wasmPath of wasmPaths) {
      if (!existsSync(wasmPath)) continue;
      try {
        const lang = await TreeSitterLanguage.load(wasmPath);
        const parser = new TreeSitterParser();
        parser.setLanguage(lang);
        languageParsers.set(language, parser);
        loaded = true;
        break;
      } catch {
        continue;
      }
    }

    if (!loaded) return null;
  }

  return languageParsers.get(language) ?? null;
}

/**
 * Index a single code file: parse AST, extract symbols, store in DB.
 */
export async function indexCodeFile(
  file: FileEntry,
  stmts: Statements,
  projectRoot: string
): Promise<number> {
  const language = getLanguage(file.absolutePath);
  if (!language) return 0;

  const parser = await getParser(language);
  if (!parser) {
    // Fallback: regex-based extraction for unsupported languages
    return indexWithRegex(file, language, stmts);
  }

  const tree = parser.parse(file.content);
  const symbols = walkTree(tree.rootNode, file.content, language, file.relativePath);

  let count = 0;
  for (const sym of symbols) {
    const id = `${file.relativePath}::${sym.qualifiedName}`;
    const parentId = sym.parentName
      ? `${file.relativePath}::${sym.parentName}`
      : null;

    stmts.insertSymbol.run({
      id,
      file_path: file.relativePath,
      name: sym.name,
      qualified_name: sym.qualifiedName,
      kind: sym.kind,
      language,
      signature: sym.signature,
      line_start: sym.lineStart,
      line_end: sym.lineEnd,
      byte_start: sym.byteStart,
      byte_end: sym.byteEnd,
      parent_id: parentId,
      doc_comment: sym.docComment,
    });

    // Index for full-text search
    stmts.insertSearchEntry.run({
      entity_id: id,
      entity_type: "symbol",
      name: sym.name,
      content: `${sym.name} ${sym.qualifiedName} ${sym.kind} ${sym.signature} ${sym.docComment ?? ""}`,
    });

    // Index for fuzzy trigram search
    stmts.insertTrigramEntry.run({
      entity_id: id,
      name: `${sym.name} ${sym.qualifiedName}`,
    });

    count++;
  }

  tree.delete();
  return count;
}

/**
 * Fallback regex-based extraction for languages without tree-sitter support.
 * Less precise but still useful for basic symbol discovery.
 */
function indexWithRegex(
  file: FileEntry,
  language: string,
  stmts: Statements
): number {
  const patterns: RegExp[] = [
    // export function/const/class/interface/type
    /^export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+(\w+)/gm,
    // function declarations
    /^(?:async\s+)?function\s+(\w+)/gm,
    // class declarations
    /^class\s+(\w+)/gm,
    // Python: def/class
    /^(?:async\s+)?def\s+(\w+)/gm,
    /^class\s+(\w+)/gm,
  ];

  const lines = file.content.split("\n");
  let count = 0;

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(file.content)) !== null) {
      const name = match[1];
      if (!name) continue;

      const byteStart = match.index;
      // Find the end of this declaration (next blank line or EOF)
      const afterMatch = file.content.indexOf("\n\n", byteStart);
      const byteEnd = afterMatch > 0 ? afterMatch : file.content.length;

      const lineStart = file.content.slice(0, byteStart).split("\n").length;
      const lineEnd = file.content.slice(0, byteEnd).split("\n").length;

      const id = `${file.relativePath}::${name}`;
      const signature = match[0].trim().slice(0, 200);

      stmts.insertSymbol.run({
        id,
        file_path: file.relativePath,
        name,
        qualified_name: name,
        kind: "function",
        language,
        signature,
        line_start: lineStart,
        line_end: lineEnd,
        byte_start: byteStart,
        byte_end: byteEnd,
        parent_id: null,
        doc_comment: null,
      });

      stmts.insertSearchEntry.run({
        entity_id: id,
        entity_type: "symbol",
        name,
        content: `${name} ${signature}`,
      });

      stmts.insertTrigramEntry.run({
        entity_id: id,
        name,
      });

      count++;
    }
  }

  return count;
}
