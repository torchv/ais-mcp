import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { KbConfig } from "./config.js";
import { buildServerInstructions } from "./instructions.js";
import { KbClient } from "./kb-client.js";
import { registerAdminTools } from "./tools/admin.js";
import { registerFileTools } from "./tools/file.js";
import { registerRawCommandTool } from "./tools/raw.js";
import { registerReadTools } from "./tools/read.js";
import { registerWriteTools } from "./tools/write.js";

function readPackageVersion(): string {
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {}
  return "0.2.0";
}

export const SERVER_VERSION = readPackageVersion();

export function createKbServer(config: KbConfig, client: KbClient = new KbClient(config)): McpServer {
  const server = new McpServer(
    {
      name: "ais-mcp",
      version: SERVER_VERSION,
    },
    {
      instructions: buildServerInstructions(config.mode),
    },
  );

  const ctx = { server, client, config };
  registerReadTools(ctx);
  if (config.enableLocalFileTools !== false) {
    registerFileTools(ctx);
  }

  if (config.mode === "write" || config.mode === "admin") {
    registerWriteTools(ctx);
  }

  if (config.mode === "admin") {
    registerAdminTools(ctx);
  }

  registerRawCommandTool(ctx);

  return server;
}
