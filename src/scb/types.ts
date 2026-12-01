import { z } from "zod";

/**
 * Schemas for the parts of PxWebApi v2 responses this server relies on.
 * They are deliberately loose: unknown fields are ignored so that additions
 * to the API do not break the server.
 */

export const ConfigResponseSchema = z.object({
  apiVersion: z.string(),
  appVersion: z.string().optional(),
  languages: z.array(z.object({ id: z.string(), label: z.string() })),
  defaultLanguage: z.string(),
  maxDataCells: z.number(),
  maxCallsPerTimeWindow: z.number(),
  timeWindow: z.number(),
  license: z.string().optional(),
  sourceReferences: z
    .array(z.object({ language: z.string(), text: z.string() }))
    .optional(),
  defaultDataFormat: z.string().optional(),
  dataFormats: z.array(z.string()).optional(),
});

const PathElementSchema = z.object({ id: z.string(), label: z.string() });

export const TableSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().nullish(),
  updated: z.string().nullish(),
  firstPeriod: z.string().nullish(),
  lastPeriod: z.string().nullish(),
  category: z.string().nullish(),
  variableNames: z.array(z.string()).nullish(),
  source: z.string().nullish(),
  subjectCode: z.string().nullish(),
  timeUnit: z.string().nullish(),
  discontinued: z.boolean().nullish(),
  paths: z.array(z.array(PathElementSchema)).nullish(),
});

export const TablesResponseSchema = z.object({
  language: z.string(),
  tables: z.array(TableSchema),
  page: z.object({
    pageNumber: z.number(),
    pageSize: z.number(),
    totalElements: z.number(),
    totalPages: z.number(),
  }),
});

const CodelistRefSchema = z.object({
  id: z.string(),
  label: z.string().nullish(),
  type: z.string().nullish(),
});

const DimensionSchema = z.object({
  label: z.string(),
  category: z.object({
    index: z.record(z.string(), z.number()),
    label: z.record(z.string(), z.string()).optional(),
    unit: z
      .record(
        z.string(),
        z.object({
          base: z.string().optional(),
          decimals: z.number().optional(),
        }),
      )
      .optional(),
  }),
  extension: z
    .object({
      elimination: z.boolean().optional(),
      eliminationValueCode: z.string().optional(),
      codelists: z.array(CodelistRefSchema).optional(),
    })
    .optional(),
});

/** A JSON-stat 2.0 dataset, used for both table metadata and data. */
export const DatasetSchema = z.object({
  class: z.literal("dataset"),
  label: z.string(),
  source: z.string().optional(),
  updated: z.string().optional(),
  note: z.array(z.string()).optional(),
  role: z
    .object({
      time: z.array(z.string()).optional(),
      metric: z.array(z.string()).optional(),
      geo: z.array(z.string()).optional(),
    })
    .optional(),
  id: z.array(z.string()),
  size: z.array(z.number()),
  dimension: z.record(z.string(), DimensionSchema),
  value: z.array(z.number().nullable()).nullish(),
  status: z
    .union([z.record(z.string(), z.string()), z.array(z.string()), z.string()])
    .optional(),
  extension: z
    .object({
      px: z.record(z.string(), z.unknown()).optional(),
      contact: z
        .array(
          z.object({
            name: z.string().optional(),
            organization: z.string().optional(),
            mail: z.string().optional(),
            phone: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export const CodelistSchema = z.object({
  id: z.string(),
  label: z.string(),
  type: z.string().optional(),
  values: z.array(z.object({ code: z.string(), label: z.string() })),
});

export type ConfigResponse = z.infer<typeof ConfigResponseSchema>;
export type Table = z.infer<typeof TableSchema>;
export type TablesResponse = z.infer<typeof TablesResponseSchema>;
export type Dataset = z.infer<typeof DatasetSchema>;
export type Dimension = z.infer<typeof DimensionSchema>;
export type Codelist = z.infer<typeof CodelistSchema>;

/** One entry in the body of a POST /tables/{id}/data request. */
export interface SelectionItem {
  variableCode: string;
  valueCodes: string[];
  codelist?: string;
}
