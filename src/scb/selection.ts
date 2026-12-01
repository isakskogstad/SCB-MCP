import { normalizeForSearch } from "../regions.js";
import type { Codelist, Dataset, SelectionItem } from "./types.js";

/** Selection as supplied by an MCP client: variable -> value codes or expressions. */
export type SelectionInput = Record<string, string[] | string>;

export interface ResolvedSelection {
  /** Request body for the API. Empty if there are errors. */
  items: SelectionItem[];
  /** Things the server did on the caller's behalf (auto-filled or translated). */
  notes: string[];
  errors: string[];
  suggestions: string[];
  /** Number of data cells the selection will produce. */
  cells: number;
  /** The concrete value codes each included variable resolves to, in table order. */
  selectedCodes: Record<string, string[]>;
}

const TIME_ALIASES = [
  "tid",
  "time",
  "year",
  "ar",
  "manad",
  "month",
  "kvartal",
  "quarter",
  "period",
];
const METRIC_ALIASES = [
  "contentscode",
  "contents",
  "tabellinnehall",
  "observations",
  "measure",
];
const REGION_ALIASES = ["region", "kommun", "lan", "municipality", "county"];

/** Value codes of a dimension in the order the API defines them. */
export function orderedCodes(index: Record<string, number>): string[] {
  // Never rely on object key order here: JavaScript puts integer-like keys
  // ("1441") before other keys ("0180"), which would scramble the order.
  return Object.entries(index)
    .sort((a, b) => a[1] - b[1])
    .map(([code]) => code);
}

/** Find the variable code that a user-supplied name refers to. */
export function resolveVariable(
  metadata: Dataset,
  name: string,
): string | undefined {
  const codes = metadata.id.filter((code) => metadata.dimension[code]);
  if (codes.includes(name)) return name;

  const lower = name.toLowerCase();
  const byCode = codes.find((code) => code.toLowerCase() === lower);
  if (byCode) return byCode;

  const normalized = normalizeForSearch(name);
  const byLabel = codes.filter(
    (code) => normalizeForSearch(metadata.dimension[code].label) === normalized,
  );
  if (byLabel.length === 1) return byLabel[0];

  if (TIME_ALIASES.includes(normalized) && metadata.role?.time?.length === 1)
    return metadata.role.time[0];
  if (
    METRIC_ALIASES.includes(normalized) &&
    metadata.role?.metric?.length === 1
  )
    return metadata.role.metric[0];
  if (REGION_ALIASES.includes(normalized) && codes.includes("Region"))
    return "Region";
  return undefined;
}

const TOP_BOTTOM = /^(TOP|BOTTOM)\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)$/i;
const RANGE = /^RANGE\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)$/i;
const FROM_TO = /^(FROM|TO)\(\s*([^,()]+?)\s*\)$/i;

function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

interface ValueResolution {
  /** Value codes/expressions to send to the API. */
  sent: string[];
  /** Positions (in the ordered code list) that end up selected. */
  selected: Set<number>;
}

function resolveValues(
  variable: string,
  values: string[],
  codes: string[],
  labels: Record<string, string>,
  isTime: boolean,
  result: ResolvedSelection,
): ValueResolution {
  const sent: string[] = [];
  const selected = new Set<number>();
  const position = new Map(codes.map((code, i) => [code, i]));
  const addRange = (from: number, to: number) => {
    for (let i = Math.max(0, from); i <= Math.min(codes.length - 1, to); i++)
      selected.add(i);
  };
  const unknownValue = (value: string) => {
    result.errors.push(
      `Value "${value}" does not exist for variable "${variable}"`,
    );
    const needle = normalizeForSearch(value);
    const similar = needle
      ? codes
          .filter(
            (code) =>
              normalizeForSearch(code).includes(needle) ||
              normalizeForSearch(labels[code] ?? "").includes(needle),
          )
          .slice(0, 5)
      : [];
    result.suggestions.push(
      similar.length > 0
        ? `For "${variable}", did you mean: ${similar.map((code) => `"${code}" (${labels[code] ?? code})`).join(", ")}?`
        : `Use scb_get_table_variables with variableName="${variable}" to list valid values`,
    );
  };

  for (const raw of values) {
    const value = String(raw).trim();

    const topBottom = value.match(TOP_BOTTOM);
    if (topBottom) {
      const count = Number(topBottom[2]);
      const offset = Number(topBottom[3] ?? 0);
      if (count < 1) {
        result.errors.push(
          `"${value}" for variable "${variable}" must select at least one value`,
        );
        continue;
      }
      // TOP counts from the start of the value list, except for time
      // variables where it counts from the latest period. BOTTOM is the reverse.
      const fromEnd = (topBottom[1].toUpperCase() === "TOP") === isTime;
      const start = fromEnd ? codes.length - offset - count : offset;
      addRange(start, start + count - 1);
      sent.push(value);
      continue;
    }

    const range = value.match(RANGE);
    if (range) {
      const from = position.get(range[1]);
      const to = position.get(range[2]);
      if (from === undefined) unknownValue(range[1]);
      if (to === undefined) unknownValue(range[2]);
      if (from !== undefined && to !== undefined) {
        addRange(Math.min(from, to), Math.max(from, to));
        sent.push(value);
      }
      continue;
    }

    const fromTo = value.match(FROM_TO);
    if (fromTo) {
      const at = position.get(fromTo[2]);
      if (at === undefined) {
        unknownValue(fromTo[2]);
      } else {
        if (fromTo[1].toUpperCase() === "FROM") addRange(at, codes.length - 1);
        else addRange(0, at);
        sent.push(value);
      }
      continue;
    }

    if (value.includes("*") || value.includes("?")) {
      const pattern = wildcardToRegExp(value);
      const matches = codes
        .map((code, i) => (pattern.test(code) ? i : -1))
        .filter((i) => i >= 0);
      if (matches.length === 0) {
        result.errors.push(
          `Pattern "${value}" matches no values for variable "${variable}"`,
        );
      } else {
        matches.forEach((i) => selected.add(i));
        sent.push(value);
      }
      continue;
    }

    let code: string | undefined = position.has(value) ? value : undefined;
    if (!code)
      code = codes.find(
        (candidate) => candidate.toLowerCase() === value.toLowerCase(),
      );
    if (!code) {
      // Allow labels ("Lerum", "män") in place of codes when unambiguous.
      const needle = normalizeForSearch(value);
      const byLabel = needle
        ? codes.filter(
            (candidate) =>
              normalizeForSearch(labels[candidate] ?? "") === needle,
          )
        : [];
      if (byLabel.length === 1) {
        code = byLabel[0];
        result.notes.push(
          `"${value}" was interpreted as ${variable} code "${code}"`,
        );
      }
    }
    if (!code) {
      unknownValue(value);
      continue;
    }
    selected.add(position.get(code)!);
    sent.push(code);
  }

  return { sent, selected };
}

/**
 * Turn a user-supplied selection into a valid API request.
 *
 * Variables left out are handled the way the API expects: variables that allow
 * elimination are omitted (the API then returns the total), the time variable
 * defaults to the latest period and other mandatory variables to all values.
 */
export function resolveSelection(
  metadata: Dataset,
  input: SelectionInput | undefined,
  codelists: Record<string, Codelist> = {},
): ResolvedSelection {
  const result: ResolvedSelection = {
    items: [],
    notes: [],
    errors: [],
    suggestions: [],
    cells: 1,
    selectedCodes: {},
  };
  const variableCodes = metadata.id.filter((code) => metadata.dimension[code]);
  const availableText = `Available variables: ${variableCodes.map((code) => `${code} (${metadata.dimension[code].label})`).join(", ")}`;

  const requested = new Map<string, string[]>();
  for (const [name, rawValues] of Object.entries(input ?? {})) {
    const code = resolveVariable(metadata, name);
    if (!code) {
      result.errors.push(`Variable "${name}" does not exist in this table`);
      if (!result.suggestions.includes(availableText))
        result.suggestions.push(availableText);
      continue;
    }
    if (code !== name)
      result.notes.push(`Variable "${name}" was interpreted as "${code}"`);
    const values = (Array.isArray(rawValues) ? rawValues : [rawValues]).filter(
      (value) =>
        value !== undefined && value !== null && String(value).trim() !== "",
    );
    if (values.length > 0)
      requested.set(code, [
        ...(requested.get(code) ?? []),
        ...values.map(String),
      ]);
  }

  const requestedCodelists = new Map<string, Codelist>();
  for (const [name, codelist] of Object.entries(codelists)) {
    const code = resolveVariable(metadata, name);
    if (!code) {
      result.errors.push(
        `Variable "${name}" (in codelists) does not exist in this table`,
      );
      if (!result.suggestions.includes(availableText))
        result.suggestions.push(availableText);
      continue;
    }
    const allowed =
      metadata.dimension[code].extension?.codelists?.map((entry) => entry.id) ??
      [];
    if (!allowed.includes(codelist.id)) {
      result.errors.push(
        `Code list "${codelist.id}" is not available for variable "${code}"`,
      );
      result.suggestions.push(
        allowed.length > 0
          ? `Code lists for "${code}": ${allowed.join(", ")}`
          : `Variable "${code}" has no code lists in this table`,
      );
      continue;
    }
    requestedCodelists.set(code, codelist);
  }

  for (const code of variableCodes) {
    const dimension = metadata.dimension[code];
    const codelist = requestedCodelists.get(code);
    const codes = codelist
      ? codelist.values.map((value) => value.code)
      : orderedCodes(dimension.category.index);
    const labels = codelist
      ? Object.fromEntries(
          codelist.values.map((value) => [value.code, value.label]),
        )
      : (dimension.category.label ?? {});

    let values = requested.get(code);
    if (!values) {
      if (codelist) {
        values = ["*"];
      } else if (dimension.extension?.elimination) {
        continue; // Omitted: the API returns the total for this variable.
      } else if (metadata.role?.time?.includes(code)) {
        values = ["TOP(1)"];
        result.notes.push(
          `"${code}" was not specified - using the latest period (TOP(1))`,
        );
      } else {
        values = ["*"];
        if (codes.length > 1)
          result.notes.push(
            `"${code}" was not specified - using all ${codes.length} values`,
          );
      }
    }

    const { sent, selected } = resolveValues(
      code,
      values,
      codes,
      labels,
      metadata.role?.time?.includes(code) ?? false,
      result,
    );
    if (sent.length > 0) {
      result.items.push({
        variableCode: code,
        valueCodes: sent,
        ...(codelist ? { codelist: codelist.id } : {}),
      });
      result.cells *= Math.max(1, selected.size);
      result.selectedCodes[code] = codes.filter((_, i) => selected.has(i));
    }
  }

  if (result.errors.length > 0) {
    result.items = [];
    result.cells = 0;
    result.selectedCodes = {};
  }
  return result;
}
