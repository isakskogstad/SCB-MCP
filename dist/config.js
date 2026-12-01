/**
 * Runtime configuration. Every setting has a sensible default and can be
 * overridden with an environment variable, so a fork can be re-pointed or
 * tuned without touching the code.
 */
export const SERVER_NAME = "scb-mcp";
export const SERVER_VERSION = "3.0.0";
function intFromEnv(value, fallback, min, max) {
    if (value === undefined || value.trim() === "")
        return fallback;
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed))
        return fallback;
    return Math.min(max, Math.max(min, parsed));
}
export function loadConfig(env = process.env) {
    const language = env.SCB_DEFAULT_LANGUAGE?.toLowerCase();
    return {
        apiBaseUrl: (env.SCB_API_BASE_URL || "https://statistikdatabasen.scb.se/api/v2").replace(/\/+$/, ""),
        defaultLanguage: language === "en" ? "en" : "sv",
        maxRows: intFromEnv(env.SCB_MAX_ROWS, 500, 1, 10_000),
        cacheTtlMs: intFromEnv(env.SCB_CACHE_TTL_SECONDS, 3600, 0, 86_400) * 1000,
        requestTimeoutMs: intFromEnv(env.SCB_REQUEST_TIMEOUT_SECONDS, 30, 1, 300) * 1000,
        port: intFromEnv(env.PORT, 3000, 1, 65_535),
        host: env.HOST || "0.0.0.0",
        authToken: env.MCP_AUTH_TOKEN || undefined,
        corsOrigin: env.CORS_ORIGIN || "*",
    };
}
