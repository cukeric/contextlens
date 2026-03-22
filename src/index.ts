#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod/v4";
import { openDatabase, createStatements, getDbPath } from "./store/database.js";
import { detectProjectRoot } from "./utils/project.js";
import { handleIndex } from "./tools/index-tool.js";
import { handleSearch } from "./tools/search-tool.js";
import { handleGet } from "./tools/get-tool.js";
import { handleOutline } from "./tools/outline-tool.js";
import { handleReferences } from "./tools/references-tool.js";
import { handleContext } from "./tools/context-tool.js";
import { handleStatus } from "./tools/status-tool.js";

// Detect project and initialize database
const projectRoot = detectProjectRoot();
const dbPath = getDbPath(projectRoot);
const db = openDatabase(dbPath);
const stmts = createStatements(db);

const server = new McpServer(
  { name: "@cukeric/contextlens", version: "0.1.0" },
  { capabilities: { logging: {} } }
);

// ── Tool 1: index ──────────────────────────────────────────
// Description kept SHORT to minimize context overhead
server.registerTool(
  "index",
  {
    description: "Index project code and docs. Incremental by default.",
    inputSchema: z.object({
      path: z.string().optional().describe("Subdirectory to index"),
      force: z.boolean().optional().describe("Re-index all files"),
    }),
  },
  async (args) => {
    const result = await handleIndex(
      { path: args.path, force: args.force },
      projectRoot,
      db,
      stmts
    );
    return {
      content: [{
        type: "text",
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// ── Tool 2: search ─────────────────────────────────────────
server.registerTool(
  "search",
  {
    description: "Search symbols and docs. Supports fuzzy matching.",
    inputSchema: z.object({
      query: z.string().describe("Search query"),
      type: z.enum(["symbol", "section", "all"]).optional().describe("Filter by type"),
      limit: z.number().optional().describe("Max results"),
      fuzzy: z.boolean().optional().describe("Enable fuzzy matching"),
    }),
  },
  async (args) => {
    const result = handleSearch(
      { query: args.query, type: args.type, limit: args.limit, fuzzy: args.fuzzy },
      db,
      stmts
    );
    return {
      content: [{
        type: "text",
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// ── Tool 3: get ────────────────────────────────────────────
server.registerTool(
  "get",
  {
    description: "Get content by ID with token budget. Returns symbol, section, or file.",
    inputSchema: z.object({
      id: z.string().describe("Symbol/section/file ID from search results"),
      max_tokens: z.number().optional().describe("Token budget (default 2000)"),
    }),
  },
  async (args) => {
    const result = handleGet(
      { id: args.id, max_tokens: args.max_tokens },
      projectRoot,
      stmts
    );
    return {
      content: [{
        type: "text",
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// ── Tool 4: outline ────────────────────────────────────────
server.registerTool(
  "outline",
  {
    description: "File structure: symbols for code, headings for docs. No content.",
    inputSchema: z.object({
      file: z.string().describe("Relative file path"),
    }),
  },
  async (args) => {
    const result = handleOutline({ file: args.file }, stmts);
    return {
      content: [{
        type: "text",
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// ── Tool 5: references ─────────────────────────────────────
server.registerTool(
  "references",
  {
    description: "Find where a symbol name is used across the project.",
    inputSchema: z.object({
      name: z.string().describe("Symbol name to find"),
      limit: z.number().optional().describe("Max results"),
    }),
  },
  async (args) => {
    const result = handleReferences(
      { name: args.name, limit: args.limit },
      db,
      stmts,
      projectRoot
    );
    return {
      content: [{
        type: "text",
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// ── Tool 6: context ────────────────────────────────────────
server.registerTool(
  "context",
  {
    description: "Smart context: target content + related symbols + references, within token budget.",
    inputSchema: z.object({
      id: z.string().describe("Symbol/section ID"),
      max_tokens: z.number().optional().describe("Total token budget (default 3000)"),
      include_references: z.boolean().optional().describe("Include usage references"),
    }),
  },
  async (args) => {
    const result = handleContext(
      { id: args.id, max_tokens: args.max_tokens, include_references: args.include_references },
      projectRoot,
      db,
      stmts
    );
    return {
      content: [{
        type: "text",
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// ── Tool 7: status ─────────────────────────────────────────
server.registerTool(
  "status",
  {
    description: "Index stats: file count, symbols, sections, DB size.",
    inputSchema: z.object({}),
  },
  async () => {
    const result = handleStatus(projectRoot, db, stmts);
    return {
      content: [{
        type: "text",
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// ── Start server ───────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("ContextLens failed to start:", err);
  process.exit(1);
});
