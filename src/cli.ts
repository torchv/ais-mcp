#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { startStreamableHttpServer } from "./http.js";
import { createKbServer } from "./server.js";

function printHelp(): void {
  const help = [
    "ais-mcp",
    "",
    "MCP server for TorchV AIS Knowledge Base (STDIO primary).",
    "",
    "用法:",
    "  ais-mcp [--transport stdio|streamable-http] [--host 127.0.0.1] [--port 3000] [--path /mcp]",
    "",
    "必需环境变量:",
    "  KB_EXECUTE_URL        AIS 站点地址或执行接口地址（如 https://bot.torchv.com）",
    "  KB_TOKEN              AIS 访问令牌（推荐在开放密钥中创建 tk-...）",
    "",
    "可选环境变量:",
    "  KB_MODE=readonly|write|admin          权限模式，默认 readonly",
    "  KB_TIMEOUT_SECONDS=30                 请求超时时间（秒）",
    "  KB_DEFAULT_REPO_CODE=TEAM_DOCS        默认检索仓库 code",
    "  KB_ATOMIX_SCOPE_ID=<scope-id>         自动注入 X-Atomix-Scope-Id 请求头",
    "  KB_APP_ID / KB_THREAD_ID / KB_TASK_ID 应用上下文请求头（appId/threadId/taskId）",
    "  KB_EXTRA_HEADERS_JSON={\"x-foo\":\"bar\"} 额外自定义请求头 JSON",
    "",
    "传输参数:",
    "  --transport stdio|streamable-http     默认: stdio",
    "  --host 127.0.0.1                      仅 HTTP 模式",
    "  --port 3000                           仅 HTTP 模式",
    "  --path /mcp                           仅 HTTP 模式",
  ].join("\n");
  console.error(help);
}

interface CliOptions {
  transport: "stdio" | "streamable-http";
  host: string;
  port: number;
  path: string;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    transport: "stdio",
    host: "127.0.0.1",
    port: 3000,
    path: "/mcp",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }

    const next = argv[index + 1];
    if (arg === "--transport") {
      if (next !== "stdio" && next !== "streamable-http") {
        throw new Error("Invalid --transport value. Expected stdio or streamable-http.");
      }
      options.transport = next;
      index += 1;
      continue;
    }
    if (arg === "--host") {
      if (!next) {
        throw new Error("Missing value for --host.");
      }
      options.host = next;
      index += 1;
      continue;
    }
    if (arg === "--port") {
      const port = Number(next);
      if (!next || !Number.isInteger(port) || port <= 0) {
        throw new Error("Invalid --port value. Expected a positive integer.");
      }
      options.port = port;
      index += 1;
      continue;
    }
    if (arg === "--path") {
      if (!next) {
        throw new Error("Missing value for --path.");
      }
      options.path = next;
      index += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

async function main(): Promise<void> {
  const cliOptions = parseArgs(process.argv.slice(2));
  const config = loadConfig(process.env, cliOptions.transport);
  if (cliOptions.transport === "streamable-http") {
    await startStreamableHttpServer(config, {
      host: cliOptions.host,
      port: cliOptions.port,
      path: cliOptions.path,
    });
    return;
  }

  const server = createKbServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
