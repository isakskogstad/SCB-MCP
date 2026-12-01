import { z } from "zod";
import { normalizeForSearch } from "../regions.js";
import { roleOf } from "../scb/jsonstat.js";
import { orderedCodes, resolveVariable } from "../scb/selection.js";
import { fail, failFrom, languageParam, ok, READ_ONLY_API, resolveLanguage, tableIdParam, } from "./helpers.js";
export const registerTableInfo = (server, { client, config }) => {
    server.registerTool("scb_get_table_info", {
        title: "Get table info",
        description: "Describe a table: title, time period, footnotes and its variables (dimensions) with code, label, " +
            "number of values, whether the variable is optional, and available code lists (alternative groupings). " +
            "Call this before fetching data so you know which variable codes to use in a selection.",
        inputSchema: { tableId: tableIdParam, language: languageParam },
        annotations: READ_ONLY_API,
    }, async (args) => {
        const language = resolveLanguage(args.language, config);
        try {
            const metadata = await client.getMetadata(args.tableId, language);
            // The catalogue entry adds period and subject; the tool works without it.
            const table = await client
                .getTable(args.tableId, language)
                .catch(() => undefined);
            const variables = metadata.id.map((code) => {
                const dimension = metadata.dimension[code];
                const codes = orderedCodes(dimension.category.index);
                const labels = dimension.category.label ?? {};
                const describe = (value) => labels[value] && labels[value] !== value
                    ? `${value} (${labels[value]})`
                    : value;
                const codelists = dimension.extension?.codelists ?? [];
                return {
                    code,
                    label: dimension.label,
                    role: roleOf(metadata, code),
                    value_count: codes.length,
                    optional: dimension.extension?.elimination ?? false,
                    example_values: codes.length <= 6
                        ? codes.map(describe)
                        : [
                            ...codes.slice(0, 3).map(describe),
                            "...",
                            ...codes.slice(-2).map(describe),
                        ],
                    ...(codelists.length > 0
                        ? {
                            codelists: codelists.map((codelist) => ({
                                id: codelist.id,
                                label: codelist.label ?? null,
                            })),
                        }
                        : {}),
                };
            });
            const contact = metadata.extension?.contact?.[0];
            return ok({
                table_id: args.tableId,
                title: table?.label ?? metadata.label,
                language,
                period: table?.firstPeriod
                    ? { first: table.firstPeriod, last: table.lastPeriod ?? null }
                    : null,
                time_unit: table?.timeUnit ?? null,
                subject: table?.paths?.[0]?.map((element) => element.label).join(" / ") ??
                    null,
                source: metadata.source ?? null,
                updated: metadata.updated ?? null,
                ...(table?.discontinued ? { discontinued: true } : {}),
                total_cells: metadata.size.reduce((a, b) => a * b, 1),
                variables,
                notes: metadata.note ?? [],
                contact: contact
                    ? {
                        name: contact.name ?? null,
                        email: contact.mail ?? null,
                        phone: contact.phone ?? null,
                    }
                    : null,
                hints: [
                    "Variables with optional=true can be left out of a selection; the result is then the total for that variable.",
                    "Use scb_get_table_variables to list or search the values of a variable.",
                    "Use scb_get_table_data with a selection to fetch data.",
                ],
            });
        }
        catch (error) {
            return failFrom(error, args.tableId);
        }
    });
};
export const registerTableVariables = (server, { client, config }) => {
    server.registerTool("scb_get_table_variables", {
        title: "Get table variables",
        description: "List the values (code and label) of the variables in a table. Use the codes in a selection for " +
            "scb_get_table_data. Use variableName to look at one variable and valueQuery to search its values " +
            '(e.g. variableName="Region", valueQuery="Lerum").',
        inputSchema: {
            tableId: tableIdParam,
            variableName: z
                .string()
                .optional()
                .describe('Variable code or label, e.g. "Region" or "ålder". Omit for all variables.'),
            valueQuery: z
                .string()
                .optional()
                .describe("Only show values whose code or label contains this text"),
            limit: z
                .number()
                .int()
                .min(1)
                .max(1000)
                .optional()
                .describe("Max values per variable (default 50)"),
            offset: z
                .number()
                .int()
                .min(0)
                .optional()
                .describe("Skip this many values (for paging through long lists)"),
            language: languageParam,
        },
        annotations: READ_ONLY_API,
    }, async (args) => {
        const language = resolveLanguage(args.language, config);
        const limit = args.limit ?? 50;
        const offset = args.offset ?? 0;
        try {
            const metadata = await client.getMetadata(args.tableId, language);
            let variableCodes = metadata.id;
            if (args.variableName) {
                const resolved = resolveVariable(metadata, args.variableName);
                if (!resolved) {
                    return fail("unknown_variable", `Variable "${args.variableName}" does not exist in table ${args.tableId}`, {
                        available_variables: metadata.id.map((code) => ({
                            code,
                            label: metadata.dimension[code].label,
                        })),
                    });
                }
                variableCodes = [resolved];
            }
            const needle = args.valueQuery
                ? normalizeForSearch(args.valueQuery)
                : "";
            const variables = variableCodes.map((code) => {
                const dimension = metadata.dimension[code];
                const labels = dimension.category.label ?? {};
                const all = orderedCodes(dimension.category.index).map((value) => ({
                    code: value,
                    label: labels[value] ?? value,
                }));
                const matching = needle
                    ? all.filter((value) => normalizeForSearch(value.code).includes(needle) ||
                        normalizeForSearch(value.label).includes(needle))
                    : all;
                const page = matching.slice(offset, offset + limit);
                return {
                    code,
                    label: dimension.label,
                    role: roleOf(metadata, code),
                    optional: dimension.extension?.elimination ?? false,
                    total_values: all.length,
                    ...(needle ? { matching_values: matching.length } : {}),
                    values: page,
                    ...(offset + page.length < matching.length
                        ? { has_more: true, next_offset: offset + page.length }
                        : {}),
                };
            });
            return ok({
                table_id: args.tableId,
                title: metadata.label,
                language,
                variables,
                selection_syntax: {
                    specific_values: '{"Region": ["0180", "1480"]}',
                    all_values: '{"Region": ["*"]}',
                    latest_periods: '{"Tid": ["TOP(5)"]}',
                    from_period: '{"Tid": ["FROM(2020)"]}',
                },
            });
        }
        catch (error) {
            return failFrom(error, args.tableId);
        }
    });
};
