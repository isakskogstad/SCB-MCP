import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createHttpApp } from "../src/http.js";
import { ScbClient } from "../src/scb/client.js";
import { createServer } from "../src/server.js";
import { mockFetch, RecordedRequest } from "./fixtures.js";

const config = loadConfig({});

async function connect(maxRows = config.maxRows) {
  const { fetch, requests } = mockFetch();
  const scb = new ScbClient({ baseUrl: "https://example.test/api/v2", fetch });
  const server = createServer({ config: { ...config, maxRows }, client: scb });
  const [serverTransport, clientTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientTransport);
  return { client, requests };
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ type: string; text: string }>)[0]
    .text;
  return { isError: result.isError === true, data: JSON.parse(text) };
}

const dataRequests = (requests: RecordedRequest[]) =>
  requests.filter((r) => r.method === "POST");

describe("MCP server", () => {
  it("exposes tools, prompts, resources and instructions", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "scb_search_tables",
      "scb_get_table_info",
      "scb_get_table_variables",
      "scb_find_region_code",
      "scb_get_codelist",
      "scb_test_selection",
      "scb_preview_data",
      "scb_get_table_data",
      "scb_get_api_status",
    ]);
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.inputSchema.type).toBe("object");
    }
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toEqual([
      "find_statistics",
      "compare_regions",
    ]);
    expect((await client.listResources()).resources.map((r) => r.uri)).toEqual([
      "scb://regions",
      "scb://guide",
    ]);
    expect(client.getInstructions()).toContain("scb_search_tables");
  });

  it("searches tables in the requested language", async () => {
    const { client, requests } = await connect();
    const { data } = await call(client, "scb_search_tables", {
      query: "medelålder",
      language: "en",
    });
    expect(new URL(requests[0].url).searchParams.get("lang")).toBe("en");
    expect(data.tables[0]).toMatchObject({
      id: "TAB637",
      period: "1998 - 2025",
      subject: "Befolkning / Befolkningsstatistik",
    });
  });

  it("gives hints when a search has no hits", async () => {
    const { client } = await connect();
    const { data, isError } = await call(client, "scb_search_tables", {
      query: "ingenting",
    });
    expect(isError).toBe(false);
    expect(data.total_results).toBe(0);
    expect(data.hints[0]).toContain("Swedish");
  });

  it("describes a table", async () => {
    const { client } = await connect();
    const { data } = await call(client, "scb_get_table_info", {
      tableId: "TAB637",
    });
    expect(data.period).toEqual({ first: "1998", last: "2025" });
    expect(
      data.variables.map((v: { code: string; optional: boolean }) => [
        v.code,
        v.optional,
      ]),
    ).toEqual([
      ["Region", true],
      ["Kon", true],
      ["ContentsCode", false],
      ["Tid", false],
    ]);
    expect(data.variables[0].example_values[0]).toBe("00 (Riket)");
    expect(data.variables[0].codelists).toEqual([
      { id: "vs_RegionLän99EjAggr", label: "Län" },
    ]);
    expect(data.variables[3].role).toBe("time");
  });

  it("lists and searches variable values in API order", async () => {
    const { client } = await connect();
    const all = await call(client, "scb_get_table_variables", {
      tableId: "TAB637",
      variableName: "region",
      limit: 2,
    });
    expect(all.data.variables[0].values).toEqual([
      { code: "00", label: "Riket" },
      { code: "01", label: "Stockholms län" },
    ]);
    expect(all.data.variables[0]).toMatchObject({
      total_values: 5,
      has_more: true,
      next_offset: 2,
    });

    const search = await call(client, "scb_get_table_variables", {
      tableId: "TAB637",
      variableName: "Region",
      valueQuery: "lerum",
    });
    expect(search.data.variables[0].values).toEqual([
      { code: "1441", label: "Lerum" },
    ]);

    const unknown = await call(client, "scb_get_table_variables", {
      tableId: "TAB637",
      variableName: "Inkomst",
    });
    expect(unknown.isError).toBe(true);
    expect(unknown.data.error.type).toBe("unknown_variable");
  });

  it("finds region codes and checks them against a table", async () => {
    const { client, requests } = await connect();
    const local = await call(client, "scb_find_region_code", {
      query: "Stockholm",
    });
    expect(local.data.matches.map((m: { code: string }) => m.code)).toEqual([
      "0180",
      "01",
    ]);
    expect(requests).toHaveLength(0); // answered from the built-in list

    const inTable = await call(client, "scb_find_region_code", {
      query: "Göteborg",
      tableId: "TAB637",
    });
    expect(inTable.data.matches[0]).toMatchObject({
      code: "1480",
      in_table: false,
    });
    expect(inTable.data.note).toContain(
      "None of the matching regions exist in table TAB637",
    );
  });

  it("fetches data with defaults for omitted variables", async () => {
    const { client, requests } = await connect();
    const { data, isError } = await call(client, "scb_get_table_data", {
      tableId: "TAB637",
      selection: { Region: ["0180", "1441"], Tid: ["TOP(2)"] },
    });
    expect(isError).toBe(false);
    expect(dataRequests(requests)[0].body).toEqual({
      selection: [
        { variableCode: "Region", valueCodes: ["0180", "1441"] },
        { variableCode: "ContentsCode", valueCodes: ["*"] },
        { variableCode: "Tid", valueCodes: ["TOP(2)"] },
      ],
    });
    expect(data.row_count).toBe(4);
    expect(data.records[2]).toEqual({
      Region: "1441",
      Region_label: "Lerum",
      Tid: "2024",
      value: 40.8,
    });
    expect(data.fixed.ContentsCode).toEqual({
      code: "BE0101G9",
      label: "Medelålder",
    });
    expect(data.footnotes).toEqual(["Fotnot om regional indelning."]);
  });

  it("rejects an invalid selection without calling the data endpoint", async () => {
    const { client, requests } = await connect();
    const { data, isError } = await call(client, "scb_get_table_data", {
      tableId: "TAB637",
      selection: { Region: ["9999"] },
    });
    expect(isError).toBe(true);
    expect(data.error.type).toBe("invalid_selection");
    expect(data.error.suggestions).toHaveLength(1);
    expect(dataRequests(requests)).toHaveLength(0);
  });

  it("flags truncated results", async () => {
    const { client } = await connect(3);
    const { data } = await call(client, "scb_get_table_data", {
      tableId: "TAB637",
      selection: { Region: ["0180", "1441"], Tid: ["TOP(2)"] },
    });
    expect(data).toMatchObject({
      row_count: 3,
      total_rows: 4,
      truncated: true,
    });
    expect(data.notes.at(-1)).toContain("Only the first 3 of 4 rows");
  });

  it("previews with at most two values per variable and the latest period", async () => {
    const { client, requests } = await connect();
    const { data } = await call(client, "scb_preview_data", {
      tableId: "TAB637",
    });
    expect(data.preview).toBe(true);
    expect(dataRequests(requests)[0].body).toEqual({
      selection: [
        { variableCode: "ContentsCode", valueCodes: ["BE0101G9"] },
        { variableCode: "Tid", valueCodes: ["2025"] },
        { variableCode: "Region", valueCodes: ["00", "01"] },
        { variableCode: "Kon", valueCodes: ["1", "2"] },
      ],
    });
  });

  it("validates selections and code lists", async () => {
    const { client } = await connect();
    const good = await call(client, "scb_test_selection", {
      tableId: "TAB637",
      selection: { kommun: ["Lerum"] },
    });
    expect(good.data).toMatchObject({
      valid: true,
      data_cells: 1,
      max_data_cells: 150000,
    });
    expect(good.data.resolved_selection.Region).toEqual(["1441"]);

    const bad = await call(client, "scb_test_selection", {
      tableId: "TAB637",
      selection: { Foo: ["1"] },
    });
    expect(bad.data.valid).toBe(false);
    expect(bad.data.errors).toEqual([
      'Variable "Foo" does not exist in this table',
    ]);

    const codelist = await call(client, "scb_test_selection", {
      tableId: "TAB637",
      codelists: { Region: "vs_RegionLän99EjAggr" },
    });
    expect(codelist.data).toMatchObject({ valid: true, data_cells: 2 });

    const values = await call(client, "scb_get_codelist", {
      codelistId: "vs_RegionLän99EjAggr",
    });
    expect(values.data.values).toHaveLength(2);
  });

  it("returns an error result for unknown tables", async () => {
    const { client } = await connect();
    for (const tool of [
      "scb_get_table_info",
      "scb_get_table_variables",
      "scb_get_table_data",
      "scb_preview_data",
    ]) {
      const { data, isError } = await call(client, tool, { tableId: "NOPE" });
      expect(isError, tool).toBe(true);
      expect(data.error, tool).toMatchObject({
        type: "not_found",
        message: 'Table "NOPE" does not exist',
      });
    }
  });

  it("reports API status and usage", async () => {
    const { client } = await connect();
    const { data } = await call(client, "scb_get_api_status");
    expect(data.server.version).toBe("3.0.0");
    expect(data.api).toMatchObject({
      max_data_cells: 150000,
      rate_limit: { max_calls: 30, window_seconds: 10 },
    });
    expect(data.api.citation.sv).toBe("Källa: SCB");
    expect(data.usage.requests_in_current_window).toBe(1);
  });

  it("serves prompts and resources", async () => {
    const { client } = await connect();
    const prompt = await client.getPrompt({
      name: "find_statistics",
      arguments: { topic: "arbetslöshet", region: "Lerum" },
    });
    expect((prompt.messages[0].content as { text: string }).text).toContain(
      "scb_find_region_code",
    );
    const resource = await client.readResource({ uri: "scb://regions" });
    expect(
      JSON.parse((resource.contents[0] as { text: string }).text),
    ).toHaveLength(312);
  });
});

describe("HTTP transport", () => {
  const app = createHttpApp({ ...config, authToken: "secret" });
  let base: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((resolve) => app.close(resolve)));

  it("serves health and info without authentication", async () => {
    expect(await (await fetch(`${base}/health`)).json()).toMatchObject({
      status: "ok",
      version: "3.0.0",
    });
    expect(await (await fetch(base)).json()).toMatchObject({
      mcp_endpoint: "/mcp",
      authentication: "bearer",
    });
    expect((await fetch(`${base}/nope`)).status).toBe(404);
  });

  it("rejects requests without the bearer token", async () => {
    const response = await fetch(`${base}/mcp`, { method: "POST", body: "{}" });
    expect(response.status).toBe(401);
  });

  it("rejects invalid JSON and unsupported methods", async () => {
    const headers = { Authorization: "Bearer secret" };
    expect(
      (
        await fetch(`${base}/mcp`, {
          method: "POST",
          headers,
          body: "not json",
        })
      ).status,
    ).toBe(400);
    expect((await fetch(`${base}/mcp`, { headers })).status).toBe(405);
    expect((await fetch(`${base}/mcp`, { method: "OPTIONS" })).status).toBe(
      204,
    );
  });

  it("speaks MCP over Streamable HTTP", async () => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { Authorization: "Bearer secret" } },
      }),
    );
    expect((await client.listTools()).tools).toHaveLength(9);
    const result = await client.callTool({
      name: "scb_find_region_code",
      arguments: { query: "Lerum" },
    });
    expect((result.content as Array<{ text: string }>)[0].text).toContain(
      '"1441"',
    );
    await client.close();
  });
});
