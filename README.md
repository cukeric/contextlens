<p align="center"><img src="assets/banner.png" alt="ContextLens: a map of your code, so AI agents don’t have to read all of it. A cartoon Davor holds a magnifying glass over lines of code." width="100%"></p>

<p align="center"><b><a href="https://davor.cukeric.com/projects/contextlens">Full write-up with live demos</a></b> &nbsp;·&nbsp; <a href="#what-it-saves">What it saves</a> &nbsp;·&nbsp; <a href="#set-it-up">Set it up</a> &nbsp;·&nbsp; <a href="https://github.com/cukeric/contextlense-turbo">The Turbo version</a></p>

Ask an AI coding agent about one function and it often reads the whole file, then the next one, then the one after that. You pay for every line.

ContextLens gives the agent a map. It indexes your project once, on your own machine, and the agent asks for the exact piece it needs.

## Before and after

```mermaid
flowchart LR
    Q(["Where is<br/>getSession?"])
    Q --> A["Read three files"] --> B["about 7,600 tokens"]
    Q --> C["Search the map"] --> D["Get one function"] --> E["about 1,100 tokens"]
    classDef sky fill:#a9c9f0,stroke:#15171c,color:#15171c
    classDef red fill:#e8553a,stroke:#15171c,color:#fff
    classDef ok fill:#39a673,stroke:#15171c,color:#fff
    class Q sky
    class A,B red
    class C,D,E ok
```

## What it saves

Estimates from my own tests on a 26,000-line TypeScript and React project:

| The job | Reading whole files | With ContextLens | Saved |
|---|--:|--:|--:|
| Find one function in an 800-line file | 3,200 tokens | 800 | **75%** |
| Search and fetch from a 2,300-line file | 9,200 tokens | 1,400 | **85%** |
| Explore three related functions | 15,000 tokens | 4,200 | **72%** |
| Check translations in seven files | 22,400 tokens | 4,500 | **80%** |

Indexing that project took about two seconds. Your numbers will differ.

## The seven tools your agent gets

| Tool | What it does |
|---|---|
| `index` | Reads the project. After the first time, only the files that changed |
| `search` | Finds functions, types and doc sections by name, typos included |
| `get` | Fetches one piece, within a size you set |
| `outline` | Shows what’s in a file without its contents |
| `references` | Finds where something is used |
| `context` | Bundles a piece with the things related to it |
| `status` | Says what’s in the map and how big it is |

## Set it up

You need Node 20 or newer.

```bash
git clone https://github.com/cukeric/contextlens.git
cd contextlens
npm ci && npm run build
```

Then add it to your agent. For Claude Code, put this in `.mcp.json` in your project:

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

Any other agent that supports [MCP](https://modelcontextprotocol.io) can use the same command. Ask it to index the project, and it’s ready.

## Under the hood

```mermaid
flowchart LR
    F["Your code<br/>and docs"] --> T["Tree-sitter<br/>parser"] --> S[("SQLite index<br/>on your machine")] --> M["ContextLens"] <--> A(["Your AI agent"])
    classDef sky fill:#a9c9f0,stroke:#15171c,color:#15171c
    classDef sun fill:#f5c65b,stroke:#15171c,color:#15171c
    class F,A sky
    class T,S,M sun
```

The index stays on your machine, and there’s no API key to set up.

## Good to know

- It finds words, not meanings. Searching “timestamp formatter” won’t find `parseDate`. [ContextLens Turbo](https://github.com/cukeric/contextlense-turbo) handles that.
- It updates when the agent calls `index`, not each time you save.

## Licence

MIT, copyright © 2026 [Davor Cukeric](https://davor.cukeric.com). The banner drawing is mine and isn’t part of that licence. The bundled grammars belong to their own authors, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
