import { orderedCodes } from "./selection.js";
import type { Dataset } from "./types.js";

export type DataRecord = Record<string, string | number | null>;

export interface VariableSummary {
  code: string;
  label: string;
  role: "time" | "metric" | "geo" | null;
  value_count: number;
  /** Units per value code; only present for the metric (contents) variable. */
  units?: Record<string, string>;
}

export interface TabularData {
  variables: VariableSummary[];
  /** Variables with a single value. They apply to every record and are left out of the records. */
  fixed: Record<string, { code: string; label?: string }>;
  records: DataRecord[];
  total_rows: number;
  truncated: boolean;
}

export function roleOf(
  dataset: Dataset,
  code: string,
): VariableSummary["role"] {
  if (dataset.role?.time?.includes(code)) return "time";
  if (dataset.role?.metric?.includes(code)) return "metric";
  if (dataset.role?.geo?.includes(code) || code === "Region") return "geo";
  return null;
}

function statusAt(
  status: Dataset["status"],
  flatIndex: number,
): string | undefined {
  if (status === undefined) return undefined;
  if (typeof status === "string") return status;
  if (Array.isArray(status)) return status[flatIndex];
  return status[String(flatIndex)];
}

/**
 * Flatten a JSON-stat 2.0 dataset into one record per data cell.
 *
 * Each record holds, per variable with more than one value, the value code
 * under the variable's own code (e.g. `Region: "1441"`) and its label under
 * `<code>_label` when the label differs from the code, plus `value` (and
 * `status` for missing values). Single-valued variables are reported once in
 * `fixed` instead of being repeated on every record.
 */
export function toRecords(dataset: Dataset, maxRows: number): TabularData {
  const dimensions = dataset.id.map((id) => {
    const dimension = dataset.dimension[id];
    const codes = orderedCodes(dimension.category.index);
    return { id, dimension, codes, labels: dimension.category.label ?? {} };
  });

  const variables: VariableSummary[] = dimensions.map(
    ({ id, dimension, codes }) => {
      const summary: VariableSummary = {
        code: id,
        label: dimension.label,
        role: roleOf(dataset, id),
        value_count: codes.length,
      };
      const units = dimension.category.unit;
      if (units) {
        const entries = codes
          .filter((code) => units[code]?.base)
          .map((code) => [code, units[code].base as string]);
        if (entries.length > 0) summary.units = Object.fromEntries(entries);
      }
      return summary;
    },
  );

  const fixed: TabularData["fixed"] = {};
  for (const { id, codes, labels } of dimensions) {
    if (codes.length !== 1) continue;
    const code = codes[0];
    fixed[id] = {
      code,
      ...(labels[code] !== undefined && labels[code] !== code
        ? { label: labels[code] }
        : {}),
    };
  }

  const values = dataset.value ?? [];
  const records: DataRecord[] = [];
  const limit = Math.min(values.length, maxRows);
  const positions = new Array<number>(dimensions.length);

  for (let flatIndex = 0; flatIndex < limit; flatIndex++) {
    // The value array is in row-major order: the last dimension varies fastest.
    let remainder = flatIndex;
    for (let d = dimensions.length - 1; d >= 0; d--) {
      const size = dimensions[d].codes.length || 1;
      positions[d] = remainder % size;
      remainder = Math.floor(remainder / size);
    }

    const record: DataRecord = {};
    dimensions.forEach(({ id, codes, labels }, d) => {
      if (codes.length === 1) return;
      const code = codes[positions[d]];
      record[id] = code;
      const label = labels[code];
      if (label !== undefined && label !== code) record[`${id}_label`] = label;
    });

    const value = values[flatIndex];
    record.value = value;
    if (value === null) {
      const status = statusAt(dataset.status, flatIndex);
      if (status !== undefined) record.status = status;
    }
    records.push(record);
  }

  return {
    variables,
    fixed,
    records,
    total_rows: values.length,
    truncated: values.length > limit,
  };
}
