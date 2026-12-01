import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig, SERVER_NAME, SERVER_VERSION } from "./config.js";
import { ALL_REGIONS } from "./regions.js";
import { ScbClient } from "./scb/client.js";
import { TOOLS } from "./tools/index.js";
/** Sent to the client on connect; most clients pass it on to the model. */
export const INSTRUCTIONS = `Official Swedish statistics from Statistics Sweden (SCB). Workflow: 1) scb_search_tables to find a table (Swedish search terms with language "sv", English with "en"). 2) scb_get_table_info to see its variables. 3) scb_get_table_data with a selection such as {"Region": ["0180"], "Tid": ["TOP(5)"]}. Variables you leave out are totalled if optional; time defaults to the latest period. Always cite SCB and the table ID, and never invent figures - fetch them.

More detail:
- Look up value codes with scb_get_table_variables, and region codes with scb_find_region_code ("00" = Sweden, 2 digits = county, 4 digits = municipality).
- Selection values are codes or expressions: "*" (all), "14*" (wildcard), TOP(n) (latest n periods), FROM(x), TO(x), RANGE(x,y).
- scb_preview_data shows a small sample of a table; scb_test_selection checks a selection without fetching.
- Code lists (scb_get_codelist) give alternative groupings such as 5-year age groups; pass them as codelists={"Alder": "agg_Ålder5år"}.
- Results are capped per call; if "truncated" is true, narrow the selection.`;
/** Shared across all sessions of a process so the cache and rate limiter are global. */
let sharedClient;
export function getSharedClient(config) {
    sharedClient ??= new ScbClient({
        baseUrl: config.apiBaseUrl,
        cacheTtlMs: config.cacheTtlMs,
        requestTimeoutMs: config.requestTimeoutMs,
    });
    return sharedClient;
}
/**
 * Build a fully configured MCP server. Transport-agnostic: connect the result
 * to stdio (src/index.ts) or Streamable HTTP (src/http.ts).
 */
export function createServer(options = {}) {
    const config = options.config ?? loadConfig();
    const client = options.client ?? getSharedClient(config);
    const server = new McpServer({ name: SERVER_NAME, title: "SCB Statistics", version: SERVER_VERSION }, { instructions: INSTRUCTIONS });
    for (const register of TOOLS)
        register(server, { client, config });
    server.registerResource("regions", "scb://regions", {
        title: "Swedish regions",
        description: "Codes and names of all Swedish counties and municipalities",
        mimeType: "application/json",
    }, async (uri) => ({
        contents: [
            {
                uri: uri.href,
                mimeType: "application/json",
                text: JSON.stringify(ALL_REGIONS),
            },
        ],
    }));
    server.registerResource("guide", "scb://guide", {
        title: "Usage guide",
        description: "How to find tables and build selections with this server",
        mimeType: "text/plain",
    }, async (uri) => ({
        contents: [{ uri: uri.href, mimeType: "text/plain", text: INSTRUCTIONS }],
    }));
    server.registerPrompt("find_statistics", {
        title: "Find statistics",
        description: "Find and present official Swedish statistics on a topic, optionally for a specific region",
        argsSchema: {
            topic: z
                .string()
                .describe('What you want statistics about, e.g. "arbetslöshet" or "housing prices"'),
            region: z
                .string()
                .optional()
                .describe('Municipality or county, e.g. "Göteborg". Omit for all of Sweden.'),
        },
    }, ({ topic, region }) => ({
        messages: [
            {
                role: "user",
                content: {
                    type: "text",
                    text: `Find official statistics from SCB about "${topic}"${region ? ` for ${region}` : " for Sweden"}.\n\n` +
                        "1. Search for suitable tables with scb_search_tables (Swedish search terms work best).\n" +
                        "2. Inspect the best candidate with scb_get_table_info.\n" +
                        (region
                            ? `3. Look up the region code for "${region}" with scb_find_region_code (pass the table ID).\n`
                            : "") +
                        `${region ? 4 : 3}. Fetch the latest figures and a few years of history with scb_get_table_data.\n` +
                        `${region ? 5 : 4}. Summarise the result with units, and cite SCB and the table ID.`,
                },
            },
        ],
    }));
    server.registerPrompt("compare_regions", {
        title: "Compare regions",
        description: "Compare two or more Swedish municipalities or counties on a topic",
        argsSchema: {
            regions: z
                .string()
                .describe('Comma-separated regions, e.g. "Lerum, Stockholm"'),
            topic: z
                .string()
                .describe('What to compare, e.g. "medelålder" or "befolkningsutveckling"'),
        },
    }, ({ regions, topic }) => ({
        messages: [
            {
                role: "user",
                content: {
                    type: "text",
                    text: `Compare ${regions} with regard to "${topic}" using official statistics from SCB.\n\n` +
                        "1. Find a table that has a Region variable with scb_search_tables and scb_get_table_info.\n" +
                        "2. Look up each region code with scb_find_region_code, passing the table ID.\n" +
                        "3. Fetch the same periods for all regions in one scb_get_table_data call.\n" +
                        "4. Present the comparison in a table, note differences in population size where relevant, " +
                        "and cite SCB and the table ID.",
                },
            },
        ],
    }));
    return server;
}
