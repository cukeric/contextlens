# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## Project Summary

**contextlens** — MCP context inspection tool. Provides tools for indexing, searching, and navigating codebase context through the Model Context Protocol.

## Tech Stack

- **Language:** TypeScript
- **Protocol:** MCP (Model Context Protocol)
- **Runtime:** Node.js 22

## Development Commands

```bash
npm install
npm run build
npm run dev
```

## Architecture

contextlens is an MCP server — it exposes tools that Claude Code and other MCP clients can invoke. Tools include: `context`, `get`, `index`, `outline`, `references`, `search`, `status`.

## Deployment

This is a local/self-hosted MCP tool. No VPS deployment.

## Commit Convention

`feat:`, `fix:`, `chore:`, `docs:` (Conventional Commits)

---

## WHISK-Harness Configuration

```yaml
harness_enabled: true
hard_threshold: 7
max_iterations: 5
stack_type: A              # TypeScript / Node.js / MCP
evaluator_focus:
  functionality: 45        # MCP tools must work correctly — this is infrastructure
  craft: 30
  design: 15               # minimal UI, if any
  originality: 10
sprint_contracts: docs/sprints/
specs: docs/specs/
```

**Evaluator notes for this project:**
- MCP tools must be verified by actually calling them through an MCP client — not by reading the implementation
- Test each tool: `context`, `get`, `index`, `outline`, `references`, `search`, `status`
- Verify tool schemas match what MCP clients expect
