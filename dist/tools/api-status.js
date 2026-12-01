import { SERVER_NAME, SERVER_VERSION } from "../config.js";
import { failFrom, ok, READ_ONLY_API } from "./helpers.js";
export const registerApiStatus = (server, { client, config }) => {
    server.registerTool("scb_get_api_status", {
        title: "API status",
        description: "Show the statistics API configuration (version, languages, maximum cells per request, rate limit, " +
            "licence and how to cite the source) and how many requests this server has made in the current rate-limit window.",
        inputSchema: {},
        annotations: READ_ONLY_API,
    }, async () => {
        try {
            const api = await client.getConfig();
            const usage = client.getUsage();
            return ok({
                server: {
                    name: SERVER_NAME,
                    version: SERVER_VERSION,
                    default_language: config.defaultLanguage,
                },
                api: {
                    endpoint: client.endpoint,
                    version: api.apiVersion,
                    languages: api.languages.map((language) => language.id),
                    max_data_cells: api.maxDataCells,
                    rate_limit: {
                        max_calls: api.maxCallsPerTimeWindow,
                        window_seconds: api.timeWindow,
                    },
                    license: api.license ?? null,
                    citation: Object.fromEntries((api.sourceReferences ?? []).map((ref) => [
                        ref.language,
                        ref.text,
                    ])),
                },
                usage: {
                    requests_in_current_window: usage.requestsInWindow,
                    remaining_in_window: Math.max(0, usage.maxCalls - usage.requestsInWindow),
                    total_requests_since_start: usage.totalRequests,
                    note: "The server waits automatically when the rate limit is reached.",
                },
            });
        }
        catch (error) {
            return failFrom(error);
        }
    });
};
