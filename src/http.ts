#!/usr/bin/env node

/**
 * Streamable HTTP entry point - for hosting the server so that remote MCP
 * clients (claude.ai connectors, ChatGPT, etc.) can reach it at POST /mcp.
 *
 * Stateless: every request gets a fresh MCP server, so the process can be
 * scaled horizontally and restarted freely. The API client (cache and rate
 * limiter) is shared across requests.
 */

import { timingSafeEqual } from "node:crypto";
import { realpathSync } from "node:fs";
import {
  createServer as createHttpServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from "node:http";
import { fileURLToPath } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Config, loadConfig, SERVER_NAME, SERVER_VERSION } from "./config.js";
import { createServer } from "./server.js";

const MAX_BODY_BYTES = 1_000_000;

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

function rpcError(
  res: ServerResponse,
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
) {
  sendJson(
    res,
    status,
    { jsonrpc: "2.0", error: { code, message }, id: null },
    headers,
  );
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error("Request body too large");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function isAuthorized(req: IncomingMessage, token: string): boolean {
  const expected = Buffer.from(`Bearer ${token}`);
  const actual = Buffer.from(req.headers.authorization ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createHttpApp(config: Config = loadConfig()): Server {
  return createHttpServer(async (req, res) => {
    const path =
      new URL(req.url ?? "/", "http://localhost").pathname.replace(
        /\/+$/,
        "",
      ) || "/";

    res.setHeader("Access-Control-Allow-Origin", config.corsOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, Accept, Mcp-Protocol-Version, Mcp-Session-Id",
    );
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");

    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    if (path === "/health" && req.method === "GET") {
      sendJson(res, 200, {
        status: "ok",
        name: SERVER_NAME,
        version: SERVER_VERSION,
      });
      return;
    }

    if (path === "/" && req.method === "GET") {
      sendJson(res, 200, {
        name: SERVER_NAME,
        version: SERVER_VERSION,
        description:
          "MCP server for official Swedish statistics from Statistics Sweden (SCB)",
        mcp_endpoint: "/mcp",
        transport: "streamable-http",
        authentication: config.authToken ? "bearer" : "none",
        health: "/health",
      });
      return;
    }

    if (path !== "/mcp") {
      sendJson(res, 404, { error: "Not found" });
      return;
    }

    if (config.authToken && !isAuthorized(req, config.authToken)) {
      rpcError(
        res,
        401,
        -32001,
        "Unauthorized: missing or invalid bearer token",
        { "WWW-Authenticate": "Bearer" },
      );
      return;
    }

    if (req.method !== "POST") {
      // Stateless mode has no server-initiated stream (GET) or sessions (DELETE).
      rpcError(res, 405, -32000, "Method not allowed. Use POST.", {
        Allow: "POST, OPTIONS",
      });
      return;
    }

    let body: unknown;
    try {
      body = await readJsonBody(req);
    } catch {
      rpcError(
        res,
        400,
        -32700,
        "Parse error: request body must be valid JSON",
      );
      return;
    }

    const server = createServer({ config });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) rpcError(res, 500, -32603, "Internal server error");
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const config = loadConfig();
  const app = createHttpApp(config);
  app.listen(config.port, config.host, () => {
    console.log(
      `${SERVER_NAME} ${SERVER_VERSION} listening on http://${config.host}:${config.port}/mcp`,
    );
    console.log(
      config.authToken
        ? "Bearer token authentication is enabled"
        : "No authentication (set MCP_AUTH_TOKEN to require a token)",
    );
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => app.close(() => process.exit(0)));
  }
}
