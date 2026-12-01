#!/usr/bin/env node

/**
 * stdio entry point - for MCP clients that start the server as a local
 * process (Claude Desktop, Claude Code, Cursor, VS Code, Codex ...).
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

const server = createServer();
await server.connect(new StdioServerTransport());
// stdout is reserved for the protocol; log to stderr only.
console.error("scb-mcp running on stdio");
