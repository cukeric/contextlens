# @cukeric/contextlens

Token-efficient MCP server for precise code and documentation retrieval. Indexes your codebase once, then serves exactly the symbols and sections you need — nothing more.

Built for AI coding agents (Claude Code, Gemini CLI, Copilot CLI, Windsurf, Cursor) that burn through context windows reading full files when they only need one function.

## What It Does

ContextLens parses your code into an AST (via tree-sitter) and your docs into a heading hierarchy, stores everything in a local SQLite index, then exposes 7 MCP tools for precise retrieval:

| Tool | Purpose | Typical Response |
|------|---------|-----------------|
| `index` | Index project code and docs (incremental) | Stats summary |
| `search` | Find symbols/sections by name (fuzzy + stemmed) | 10 results, ~600 tokens |
| `get` | Retrieve content by ID with token budget | Exact symbol/section, ~800 tokens |
| `outline` | File structure (symbols for code, headings for docs) | Skeleton, ~400 tokens |
| `references` | Find where a symbol is used | Usage locations, ~500 tokens |
| `context` | Smart bundle: target + related + references | Full context, ~2000 tokens |
| `status` | Index stats and health | Summary, ~200 tokens |

**7 tools = ~1,200 tokens of tool description overhead.** Compare to typical MCP servers with 20+ tools consuming 4,000-7,000 tokens.

## Why This Exists

Most MCP code servers claim "95% token reduction" but:
- Inject 3,000-5,000 tokens of tool descriptions into every message
- Compare "read entire file" vs "read one function" (unfair baseline)
- Don't account for multi-call workflows

ContextLens is honest about the math:
- **Tool overhead:** ~1,200 tokens (vs 4,700+ for alternatives)
- **Typical retrieval:** ~800 tokens per call (vs reading full files at 3,000-5,000)
- **Real-world savings:** 65-80% in typical multi-call coding sessions
- **Session longevity:** ~1.9x more tasks before context window fills up

## Prerequisites

- **Node.js 20+** (LTS recommended)
- **npm 9+** or compatible package manager
- A coding agent that supports MCP (Model Context Protocol)

### Supported Platforms

| Platform | Status |
|----------|--------|
| macOS (Apple Silicon & Intel) | Fully supported |
| Linux (x64, arm64) | Fully supported |
| Windows (x64) | Supported (via WSL recommended for best results) |

### Supported Languages (Code Indexing)

All 11 tree-sitter WASM grammars are **bundled** — no additional downloads needed:

| Language | Extensions | Symbol Types |
|----------|-----------|--------------|
| TypeScript | `.ts` | functions, classes, interfaces, types, enums, exports |
| TSX | `.tsx` | Same as TypeScript + JSX components |
| JavaScript | `.js` | functions, classes, variables, exports |
| JSX | `.jsx` | Same as JavaScript |
| Python | `.py` | functions, classes, decorated definitions |
| Go | `.go` | functions, methods, types |
| Rust | `.rs` | functions, structs, enums, traits, impls |

Languages without tree-sitter grammar support fall back to regex-based extraction (less precise but still functional for basic symbol discovery).

### Supported Formats (Doc Indexing)

| Format | Extensions | Parsing |
|--------|-----------|---------|
| Markdown | `.md` | ATX + Setext headings, code fence skipping |
| MDX | `.mdx` | Markdown + JSX stripping |
| reStructuredText | `.rst` | Basic heading detection |
| Plain text | `.txt` | Heading heuristics |
| AsciiDoc | `.adoc` | Basic heading detection |

## Installation

### Option 1: npx (Zero Install)

Add to your project's `.mcp.json`:

```json
{
  "mcpServers": {
    "contextlens": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@cukeric/contextlens"]
    }
  }
}
```

### Option 2: Global Install

```bash
npm install -g @cukeric/contextlens
```

Then add to `.mcp.json`:

```json
{
  "mcpServers": {
    "contextlens": {
      "type": "stdio",
      "command": "contextlens"
    }
  }
}
```

### Option 3: Local Dev Install

```bash
git clone git@github.com:cukeric/contextlens.git
cd contextlens
npm install
npm run build
```

Then point your `.mcp.json` to the local build:

```json
{
  "mcpServers": {
    "contextlens": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/contextlens/dist/index.js"]
    }
  }
}
```

## Agent-Specific Setup

### Claude Code

Add to your project's `.mcp.json` (see Installation above). Claude Code reads this file automatically.

### Gemini CLI

Add to `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "contextlens": {
      "command": "npx",
      "args": ["-y", "@cukeric/contextlens"]
    }
  }
}
```

### GitHub Copilot CLI

Add to your VS Code `settings.json`:

```json
{
  "github.copilot.chat.experimental.mcpServers": {
    "contextlens": {
      "command": "npx",
      "args": ["-y", "@cukeric/contextlens"]
    }
  }
}
```

### Cursor / Windsurf

Add to `.cursor/mcp.json` or `.windsurf/mcp.json` using the same format as Claude Code.

## Usage

Once connected, the agent can use ContextLens tools automatically. The typical workflow:

```
1. Agent calls `index` to index the project (first time only, ~3-5 seconds)
2. Agent calls `search` to find relevant symbols ("auth middleware", "parseDate")
3. Agent calls `get` with a token budget to retrieve just the code it needs
4. Agent calls `context` for deeper exploration (target + related + references)
```

### Token Budget Control

Every retrieval tool accepts `max_tokens` to prevent context blowouts:

```
get({ id: "src/lib/auth.ts::getSession", max_tokens: 500 })
```

If the content exceeds the budget, it's truncated at the nearest line boundary with a `[truncated]` marker.

## How It Works

### Indexing

1. **Project detection:** Walks up from CWD looking for `.git`, `package.json`, etc.
2. **File collection:** Scans project tree, respects `.gitignore`-style rules (skips `node_modules`, `.next`, `dist`, etc.)
3. **Code parsing:** Tree-sitter WASM parses each file into an AST, extracts symbols with byte offsets
4. **Doc parsing:** Heading hierarchy parser splits docs into sections with byte offsets
5. **Storage:** Everything goes into a single SQLite database at `~/.contextlens/<project>/index.db`
6. **Search indexing:** FTS5 (Porter stemming) + trigram index for fuzzy matching

### Incremental Updates

On subsequent `index` calls, only files with changed content hashes are re-indexed. Unchanged files are skipped (~100ms for a 150-file project with 5 changed files).

### Storage

- **Location:** `~/.contextlens/<project-name>-<hash>/index.db`
- **Size:** ~2-3 MB for a medium project (25K LOC)
- **Format:** SQLite with WAL mode (concurrent read-safe)

## Limitations

1. **Tree-sitter WASM grammar availability:** Languages without a `.wasm` grammar file fall back to regex extraction. To add grammar support, place the WASM file at `~/.contextlens/grammars/tree-sitter-<language>.wasm`.

2. **No semantic search:** ContextLens uses keyword + fuzzy matching, not embeddings. It finds `parseDate` from the query `parse` but won't find "date formatting utility" from "how do I format timestamps."

3. **Single-project scope:** Each instance indexes one project root. For monorepos, it indexes from the detected root (where `.git` lives).

4. **No real-time file watching:** The index is updated when you call the `index` tool. It doesn't auto-detect file changes between calls.

5. **Large files:** Files over 1MB are indexed but retrieval of very large symbols (>5000 lines) may hit token budget limits. Use `max_tokens` to control.

## Benchmarks

Measured on a 26K LOC TypeScript/React project (179 files, 2,348 symbols, 127 doc sections):

| Metric | Value |
|--------|-------|
| Cold index time (with tree-sitter) | **2.2 seconds** |
| Incremental index (no changes) | **39ms** |
| Symbols extracted | **2,348** (functions, variables, types, interfaces, classes) |
| Doc sections extracted | **127** |
| Search latency | ~15ms |
| Tool description overhead | ~1,200 tokens |
| Average retrieval size | ~800 tokens |
| DB size on disk | **2.5 MB** |

### Token Efficiency vs Reading Full Files

| Scenario | Full File Read | ContextLens | Savings |
|----------|---------------|-------------|---------|
| Find one function in 800-line file | ~3,200 tokens | ~800 tokens | **75%** |
| Search + retrieve from 2300-line file | ~9,200 tokens | ~1,400 tokens | **85%** |
| Explore 3 related functions across files | ~15,000 tokens | ~4,200 tokens | **72%** |
| i18n keys from 7 locale files | ~22,400 tokens | ~4,500 tokens | **80%** |

## License

MIT

## Author

Davor Cukeric — [davor.cukeric.com](https://davor.cukeric.com) | [github.com/cukeric](https://github.com/cukeric)

Copyright (c) 2026 Davor Cukeric. All rights reserved.
