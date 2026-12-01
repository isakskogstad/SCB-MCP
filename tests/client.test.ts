import { describe, expect, it } from "vitest";
import { ScbApiError, ScbClient } from "../src/scb/client.js";
import { configFixture, mockFetch } from "./fixtures.js";

const BASE = "https://example.test/api/v2";

describe("ScbClient", () => {
  it("passes the language and query to the search endpoint", async () => {
    const { fetch, requests } = mockFetch();
    const client = new ScbClient({ baseUrl: BASE, fetch });
    await client.searchTables({
      query: " population ",
      lang: "en",
      pageSize: 5,
    });
    const url = new URL(requests[0].url);
    expect(url.searchParams.get("lang")).toBe("en");
    expect(url.searchParams.get("query")).toBe("population");
    expect(url.searchParams.get("pageSize")).toBe("5");
  });

  it("caches metadata", async () => {
    const { fetch, requests } = mockFetch();
    const client = new ScbClient({ baseUrl: BASE, fetch });
    await client.getMetadata("TAB637", "sv");
    await client.getMetadata("TAB637", "sv");
    await client.getMetadata("TAB637", "en");
    expect(requests).toHaveLength(2);
  });

  it("turns API problem responses into ScbApiError", async () => {
    const { fetch } = mockFetch();
    const client = new ScbClient({ baseUrl: BASE, fetch });
    const error = await client.getMetadata("NOPE", "sv").catch((e) => e);
    expect(error).toBeInstanceOf(ScbApiError);
    expect(error.status).toBe(404);
    expect(error.message).toBe("Non-existent table (HTTP 404)");
  });

  it("reports network failures as status 0", async () => {
    const client = new ScbClient({
      baseUrl: BASE,
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    });
    const error = await client.getConfig().catch((e) => e);
    expect(error).toBeInstanceOf(ScbApiError);
    expect(error.status).toBe(0);
  });

  it("waits instead of failing when the rate limit window is full", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const { fetch } = mockFetch();
    const client = new ScbClient({
      baseUrl: BASE,
      fetch,
      cacheTtlMs: 0,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });

    for (let i = 0; i < 30; i++) {
      await client.getConfig();
      now += 100;
    }
    expect(sleeps).toEqual([]);
    expect(client.getUsage().requestsInWindow).toBe(30);

    await client.getConfig(); // 31st request within 10 s
    expect(sleeps).toEqual([7000]); // the first request was at t=0, the window is 10 s, now is t=3000
    expect(client.getUsage().totalRequests).toBe(31);
  });

  it("retries once after a 429", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const client = new ScbClient({
      baseUrl: BASE,
      sleep: async (ms) => void sleeps.push(ms),
      fetch: (async () => {
        calls++;
        return calls === 1
          ? new Response("Too many requests", { status: 429 })
          : new Response(JSON.stringify(configFixture), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const config = await client.getConfig();
    expect(config.maxDataCells).toBe(150000);
    expect(calls).toBe(2);
    expect(sleeps).toEqual([10000]);
  });
});
