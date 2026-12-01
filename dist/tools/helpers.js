import { z } from "zod";
import { ScbApiError } from "../scb/client.js";
export const READ_ONLY_API = {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: true,
};
export const READ_ONLY_LOCAL = {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
};
export const languageParam = z
    .enum(["sv", "en"])
    .optional()
    .describe('Language for titles and labels: "sv" (Swedish) or "en" (English). Defaults to the server default (sv).');
export const tableIdParam = z
    .string()
    .trim()
    .min(1)
    .describe('Table ID from scb_search_tables, e.g. "TAB637"');
export const selectionParam = z
    .record(z.string(), z.union([z.array(z.string()), z.string()]))
    .optional()
    .describe('Which values to fetch per variable: {"VariableCode": ["value", ...]}. ' +
    'Values are codes from scb_get_table_variables, or expressions: "*" (all), "14*" (wildcard), ' +
    '"TOP(5)" (latest 5 periods), "FROM(2020)", "RANGE(2015,2020)". ' +
    'Example: {"Region": ["0180", "1480"], "Tid": ["TOP(5)"]}. ' +
    "Variables you leave out get a sensible default: optional variables are totalled, time uses the latest period.");
export const codelistsParam = z
    .record(z.string(), z.string())
    .optional()
    .describe('Optional alternative groupings per variable: {"VariableCode": "codelistId"}, e.g. {"Alder": "agg_Ålder5år"} for 5-year age groups. ' +
    "Available code lists are shown by scb_get_table_info. Selection values for that variable must then be codes from the code list.");
export function resolveLanguage(language, config) {
    return language ?? config.defaultLanguage;
}
/**
 * Serialize a tool result. Pretty-printed for readability, but entries of any
 * `records` array are kept on one line each to save tokens on large results.
 */
export function formatJson(data) {
    const lines = [];
    const json = JSON.stringify(data, (key, value) => {
        if (key === "records" && Array.isArray(value)) {
            return value.map((record) => {
                lines.push(JSON.stringify(record));
                return `\u0000${lines.length - 1}\u0000`;
            });
        }
        return value;
    }, 2);
    return json.replace(/"\\u0000(\d+)\\u0000"/g, (_, index) => lines[Number(index)]);
}
export function ok(data) {
    return { content: [{ type: "text", text: formatJson(data) }] };
}
export function fail(type, message, extra = {}) {
    return {
        isError: true,
        content: [
            {
                type: "text",
                text: formatJson({ error: { type, message, ...extra } }),
            },
        ],
    };
}
/** Convert anything thrown inside a tool into a helpful error result. */
export function failFrom(error, tableId) {
    if (error instanceof ScbApiError) {
        if (error.status === 404) {
            return fail("not_found", tableId ? `Table "${tableId}" does not exist` : error.message, {
                suggestions: [
                    'Use scb_search_tables to find valid table IDs (they look like "TAB637")',
                ],
            });
        }
        if (error.status === 429) {
            return fail("rate_limited", error.message, {
                suggestions: ["Wait about 10 seconds and try again"],
            });
        }
        if (error.status === 0) {
            return fail("api_unreachable", error.message, {
                suggestions: ["Try again in a moment"],
            });
        }
        return fail("api_error", error.message, {
            ...(error.detail ? { detail: error.detail } : {}),
            suggestions: [
                "Use scb_test_selection to check the selection",
                "Use scb_get_table_variables to see valid variables and values",
            ],
        });
    }
    return fail("internal_error", error instanceof Error ? error.message : String(error));
}
/** Fetch the code lists named in a `codelists` tool argument. */
export async function loadCodelists(client, codelists, language) {
    const loaded = {};
    for (const [variable, codelistId] of Object.entries(codelists ?? {})) {
        try {
            loaded[variable] = await client.getCodelist(codelistId, language);
        }
        catch (error) {
            if (error instanceof ScbApiError &&
                (error.status === 404 || error.status === 400)) {
                throw new ScbApiError(`Code list "${codelistId}" does not exist`, 400);
            }
            throw error;
        }
    }
    return loaded;
}
