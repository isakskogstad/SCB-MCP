import type { Dataset } from "../src/scb/types.js";

/** A cut-down version of TAB637 (mean age by region and sex). */
export function metadataFixture(): Dataset {
  return {
    class: "dataset",
    label: "Befolkningens medelålder efter region och kön. År 2021-2025",
    source: "SCB",
    updated: "2026-02-24T07:00:00Z",
    note: ["Fotnot om regional indelning."],
    role: { time: ["Tid"], metric: ["ContentsCode"] },
    id: ["Region", "Kon", "ContentsCode", "Tid"],
    size: [5, 3, 1, 5],
    dimension: {
      Region: {
        label: "region",
        category: {
          index: { "00": 0, "01": 1, "0180": 2, "14": 3, "1441": 4 },
          label: {
            "00": "Riket",
            "01": "Stockholms län",
            "0180": "Stockholm",
            "14": "Västra Götalands län",
            "1441": "Lerum",
          },
        },
        extension: {
          elimination: true,
          codelists: [
            { id: "vs_RegionLän99EjAggr", label: "Län", type: "Valueset" },
          ],
        },
      },
      Kon: {
        label: "kön",
        category: {
          index: { "1": 0, "2": 1, "1+2": 2 },
          label: { "1": "män", "2": "kvinnor", "1+2": "totalt" },
        },
        extension: { elimination: true },
      },
      ContentsCode: {
        label: "tabellinnehåll",
        category: {
          index: { BE0101G9: 0 },
          label: { BE0101G9: "Medelålder" },
          unit: { BE0101G9: { base: "medelvärde", decimals: 1 } },
        },
        extension: { elimination: false },
      },
      Tid: {
        label: "år",
        category: {
          index: { "2021": 0, "2022": 1, "2023": 2, "2024": 3, "2025": 4 },
          label: {
            "2021": "2021",
            "2022": "2022",
            "2023": "2023",
            "2024": "2024",
            "2025": "2025",
          },
        },
        extension: { elimination: false },
      },
    },
    extension: {
      px: { tableid: "TAB637" },
      contact: [
        {
          name: "Statistikservice",
          mail: "information@scb.se",
          phone: "010-479 50 00",
        },
      ],
    },
  };
}

/**
 * Data for Region [0180, 1441] x Tid [2024, 2025].
 *
 * JSON.parse (like any JS object) orders the integer-like key "1441" before
 * "0180", while the API's index says 0180 comes first. Decoding must follow
 * the index, otherwise the two regions' values are swapped.
 */
export function dataFixture(): Dataset {
  return JSON.parse(
    JSON.stringify({
      class: "dataset",
      label: "Befolkningens medelålder efter region och år",
      source: "SCB",
      updated: "2026-02-24T07:00:00Z",
      note: ["Fotnot om regional indelning."],
      role: { time: ["Tid"], metric: ["ContentsCode"] },
      id: ["Region", "ContentsCode", "Tid"],
      size: [2, 1, 2],
      dimension: {
        Region: {
          label: "region",
          category: {
            index: { "0180": 0, "1441": 1 },
            label: { "0180": "Stockholm", "1441": "Lerum" },
          },
        },
        ContentsCode: {
          label: "tabellinnehåll",
          category: {
            index: { BE0101G9: 0 },
            label: { BE0101G9: "Medelålder" },
            unit: { BE0101G9: { base: "medelvärde", decimals: 1 } },
          },
        },
        Tid: {
          label: "år",
          category: {
            index: { "2024": 0, "2025": 1 },
            label: { "2024": "2024", "2025": "2025" },
          },
        },
      },
      value: [40.4, 40.7, 40.8, null],
      status: { "3": ".." },
    }),
  ) as Dataset;
}

export const configFixture = {
  apiVersion: "2.3.2",
  appVersion: "2.8.0",
  languages: [
    { id: "en", label: "English" },
    { id: "sv", label: "Svenska" },
  ],
  defaultLanguage: "sv",
  maxDataCells: 150000,
  maxCallsPerTimeWindow: 30,
  timeWindow: 10,
  license: "https://creativecommons.org/share-your-work/public-domain/cc0/",
  sourceReferences: [
    { language: "en", text: "Source: Statistics Sweden" },
    { language: "sv", text: "Källa: SCB" },
  ],
};

export const tableFixture = {
  id: "TAB637",
  label: "Befolkningens medelålder efter region och kön. År 1998-2025",
  description: "",
  updated: "2026-02-24T07:00:00Z",
  firstPeriod: "1998",
  lastPeriod: "2025",
  variableNames: ["region", "kön", "tabellinnehåll", "år"],
  source: "SCB",
  subjectCode: "BE",
  timeUnit: "Annual",
  paths: [
    [
      { id: "BE", label: "Befolkning" },
      { id: "BE0101", label: "Befolkningsstatistik" },
    ],
  ],
};

export const codelistFixture = {
  id: "vs_RegionLän99EjAggr",
  label: "Län",
  type: "Valueset",
  values: [
    { code: "01", label: "Stockholms län", valueMap: ["01"] },
    { code: "14", label: "Västra Götalands län", valueMap: ["14"] },
  ],
};

export interface RecordedRequest {
  url: string;
  method: string;
  body?: unknown;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** A fetch replacement that serves the fixtures above and records every request. */
export function mockFetch(): {
  fetch: typeof fetch;
  requests: RecordedRequest[];
} {
  const requests: RecordedRequest[] = [];
  const impl = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body =
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ url: url.toString(), method, body });

    const path = decodeURIComponent(url.pathname.replace(/^\/api\/v2/, ""));
    if (path === "/config") return json(configFixture);
    if (path === "/tables") {
      const query = url.searchParams.get("query");
      const tables = query === "ingenting" ? [] : [tableFixture];
      return json({
        language: url.searchParams.get("lang") ?? "sv",
        tables,
        page: {
          pageNumber: 1,
          pageSize: 10,
          totalElements: tables.length,
          totalPages: 1,
        },
      });
    }
    if (path === "/tables/TAB637") return json(tableFixture);
    if (path === "/tables/TAB637/metadata") return json(metadataFixture());
    if (path === "/tables/TAB637/data" && method === "POST")
      return json(dataFixture());
    if (path === "/codelists/vs_RegionLän99EjAggr")
      return json(codelistFixture);
    if (path.startsWith("/tables/"))
      return json(
        { type: "Parameter error", title: "Non-existent table", status: 404 },
        404,
      );
    return json({ title: "Not found", status: 404 }, 404);
  };
  return { fetch: impl as typeof fetch, requests };
}
