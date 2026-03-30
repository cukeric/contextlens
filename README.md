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

Every file read by an AI agent costs tokens — even when it only needs one function from a 300-line file.

```mermaid
flowchart LR
    A["🤖 Agent needs\ngetSession()"] --> B{Without\nContextLens}
    B --> C["Read auth.ts\n~3,200 tokens"]
    B --> D["Read middleware.ts\n~2,800 tokens"]
    B --> E["Read types.ts\n~1,600 tokens"]
    C & D & E --> F["😰 7,600 tokens\nfor one function"]

    A --> G{With\nContextLens}
    G --> H["search('getSession')\n~600 tokens"]
    H --> I["get(id, max=500)\n~500 tokens"]
    I --> J["✅ 1,100 tokens\nExact result"]
```

---

## Architecture

ContextLens indexes your codebase once using **tree-sitter AST parsing** and stores everything in a local SQLite database. Your agent queries the index instead of reading files.

```mermaid
flowchart TD
    subgraph src["Your Project"]
        direction LR
        ts[".ts / .tsx"]
        js[".js / .jsx"]
        py[".py"]
        go[".go / .rs"]
        md[".md / .rst"]
    end

    subgraph parse["Parse Layer"]
        ast["tree-sitter\nAST Parser"]
        doc["Heading\nHierarchy Parser"]
    end

    subgraph idx["SQLite Index  (~/.contextlens/project/index.db)"]
        sym["Symbols\nfunctions · classes · types · exports"]
        sec["Doc Sections\nheadings · content blocks"]
        fts["FTS5 Full-Text\n+ Trigram Fuzzy Index"]
    end

    subgraph tools["7 MCP Tools — 1,200 token overhead"]
        direction LR
        s["search"]
        g["get"]
        o["outline"]
        r["references"]
        c["context"]
        st["status"]
    end

    agent["🤖 AI Agent"]

    ts & js & py & go --> ast
    md --> doc
    ast --> sym
    doc --> sec
    sym & sec --> fts
    fts --> tools
    tools <--> agent
```

---

## Agent Workflow

```mermaid
sequenceDiagram
    participant Agent as 🤖 AI Agent
    participant CL as ContextLens
    participant DB as SQLite Index

    Agent->>CL: index()
    CL->>DB: walk files → parse AST → extract symbols
    DB-->>CL: 2,348 symbols · 127 sections
    CL-->>Agent: ready in 2.2s

    Agent->>CL: search("auth middleware")
    CL->>DB: FTS5 query + trigram fuzzy
    DB-->>CL: 10 ranked matches
    CL-->>Agent: ~600 tokens

    Agent->>CL: get("src/auth.ts::getSession", max_tokens=500)
    CL->>DB: fetch symbol by ID
    DB-->>CL: function body + signature
    CL-->>Agent: ~500 tokens

    Agent->>CL: references("getSession")
    CL->>DB: scan call sites
    DB-->>CL: 8 usages across 4 files
    CL-->>Agent: ~400 tokens
```

---

## Token Savings

Measured on a 26K LOC TypeScript/React project (179 files, 2,348 symbols):

```mermaid
xychart-beta
    title "Tokens consumed — Full file read vs ContextLens"
    x-axis ["Find function", "Search + retrieve", "3 related fns", "i18n keys (7 files)"]
    y-axis "Tokens" 0 --> 25000
    bar [3200, 9200, 15000, 22400]
    bar [800, 1400, 4200, 4500]
```

| Scenario | Full read | ContextLens | Savings |
|----------|----------:|------------:|:-------:|
| Find one function in 800-line file | 3,200 | 800 | **75%** |
| Search + retrieve from 2,300-line file | 9,200 | 1,400 | **85%** |
| Explore 3 related functions across files | 15,000 | 4,200 | **72%** |
| i18n keys across 7 locale files | 22,400 | 4,500 | **80%** |

> **~1.9× more tasks per context window** in typical multi-call coding sessions.

---

## Tools

| Tool | What it does | Typical cost |
|------|-------------|:------------:|
| `index` | Parse & index project (incremental) | ~200 tokens |
| `search` | Find symbols/sections by name — fuzzy + stemmed | ~600 tokens |
| `get` | Retrieve content by ID with token budget | ~800 tokens |
| `outline` | File skeleton — symbols for code, headings for docs | ~400 tokens |
| `references` | Find all usages of a symbol | ~500 tokens |
| `context` | Smart bundle — target + related + references | ~2,000 tokens |
| `status` | Index stats and health check | ~200 tokens |

**Total tool description overhead: ~1,200 tokens** — vs 4,000–7,000 for typical MCP servers.

```mermaid
pie title Tool overhead comparison
    "ContextLens (1,200)" : 1200
    "Typical MCP server (5,800)" : 5800
```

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

Add to VS Code `settings.json`:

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

## Language & Format Support

```mermaid
flowchart LR
    subgraph code["Code — tree-sitter AST (bundled grammars)"]
        direction TB
        ts["TypeScript / TSX"]
        js["JavaScript / JSX"]
        py["Python"]
        go["Go"]
        rs["Rust"]
    end

    subgraph docs["Docs — heading hierarchy"]
        direction TB
        md["Markdown / MDX"]
        rst["reStructuredText"]
        txt["Plain text / AsciiDoc"]
    end

    code & docs --> idx["SQLite Index"]
```

---

## Performance

| Metric | Value |
|--------|------:|
| Cold index (26K LOC) | **2.2s** |
| Incremental index (no changes) | **39ms** |
| Search latency | ~15ms |
| DB size | **2.5 MB** |
| Symbols extracted | 2,348 |

---

## Limitations

- **No semantic search** — keyword + fuzzy only. Finds `parseDate` from `parse`, not "timestamp formatter" from natural language. → See [ContextLens Turbo](https://github.com/cukeric/contextlense-turbo) for semantic search.
- **No file watching** — index updates when you call `index`, not on file changes.
- **Single project scope** — indexes from the `.git` root.

---

## License

MIT — Copyright (c) 2026 [Davor Cukeric](https://davor.cukeric.com) · [github.com/cukeric](https://github.com/cukeric)
