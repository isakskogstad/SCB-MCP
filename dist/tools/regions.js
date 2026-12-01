import { z } from "zod";
import { normalizeForSearch, REGION_STATS, REGIONS_BY_CODE, searchRegions, } from "../regions.js";
import { orderedCodes } from "../scb/selection.js";
import { failFrom, languageParam, ok, READ_ONLY_API, resolveLanguage, tableIdParam, } from "./helpers.js";
const MAX_MATCHES = 20;
export const registerFindRegionCode = (server, { client, config }) => {
    server.registerTool("scb_find_region_code", {
        title: "Find region code",
        description: 'Find the code for a Swedish municipality (kommun, 4 digits), county (län, 2 digits) or the whole country ("00"). ' +
            'Accent-insensitive: "Goteborg" finds Göteborg (1480). A name such as "Stockholm" returns both the municipality ' +
            "(0180) and the county (01). Pass tableId to check which of the codes exist in a specific table and to search " +
            "that table's own regions (some tables use other regional divisions).",
        inputSchema: {
            query: z
                .string()
                .trim()
                .min(1)
                .describe('Region name or code, e.g. "Lerum", "Skåne", "Goteborg", "1480"'),
            tableId: tableIdParam
                .optional()
                .describe("Optional table ID to verify the codes against"),
            language: languageParam,
        },
        annotations: READ_ONLY_API,
    }, async (args) => {
        const language = resolveLanguage(args.language, config);
        const local = searchRegions(args.query);
        const matches = local.slice(0, MAX_MATCHES).map((region) => ({
            code: region.code,
            name: region.name,
            type: region.type,
            ...(region.countyCode
                ? { county: REGIONS_BY_CODE.get(region.countyCode)?.name }
                : {}),
        }));
        let variable = "Region";
        let tableNote;
        if (args.tableId) {
            try {
                const metadata = await client.getMetadata(args.tableId, language);
                const regionVariable = metadata.dimension.Region
                    ? "Region"
                    : metadata.role?.geo?.[0];
                if (!regionVariable) {
                    tableNote = `Table ${args.tableId} has no regional variable - it only contains national figures.`;
                }
                else {
                    variable = regionVariable;
                    const dimension = metadata.dimension[regionVariable];
                    const labels = dimension.category.label ?? {};
                    const codes = orderedCodes(dimension.category.index);
                    const inTable = new Set(codes);
                    for (const match of matches)
                        match.in_table = inTable.has(match.code);
                    // Tables can have regions the built-in list lacks (e.g. labour market areas).
                    const needle = normalizeForSearch(args.query);
                    const known = new Set(matches.map((match) => match.code));
                    for (const code of codes) {
                        if (matches.length >= MAX_MATCHES)
                            break;
                        if (known.has(code))
                            continue;
                        if (code === args.query ||
                            (needle.length >= 3 &&
                                normalizeForSearch(labels[code] ?? "").includes(needle))) {
                            matches.push({
                                code,
                                name: labels[code] ?? code,
                                type: "table_specific",
                                in_table: true,
                            });
                        }
                    }
                    matches.sort((a, b) => Number(b.in_table) - Number(a.in_table));
                    if (matches.length > 0 &&
                        !matches.some((match) => match.in_table)) {
                        tableNote = `None of the matching regions exist in table ${args.tableId}. Use scb_get_table_variables with variableName="${variable}" to see its regions.`;
                    }
                }
            }
            catch (error) {
                return failFrom(error, args.tableId);
            }
        }
        if (matches.length === 0) {
            return ok({
                query: args.query,
                matches: [],
                message: `No region matches "${args.query}"`,
                hints: [
                    'Use the Swedish name (e.g. "Göteborg", not "Gothenburg"); accents are optional',
                    'Try part of the name, e.g. "kung" for Kungälv and Kungsbacka',
                    `The built-in list has ${REGION_STATS.municipalities} municipalities and ${REGION_STATS.counties} counties`,
                ],
            });
        }
        const best = matches[0];
        return ok({
            query: args.query,
            total_matches: Math.max(local.length, matches.length),
            matches,
            selection_example: { [variable]: [best.code] },
            ...(tableNote ? { note: tableNote } : {}),
        });
    });
};
export const registerGetCodelist = (server, { client, config }) => {
    server.registerTool("scb_get_codelist", {
        title: "Get code list",
        description: "Show the values of a code list - an alternative grouping of a variable, such as 5-year age groups or " +
            "counties instead of municipalities. Code list IDs are listed per variable by scb_get_table_info. " +
            'Use a code list by passing codelists={"Variable": "codelistId"} to scb_get_table_data.',
        inputSchema: {
            codelistId: z
                .string()
                .trim()
                .min(1)
                .describe('Code list ID, e.g. "agg_Ålder5år" or "vs_RegionLän99EjAggr"'),
            language: languageParam,
        },
        annotations: READ_ONLY_API,
    }, async (args) => {
        const language = resolveLanguage(args.language, config);
        try {
            const codelist = await client.getCodelist(args.codelistId, language);
            return ok({
                id: codelist.id,
                label: codelist.label,
                type: codelist.type ?? null,
                total_values: codelist.values.length,
                values: codelist.values.map((value) => ({
                    code: value.code,
                    label: value.label,
                })),
            });
        }
        catch (error) {
            return failFrom(error);
        }
    });
};
