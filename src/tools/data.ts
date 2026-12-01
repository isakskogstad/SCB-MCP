import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Language } from "../config.js";
import { toRecords } from "../scb/jsonstat.js";
import {
  orderedCodes,
  resolveSelection,
  ResolvedSelection,
  SelectionInput,
} from "../scb/selection.js";
import type { Dataset, SelectionItem } from "../scb/types.js";
import {
  codelistsParam,
  fail,
  failFrom,
  languageParam,
  loadCodelists,
  ok,
  READ_ONLY_API,
  RegisterTool,
  resolveLanguage,
  selectionParam,
  tableIdParam,
  ToolContext,
} from "./helpers.js";

const PREVIEW_VALUES_PER_VARIABLE = 2;

interface DataArgs {
  tableId: string;
  selection?: SelectionInput;
  codelists?: Record<string, string>;
  language?: Language;
}

interface Prepared {
  language: Language;
  metadata: Dataset;
  resolved: ResolvedSelection;
  maxCells: number;
}

async function prepare(
  { client, config }: ToolContext,
  args: DataArgs,
): Promise<Prepared> {
  const language = resolveLanguage(args.language, config);
  const [metadata, apiConfig, codelists] = await Promise.all([
    client.getMetadata(args.tableId, language),
    client.getConfig(),
    loadCodelists(client, args.codelists, language),
  ]);
  return {
    language,
    metadata,
    resolved: resolveSelection(metadata, args.selection, codelists),
    maxCells: apiConfig.maxDataCells,
  };
}

function invalidSelection(
  tableId: string,
  resolved: ResolvedSelection,
): CallToolResult {
  return fail("invalid_selection", resolved.errors.join("; "), {
    table_id: tableId,
    errors: resolved.errors,
    suggestions: resolved.suggestions,
  });
}

function tooManyCells(
  tableId: string,
  cells: number,
  maxCells: number,
): CallToolResult {
  return fail(
    "too_many_cells",
    `The selection would return ${cells} data cells; the API allows at most ${maxCells}`,
    {
      table_id: tableId,
      suggestions: [
        'Select specific values instead of "*" for the largest variables',
        'Limit time with "TOP(n)" or "FROM(year)"',
        "Leave out optional variables to get totals instead of a breakdown",
      ],
    },
  );
}

function selectionAsObject(items: SelectionItem[]): Record<string, string[]> {
  return Object.fromEntries(
    items.map((item) => [item.variableCode, item.valueCodes]),
  );
}

function dataResult(
  tableId: string,
  language: Language,
  dataset: Dataset,
  items: SelectionItem[],
  maxRows: number,
) {
  const table = toRecords(dataset, maxRows);
  return {
    table_id: tableId,
    title: dataset.label,
    source: dataset.source ?? null,
    updated: dataset.updated ?? null,
    language,
    selection: selectionAsObject(items),
    variables: table.variables,
    fixed: table.fixed,
    row_count: table.records.length,
    ...(table.truncated
      ? { total_rows: table.total_rows, truncated: true }
      : {}),
    records: table.records,
    footnotes: dataset.note ?? [],
  };
}

export const registerTestSelection: RegisterTool = (server, context) => {
  server.registerTool(
    "scb_test_selection",
    {
      title: "Test selection",
      description:
        "Check a selection against a table without fetching data. Reports unknown variables or values with " +
        "suggestions, shows the selection that would be sent (including defaults for variables you left out) and " +
        "how many data cells it would return. Optional - scb_get_table_data performs the same checks.",
      inputSchema: {
        tableId: tableIdParam,
        selection: selectionParam,
        codelists: codelistsParam,
        language: languageParam,
      },
      annotations: READ_ONLY_API,
    },
    async (args) => {
      try {
        const { resolved, maxCells } = await prepare(context, args);
        const valid =
          resolved.errors.length === 0 && resolved.cells <= maxCells;
        return ok({
          table_id: args.tableId,
          valid,
          ...(resolved.errors.length > 0
            ? { errors: resolved.errors, suggestions: resolved.suggestions }
            : {}),
          ...(resolved.errors.length === 0
            ? {
                resolved_selection: selectionAsObject(resolved.items),
                data_cells: resolved.cells,
                max_data_cells: maxCells,
                ...(resolved.cells > maxCells
                  ? {
                      errors: [
                        `Too many data cells (${resolved.cells}); narrow the selection`,
                      ],
                    }
                  : {}),
              }
            : {}),
          notes: resolved.notes,
          next_step: valid
            ? "Call scb_get_table_data with the same arguments"
            : "Fix the errors, then try again",
        });
      } catch (error) {
        return failFrom(error, args.tableId);
      }
    },
  );
};

export const registerPreviewData: RegisterTool = (server, context) => {
  server.registerTool(
    "scb_preview_data",
    {
      title: "Preview data",
      description:
        "Fetch a small sample of a table (at most 2 values per variable, latest period) to see what the data " +
        "looks like - variable codes, labels, units and magnitudes - before fetching the full selection with " +
        "scb_get_table_data. Works without a selection.",
      inputSchema: {
        tableId: tableIdParam,
        selection: selectionParam,
        codelists: codelistsParam,
        language: languageParam,
      },
      annotations: READ_ONLY_API,
    },
    async (args) => {
      try {
        const { language, metadata, resolved } = await prepare(context, args);
        if (resolved.errors.length > 0)
          return invalidSelection(args.tableId, resolved);

        const isTime = (code: string) => metadata.role?.time?.includes(code) ?? false;
        const items: SelectionItem[] = resolved.items.map((item) => {
          const codes = resolved.selectedCodes[item.variableCode] ?? [];
          return {
            ...item,
            valueCodes: isTime(item.variableCode) ? codes.slice(-1) : codes.slice(0, PREVIEW_VALUES_PER_VARIABLE),
          };
        });

        // With no selection at all, also sample the optional variables so the
        // preview shows every variable of the table rather than just totals.
        if (!args.selection || Object.keys(args.selection).length === 0) {
          const included = new Set(items.map((item) => item.variableCode));
          for (const code of metadata.id) {
            if (included.has(code)) continue;
            const codes = orderedCodes(metadata.dimension[code].category.index);
            items.push({ variableCode: code, valueCodes: codes.slice(0, PREVIEW_VALUES_PER_VARIABLE) });
          }
        }

        const dataset = await context.client.getData(
          args.tableId,
          items,
          language,
        );
        return ok({
          preview: true,
          ...dataResult(
            args.tableId,
            language,
            dataset,
            items,
            context.config.maxRows,
          ),
          notes: [
            ...resolved.notes,
            "This is a sample. Call scb_get_table_data with your selection for the complete data.",
          ],
        });
      } catch (error) {
        return failFrom(error, args.tableId);
      }
    },
  );
};

export const registerGetTableData: RegisterTool = (server, context) => {
  server.registerTool(
    "scb_get_table_data",
    {
      title: "Get table data",
      description:
        "Fetch statistics from a table. Give a selection with the variable codes and value codes you want " +
        "(see scb_get_table_info / scb_get_table_variables). Variables you leave out get a sensible default: " +
        "optional variables are totalled (e.g. no Region = whole country), the time variable uses the latest period. " +
        "Returns one record per data cell with codes, labels and value. Always cite the source and table ID when " +
        "presenting the numbers.",
      inputSchema: {
        tableId: tableIdParam,
        selection: selectionParam,
        codelists: codelistsParam,
        language: languageParam,
      },
      annotations: READ_ONLY_API,
    },
    async (args) => {
      try {
        const { language, resolved, maxCells } = await prepare(context, args);
        if (resolved.errors.length > 0)
          return invalidSelection(args.tableId, resolved);
        if (resolved.cells > maxCells)
          return tooManyCells(args.tableId, resolved.cells, maxCells);

        const dataset = await context.client.getData(
          args.tableId,
          resolved.items,
          language,
        );
        const result = dataResult(
          args.tableId,
          language,
          dataset,
          resolved.items,
          context.config.maxRows,
        );
        const notes = [...resolved.notes];
        if (result.truncated) {
          notes.push(
            `Only the first ${result.row_count} of ${result.total_rows} rows are shown. Narrow the selection ` +
              "(fewer regions, periods or categories) and call again to get the rest.",
          );
        }
        return ok({ ...result, notes });
      } catch (error) {
        return failFrom(error, args.tableId);
      }
    },
  );
};
