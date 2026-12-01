import { registerApiStatus } from "./api-status.js";
import {
  registerGetTableData,
  registerPreviewData,
  registerTestSelection,
} from "./data.js";
import type { RegisterTool } from "./helpers.js";
import { registerFindRegionCode, registerGetCodelist } from "./regions.js";
import { registerSearchTables } from "./search-tables.js";
import { registerTableInfo, registerTableVariables } from "./table-info.js";

/**
 * All tools the server exposes, in the order clients list them.
 *
 * To add your own tool: create a file in this folder that exports a
 * `RegisterTool` function and add it to this list. To remove a tool, delete
 * its line. See docs/BYGG-EGEN-SERVER.md.
 */
export const TOOLS: RegisterTool[] = [
  registerSearchTables,
  registerTableInfo,
  registerTableVariables,
  registerFindRegionCode,
  registerGetCodelist,
  registerTestSelection,
  registerPreviewData,
  registerGetTableData,
  registerApiStatus,
];
