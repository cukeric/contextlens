<div align="center">

# ContextLens

**Token-efficient MCP server for precise code & doc retrieval**

[![npm version](https://img.shields.io/npm/v/@cukeric/contextlens?style=flat-square&color=4F7CAC)](https://www.npmjs.com/package/@cukeric/contextlens)
[![Node.js 20+](https://img.shields.io/badge/node-20%2B-brightgreen?style=flat-square)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![MCP Compatible](https://img.shields.io/badge/MCP-compatible-purple?style=flat-square)](https://modelcontextprotocol.io)

Built for AI coding agents that burn through context windows reading full files when they only need one function.

**Claude Code · Gemini CLI · GitHub Copilot · Cursor · Windsurf**

</div>

---

## The Problem

Most coding agents default to reading entire files. A 300-line file costs ~2,400 tokens — even when you only need one 20-line function. Multiply that by dozens of file reads per session and your context window fills up fast.

**ContextLens fixes this.** Parse once, retrieve precisely.

```
Full file read    ████████████████████████████  3,200 tokens
ContextLens get   ████████                        800 tokens   ← 75% savings
```

---

## How It Works

ContextLens indexes your codebase once using **tree-sitter AST parsing** and stores everything in a local SQLite database. Your agent then calls 7 focused MCP tools instead of reading files directly.

```
Your Codebase                   SQLite Index              AI Agent
─────────────                   ────────────              ────────
src/                            symbols                   search("auth")
  auth/                    →    sections        →         get(id, 500 tokens)
  components/                   FTS5 index                context("getSession")
  lib/                          trigram index             references("User")
docs/
  *.md
```

---

## Tools

| Tool | What it does | Typical cost |
|------|-------------|-------------|
| `index` | Parse & index project (incremental) | ~200 tokens |
| `search` | Find symbols/sections by name — fuzzy + stemmed | ~600 tokens |
| `get` | Retrieve content by ID with token budget | ~800 tokens |
| `outline` | File skeleton — symbols for code, headings for docs | ~400 tokens |
| `references` | Find all usages of a symbol | ~500 tokens |
| `context` | Smart bundle — target + related + references | ~2,000 tokens |
| `status` | Index stats and health check | ~200 tokens |

**Total tool description overhead: ~1,200 tokens** — compare to typical MCP servers at 4,000–7,000 tokens.

---

## Token Savings

Measured on a 26K LOC TypeScript/React project (179 files, 2,348 symbols):

| Scenario | Full file read | ContextLens | Savings |
|----------|--------------|-------------|---------|
| Find one function in 800-line file | 3,200 tokens | 800 tokens | **75%** |
| Search + retrieve from 2,300-line file | 9,200 tokens | 1,400 tokens | **85%** |
| Explore 3 related functions across files | 15,000 tokens | 4,200 tokens | **72%** |
| i18n keys across 7 locale files | 22,400 tokens | 4,500 tokens | **80%** |

> **Real-world result:** ~1.9× more tasks per context window in multi-call coding sessions.

---

## Installation

### Option 1 — npx (Zero install, recommended)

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

### Option 2 — Global install

```bash
npm install -g @cukeric/contextlens
```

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

### Option 3 — Local dev

```bash
git clone git@github.com:cukeric/contextlens.git
cd contextlens && npm install && npm run build
```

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

---

## Agent Setup

<details>
<summary><strong>Claude Code</strong></summary>

Add the `.mcp.json` config from Option 1 to your project root. Claude Code reads it automatically.

</details>

<details>
<summary><strong>Gemini CLI</strong></summary>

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

</details>

<details>
<summary><strong>GitHub Copilot (VS Code)</strong></summary>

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

</details>

<details>
<summary><strong>Cursor / Windsurf</strong></summary>

Add to `.cursor/mcp.json` or `.windsurf/mcp.json` using the same format as Claude Code.

</details>

---

## Usage

Once connected, the typical agent workflow:

```
1.  index     →  parse project once (~2–5s cold, ~40ms incremental)
2.  search    →  find symbols by name or concept
3.  get       →  retrieve exactly what's needed (with token budget)
4.  context   →  deeper look — target + related + callers
```

### Token budget control

Every retrieval tool accepts `max_tokens` to cap response size:

```
get({ id: "src/lib/auth.ts::getSession", max_tokens: 500 })
```

Content exceeding the budget is truncated at the nearest line boundary with a `[truncated]` marker.

---

## Language & Format Support

### Code (tree-sitter AST)

| Language | Extensions |
|----------|-----------|
| TypeScript / TSX | `.ts` `.tsx` |
| JavaScript / JSX | `.js` `.jsx` |
| Python | `.py` |
| Go | `.go` |
| Rust | `.rs` |

All grammars are **bundled** — no additional downloads. Other languages fall back to regex extraction.

### Docs (heading hierarchy)

`.md` · `.mdx` · `.rst` · `.txt` · `.adoc`

---

## Performance

Measured on a 26K LOC project (179 files):

| Metric | Value |
|--------|-------|
| Cold index | **2.2s** |
| Incremental index (no changes) | **39ms** |
| Search latency | ~15ms |
| DB size | **2.5 MB** |
| Symbols extracted | 2,348 |

---

## Limitations

- **No semantic search** — keyword + fuzzy matching only. Finds `parseDate` from `parse` but not "timestamp formatter" from natural language.
- **No file watching** — index is updated when you call `index`, not on file changes.
- **Single project scope** — one root per instance. For monorepos, indexes from the `.git` root.
- **Large files** — files over 1MB are indexed; symbols over 5,000 lines may hit token budget limits.

---

## Prerequisites

- **Node.js 20+** (LTS recommended)
- Any MCP-compatible coding agent

### Platform Support

| Platform | Status |
|----------|--------|
| macOS (Apple Silicon & Intel) | Fully supported |
| Linux (x64, arm64) | Fully supported |
| Windows (x64) | Supported (WSL recommended) |

---

## License

MIT — Copyright (c) 2026 [Davor Cukeric](https://davor.cukeric.com)

[github.com/cukeric](https://github.com/cukeric)
