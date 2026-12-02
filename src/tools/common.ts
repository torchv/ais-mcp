import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import type { KbConfig } from "../config.js";
import { compactAtomixResult } from "../format.js";
import type { KbClient } from "../kb-client.js";

export interface ToolContext {
  server: McpServer;
  client: KbClient;
  config: KbConfig;
}

export const READONLY_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

export const WRITE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

export const DESTRUCTIVE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};

export function toText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

export async function runAction(action: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await action();
    return {
      content: [{ type: "text", text: toText(result) }],
    };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
    };
  }
}

export async function runAtomixCommand(client: KbClient, buildCommand: () => string): Promise<CallToolResult> {
  return runAction(async () => {
    const command = buildCommand();
    const raw = await client.execute(command);
    return compactAtomixResult(raw);
  });
}
