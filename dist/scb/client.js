import { SERVER_NAME, SERVER_VERSION } from "../config.js";
import { CodelistSchema, ConfigResponseSchema, DatasetSchema, TableSchema, TablesResponseSchema, } from "./types.js";
/** An error response from the statistics API (or a network failure, status 0). */
export class ScbApiError extends Error {
    status;
    detail;
    constructor(message, status, detail) {
        super(message);
        this.status = status;
        this.detail = detail;
        this.name = "ScbApiError";
    }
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
    baseUrl;
    cacheTtlMs;
    requestTimeoutMs;
    fetchImpl;
    sleep;
    now;
    cache = new Map();
    rateLimit = { ...DEFAULT_RATE_LIMIT };
    requestTimes = [];
    totalRequests = 0;
    constructor(options) {
        this.baseUrl = options.baseUrl.replace(/\/+$/, "");
        this.cacheTtlMs = options.cacheTtlMs ?? 3_600_000;
        this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
        this.fetchImpl = options.fetch ?? fetch;
        this.sleep =
            options.sleep ??
                ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this.now = options.now ?? Date.now;
    }
    get endpoint() {
        return this.baseUrl;
    }
    async getConfig() {
        const config = await this.cached("config", () => this.request("/config", ConfigResponseSchema));
        this.rateLimit = {
            maxCalls: Math.max(1, config.maxCallsPerTimeWindow),
            windowMs: Math.max(1, config.timeWindow) * 1000,
        };
        return config;
    }
    async searchTables(params) {
        const search = new URLSearchParams({ lang: params.lang });
        if (params.query?.trim())
            search.set("query", params.query.trim());
        if (params.pastDays)
            search.set("pastDays", String(params.pastDays));
        if (params.includeDiscontinued)
            search.set("includeDiscontinued", "true");
        if (params.pageNumber)
            search.set("pageNumber", String(params.pageNumber));
        if (params.pageSize)
            search.set("pageSize", String(params.pageSize));
        return this.request(`/tables?${search}`, TablesResponseSchema);
    }
    /** Catalogue entry for a table (title, period, subject path). */
    async getTable(tableId, lang) {
        const id = encodeURIComponent(tableId);
        return this.cached(`table:${lang}:${tableId}`, () => this.request(`/tables/${id}?lang=${lang}`, TableSchema));
    }
    /** Variables and values of a table, as a JSON-stat 2.0 dataset without data. */
    async getMetadata(tableId, lang) {
        const id = encodeURIComponent(tableId);
        return this.cached(`meta:${lang}:${tableId}`, () => this.request(`/tables/${id}/metadata?lang=${lang}`, DatasetSchema));
    }
    async getCodelist(codelistId, lang) {
        const id = encodeURIComponent(codelistId);
        return this.cached(`codelist:${lang}:${codelistId}`, () => this.request(`/codelists/${id}?lang=${lang}`, CodelistSchema));
    }
    async getData(tableId, selection, lang) {
        const id = encodeURIComponent(tableId);
        return this.request(`/tables/${id}/data?lang=${lang}&outputFormat=json-stat2`, DatasetSchema, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ selection }),
        });
    }
    getUsage() {
        this.pruneRequestTimes();
        return {
            requestsInWindow: this.requestTimes.length,
            maxCalls: this.rateLimit.maxCalls,
            windowSeconds: this.rateLimit.windowMs / 1000,
            totalRequests: this.totalRequests,
        };
    }
    // --------------------------------------------------------------------------
    async cached(key, load) {
        const hit = this.cache.get(key);
        if (hit && hit.expires > this.now())
            return hit.value;
        const value = await load();
        if (this.cacheTtlMs > 0) {
            if (this.cache.size >= MAX_CACHE_ENTRIES) {
                const oldest = this.cache.keys().next().value;
                if (oldest !== undefined)
                    this.cache.delete(oldest);
            }
            this.cache.delete(key);
            this.cache.set(key, { expires: this.now() + this.cacheTtlMs, value });
        }
        return value;
    }
    pruneRequestTimes() {
        const cutoff = this.now() - this.rateLimit.windowMs;
        while (this.requestTimes.length > 0 && this.requestTimes[0] <= cutoff)
            this.requestTimes.shift();
    }
    /** Wait until a request slot is free in the sliding rate-limit window. */
    async acquireSlot() {
        for (;;) {
            this.pruneRequestTimes();
            if (this.requestTimes.length < this.rateLimit.maxCalls)
                break;
            const waitMs = this.requestTimes[0] + this.rateLimit.windowMs - this.now();
            await this.sleep(Math.max(waitMs, 1));
        }
        this.requestTimes.push(this.now());
        this.totalRequests++;
    }
    async request(path, schema, init = {}) {
        const url = `${this.baseUrl}${path}`;
        for (let attempt = 0;; attempt++) {
            await this.acquireSlot();
            let response;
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
            }
            catch (error) {
                const timedOut = error instanceof Error && error.name === "TimeoutError";
                throw new ScbApiError(timedOut
                    ? `The statistics API did not respond within ${this.requestTimeoutMs / 1000} seconds`
                    : `Could not reach the statistics API: ${error instanceof Error ? error.message : String(error)}`, 0);
            }
            if (response.status === 429 && attempt === 0) {
                // Someone else sharing our IP used up the window; wait it out once.
                await this.sleep(this.rateLimit.windowMs);
                continue;
            }
            if (!response.ok)
                throw await toApiError(response);
            let body;
            try {
                body = await response.json();
            }
            catch {
                throw new ScbApiError("The statistics API returned a response that is not valid JSON", response.status);
            }
            const parsed = schema.safeParse(body);
            if (!parsed.success) {
                const issue = parsed.error.issues[0];
                throw new ScbApiError(`Unexpected response format from the statistics API (${issue?.path.join(".") || "root"}: ${issue?.message})`, response.status);
            }
            return parsed.data;
        }
    }
}
async function toApiError(response) {
    let title = response.statusText || "Request failed";
    let detail;
    try {
        const text = await response.text();
        if (text.trim().startsWith("{")) {
            const problem = JSON.parse(text);
            if (problem.title)
                title = problem.title;
            if (problem.detail && problem.detail !== problem.title)
                detail = problem.detail;
        }
    }
    catch {
        // Keep the status text.
    }
    if (response.status === 429)
        title = "Rate limit exceeded - wait a few seconds and try again";
    return new ScbApiError(`${title} (HTTP ${response.status})`, response.status, detail);
}
