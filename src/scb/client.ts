import { z } from "zod";
import type { Language } from "../config.js";
import { SERVER_NAME, SERVER_VERSION } from "../config.js";
import {
  Codelist,
  CodelistSchema,
  ConfigResponse,
  ConfigResponseSchema,
  Dataset,
  DatasetSchema,
  SelectionItem,
  Table,
  TableSchema,
  TablesResponse,
  TablesResponseSchema,
} from "./types.js";

/** An error response from the statistics API (or a network failure, status 0). */
export class ScbApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly detail?: string,
  ) {
    super(message);
    this.name = "ScbApiError";
  }
}

export interface ScbClientOptions {
  baseUrl: string;
  cacheTtlMs?: number;
  requestTimeoutMs?: number;
  /** Injectable for tests. */
  fetch?: typeof fetch;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface CacheEntry {
  expires: number;
  value: unknown;
}

const MAX_CACHE_ENTRIES = 200;
const DEFAULT_RATE_LIMIT = { maxCalls: 30, windowMs: 10_000 };

/**
 * Thin client for PxWebApi v2.
 *
 * - Throttles itself to the API's published rate limit by waiting, so callers
 *   never have to handle "try again later" for ordinary bursts.
 * - Caches metadata, code lists and the API configuration in memory.
 */
export class ScbClient {
  private readonly baseUrl: string;
  private readonly cacheTtlMs: number;
  private readonly requestTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  private readonly cache = new Map<string, CacheEntry>();
  private rateLimit = { ...DEFAULT_RATE_LIMIT };
  private requestTimes: number[] = [];
  private totalRequests = 0;

  constructor(options: ScbClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.cacheTtlMs = options.cacheTtlMs ?? 3_600_000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep =
      options.sleep ??
      ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? Date.now;
  }

  get endpoint(): string {
    return this.baseUrl;
  }

  async getConfig(): Promise<ConfigResponse> {
    const config = await this.cached("config", () =>
      this.request("/config", ConfigResponseSchema),
    );
    this.rateLimit = {
      maxCalls: Math.max(1, config.maxCallsPerTimeWindow),
      windowMs: Math.max(1, config.timeWindow) * 1000,
    };
    return config;
  }

  async searchTables(params: {
    query?: string;
    pastDays?: number;
    includeDiscontinued?: boolean;
    pageNumber?: number;
    pageSize?: number;
    lang: Language;
  }): Promise<TablesResponse> {
    const search = new URLSearchParams({ lang: params.lang });
    if (params.query?.trim()) search.set("query", params.query.trim());
    if (params.pastDays) search.set("pastDays", String(params.pastDays));
    if (params.includeDiscontinued) search.set("includeDiscontinued", "true");
    if (params.pageNumber) search.set("pageNumber", String(params.pageNumber));
    if (params.pageSize) search.set("pageSize", String(params.pageSize));
    return this.request(`/tables?${search}`, TablesResponseSchema);
  }

  /** Catalogue entry for a table (title, period, subject path). */
  async getTable(tableId: string, lang: Language): Promise<Table> {
    const id = encodeURIComponent(tableId);
    return this.cached(`table:${lang}:${tableId}`, () =>
      this.request(`/tables/${id}?lang=${lang}`, TableSchema),
    );
  }

  /** Variables and values of a table, as a JSON-stat 2.0 dataset without data. */
  async getMetadata(tableId: string, lang: Language): Promise<Dataset> {
    const id = encodeURIComponent(tableId);
    return this.cached(`meta:${lang}:${tableId}`, () =>
      this.request(`/tables/${id}/metadata?lang=${lang}`, DatasetSchema),
    );
  }

  async getCodelist(codelistId: string, lang: Language): Promise<Codelist> {
    const id = encodeURIComponent(codelistId);
    return this.cached(`codelist:${lang}:${codelistId}`, () =>
      this.request(`/codelists/${id}?lang=${lang}`, CodelistSchema),
    );
  }

  async getData(
    tableId: string,
    selection: SelectionItem[],
    lang: Language,
  ): Promise<Dataset> {
    const id = encodeURIComponent(tableId);
    return this.request(
      `/tables/${id}/data?lang=${lang}&outputFormat=json-stat2`,
      DatasetSchema,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selection }),
      },
    );
  }

  getUsage(): {
    requestsInWindow: number;
    maxCalls: number;
    windowSeconds: number;
    totalRequests: number;
  } {
    this.pruneRequestTimes();
    return {
      requestsInWindow: this.requestTimes.length,
      maxCalls: this.rateLimit.maxCalls,
      windowSeconds: this.rateLimit.windowMs / 1000,
      totalRequests: this.totalRequests,
    };
  }

  // --------------------------------------------------------------------------

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.expires > this.now()) return hit.value as T;

    const value = await load();
    if (this.cacheTtlMs > 0) {
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = this.cache.keys().next().value;
        if (oldest !== undefined) this.cache.delete(oldest);
      }
      this.cache.delete(key);
      this.cache.set(key, { expires: this.now() + this.cacheTtlMs, value });
    }
    return value;
  }

  private pruneRequestTimes(): void {
    const cutoff = this.now() - this.rateLimit.windowMs;
    while (this.requestTimes.length > 0 && this.requestTimes[0] <= cutoff)
      this.requestTimes.shift();
  }

  /** Wait until a request slot is free in the sliding rate-limit window. */
  private async acquireSlot(): Promise<void> {
    for (;;) {
      this.pruneRequestTimes();
      if (this.requestTimes.length < this.rateLimit.maxCalls) break;
      const waitMs =
        this.requestTimes[0] + this.rateLimit.windowMs - this.now();
      await this.sleep(Math.max(waitMs, 1));
    }
    this.requestTimes.push(this.now());
    this.totalRequests++;
  }

  private async request<S extends z.ZodType>(
    path: string,
    schema: S,
    init: RequestInit = {},
  ): Promise<z.infer<S>> {
    const url = `${this.baseUrl}${path}`;

    for (let attempt = 0; ; attempt++) {
      await this.acquireSlot();

      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          ...init,
          headers: {
            Accept: "application/json",
            "User-Agent": `${SERVER_NAME}/${SERVER_VERSION}`,
            ...init.headers,
          },
          signal: AbortSignal.timeout(this.requestTimeoutMs),
        });
      } catch (error) {
        const timedOut =
          error instanceof Error && error.name === "TimeoutError";
        throw new ScbApiError(
          timedOut
            ? `The statistics API did not respond within ${this.requestTimeoutMs / 1000} seconds`
            : `Could not reach the statistics API: ${error instanceof Error ? error.message : String(error)}`,
          0,
        );
      }

      if (response.status === 429 && attempt === 0) {
        // Someone else sharing our IP used up the window; wait it out once.
        await this.sleep(this.rateLimit.windowMs);
        continue;
      }

      if (!response.ok) throw await toApiError(response);

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new ScbApiError(
          "The statistics API returned a response that is not valid JSON",
          response.status,
        );
      }

      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new ScbApiError(
          `Unexpected response format from the statistics API (${issue?.path.join(".") || "root"}: ${issue?.message})`,
          response.status,
        );
      }
      return parsed.data;
    }
  }
}

async function toApiError(response: Response): Promise<ScbApiError> {
  let title = response.statusText || "Request failed";
  let detail: string | undefined;
  try {
    const text = await response.text();
    if (text.trim().startsWith("{")) {
      const problem = JSON.parse(text) as { title?: string; detail?: string };
      if (problem.title) title = problem.title;
      if (problem.detail && problem.detail !== problem.title)
        detail = problem.detail;
    }
  } catch {
    // Keep the status text.
  }
  if (response.status === 429)
    title = "Rate limit exceeded - wait a few seconds and try again";
  return new ScbApiError(
    `${title} (HTTP ${response.status})`,
    response.status,
    detail,
  );
}
