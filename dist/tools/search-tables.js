import { z } from "zod";
import { failFrom, languageParam, ok, READ_ONLY_API, resolveLanguage, } from "./helpers.js";
export const registerSearchTables = (server, { client, config }) => {
    server.registerTool("scb_search_tables", {
        title: "Search tables",
        description: "Search the statistical database for tables. START HERE to find a table ID. " +
            'Search terms must be in the same language as the "language" parameter: Swedish terms with "sv" (default), ' +
            'English terms with "en". Use one or two specific words, e.g. "folkmängd kommun", "arbetslöshet", "KPI". ' +
            "Combine words with AND/OR. Returns table IDs, titles, time periods and variables.",
        inputSchema: {
            query: z
                .string()
                .optional()
                .describe('Search words, e.g. "medelålder" or "befolkning AND kommun". Omit to list all tables.'),
            language: languageParam,
            pageSize: z
                .number()
                .int()
                .min(1)
                .max(100)
                .optional()
                .describe("Results per page (default 10, max 100)"),
            pageNumber: z
                .number()
                .int()
                .min(1)
                .optional()
                .describe("Page number, starting at 1"),
            pastDays: z
                .number()
                .int()
                .min(1)
                .optional()
                .describe("Only tables updated in the last N days"),
            includeDiscontinued: z
                .boolean()
                .optional()
                .describe("Also include discontinued tables that are no longer updated (default false)"),
        },
        annotations: READ_ONLY_API,
    }, async (args) => {
        const language = resolveLanguage(args.language, config);
        try {
            const result = await client.searchTables({
                query: args.query,
                pastDays: args.pastDays,
                includeDiscontinued: args.includeDiscontinued,
                pageNumber: args.pageNumber,
                pageSize: args.pageSize ?? 10,
                lang: language,
            });
            const tables = result.tables.map((table) => ({
                id: table.id,
                title: table.label,
                period: table.firstPeriod &&
                    table.lastPeriod &&
                    table.firstPeriod !== table.lastPeriod
                    ? `${table.firstPeriod} - ${table.lastPeriod}`
                    : (table.firstPeriod ?? table.lastPeriod ?? null),
                time_unit: table.timeUnit ?? null,
                variables: table.variableNames ?? [],
                subject: table.paths?.[0]?.map((element) => element.label).join(" / ") ??
                    null,
                updated: table.updated?.slice(0, 10) ?? null,
                ...(table.discontinued ? { discontinued: true } : {}),
            }));
            const hints = [];
            if (tables.length === 0) {
                hints.push(language === "sv"
                    ? 'No hits. Search terms must be Swedish when language is "sv" - or set language to "en" for English terms.'
                    : 'No hits. Search terms must be English when language is "en" - or set language to "sv" for Swedish terms.', 'Try fewer or more general words, or the word stem (e.g. "arbetslös" instead of "arbetslöshetstal").');
                if (!args.includeDiscontinued)
                    hints.push("Set includeDiscontinued=true to also search older, discontinued tables.");
            }
            else {
                hints.push("Next: call scb_get_table_info with a table id to see its variables.");
                if (result.page.totalPages > result.page.pageNumber) {
                    hints.push(`More results: call again with pageNumber=${result.page.pageNumber + 1}, or narrow the query.`);
                }
            }
            return ok({
                query: args.query ?? null,
                language,
                total_results: result.page.totalElements,
                page: result.page.pageNumber,
                total_pages: result.page.totalPages,
                tables,
                hints,
            });
        }
        catch (error) {
            return failFrom(error);
        }
    });
};
