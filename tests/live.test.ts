/**
 * Smoke tests against the real SCB API. Skipped by default so that the normal
 * test run is fast and works offline. Run with: npm run test:live
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ text: string }>)[0].text;
  return { isError: result.isError === true, data: JSON.parse(text) };
}

describe.skipIf(!process.env.SCB_LIVE)(
  "live SCB API",
  { timeout: 60_000 },
  () => {
    async function connect() {
      const [serverTransport, clientTransport] =
        InMemoryTransport.createLinkedPair();
      await createServer().connect(serverTransport);
      const client = new Client({ name: "live-test", version: "1.0.0" });
      await client.connect(clientTransport);
      return client;
    }

    it("reports API status", async () => {
      const { data, isError } = await call(
        await connect(),
        "scb_get_api_status",
      );
      expect(isError).toBe(false);
      expect(data.api.max_data_cells).toBeGreaterThan(0);
    });

    it("searches in Swedish and English", async () => {
      const client = await connect();
      const sv = await call(client, "scb_search_tables", {
        query: "medelålder",
      });
      expect(sv.data.total_results).toBeGreaterThan(0);
      const en = await call(client, "scb_search_tables", {
        query: "population",
        language: "en",
      });
      expect(en.data.total_results).toBeGreaterThan(0);
      expect(en.data.tables[0].title).toMatch(/[Pp]opulation/);
    });

    it("describes a table and fetches data with a partial selection", async () => {
      const client = await connect();
      const search = await call(client, "scb_search_tables", {
        query: "medelålder region",
      });
      const tableId = search.data.tables[0].id;

      const info = await call(client, "scb_get_table_info", { tableId });
      expect(info.isError).toBe(false);
      expect(
        info.data.variables.some((v: { code: string }) => v.code === "Region"),
      ).toBe(true);

      const data = await call(client, "scb_get_table_data", {
        tableId,
        selection: { Region: ["0180", "1441"], Tid: ["TOP(2)"] },
      });
      expect(data.isError).toBe(false);
      expect(data.data.row_count).toBe(4);
      const stockholm = data.data.records.filter(
        (r: { Region: string }) => r.Region === "0180",
      );
      expect(stockholm).toHaveLength(2);
      expect(stockholm[0].Region_label).toBe("Stockholm");
      expect(stockholm[0].value).toBeGreaterThan(30);

      const preview = await call(client, "scb_preview_data", { tableId });
      expect(preview.isError).toBe(false);
      expect(preview.data.row_count).toBeGreaterThan(0);
    });

    it("returns a clear error for unknown tables", async () => {
      const { data, isError } = await call(
        await connect(),
        "scb_get_table_info",
        { tableId: "TAB0000000" },
      );
      expect(isError).toBe(true);
      expect(data.error.type).toBe("not_found");
    });
  },
);
