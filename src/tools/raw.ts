import { z } from "zod";
import { validateRawCommandForMode } from "../commands.js";
import {
  DESTRUCTIVE_ANNOTATIONS,
  READONLY_ANNOTATIONS,
  runAtomixCommand,
  WRITE_ANNOTATIONS,
  type ToolContext,
} from "./common.js";

const MODE_SUMMARY = {
  readonly: "Allowed subcommands in current `readonly` mode: ls, tree, search, cat, render, download_link, help.",
  write:
    "Allowed subcommands in current `write` mode: ls, tree, search, cat, render, download_link, help, write, edit, mkdir, cp, publish.",
  admin:
    "Allowed subcommands in current `admin` mode: all Atomix kb commands including mv and rm.",
} as const;

export function registerRawCommandTool({ server, client, config }: ToolContext): void {
  const annotations =
    config.mode === "readonly"
      ? READONLY_ANNOTATIONS
      : config.mode === "write"
        ? WRITE_ANNOTATIONS
        : DESTRUCTIVE_ANNOTATIONS;

  server.registerTool(
    "kb_execute_command",
    {
      title: "Execute Raw Atomix KB Command (Fallback)",
      description: [
        "Fallback tool to execute a raw `kb <subcommand> ...` Atomix command string directly.",
        "Prefer dedicated structured tools (`kb_search`, `kb_read_document`, `kb_edit_document`, etc.) whenever possible; use this tool only for newly introduced Atomix flags or commands not yet exposed as dedicated tools.",
        "Run `kb_help` first if you need to check supported syntax.",
        MODE_SUMMARY[config.mode],
      ].join(" "),
      inputSchema: {
        command: z
          .string()
          .min(1)
          .describe('Full Atomix command string starting with `kb `, e.g. `kb search --ontology "交易限额"` or `kb help`.'),
      },
      annotations,
    },
    async ({ command }) =>
      runAtomixCommand(client, () => validateRawCommandForMode(command, config.mode)),
  );
}
