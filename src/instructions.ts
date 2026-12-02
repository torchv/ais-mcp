import type { KbMode } from "./config.js";

/**
 * Server-level instructions returned in the MCP initialize handshake.
 * Tailored per KB_MODE and kept concise (< 1500 chars) so hosts with strict prompt budgets
 * (e.g. OpenClaw's 2000-char cap) never truncate critical guidance.
 */
export function buildServerInstructions(mode: KbMode): string {
  const workflow: string[] = [
    "1. For business concepts, entity relationships, metrics, or rules, call `kb_search_ontology` first, then read cited docs with `kb_read_document`.",
    "2. To locate content, start with `kb_list_repos`, `kb_list_path`, `kb_tree`, or `kb_search`.",
  ];
  const rules: string[] = [];

  if (mode === "write" || mode === "admin") {
    workflow.push(
      "3. Before ANY edit, read the latest editable source with `kb_read_document(..., forEdit: true)` (prioritizes edit state and raw HTML) and make minimal targeted edits via `kb_edit_document`.",
    );
    rules.push(
      "- `kb_write_document` creates AND immediately publishes a NEW document; its `html` body MUST be valid HTML (not Markdown).",
      "- For non-editable formats (.pdf/.xlsx/.docx), read the content first and create a semantic equivalent `.md` document with HTML body.",
    );
    if (mode === "admin") {
      rules.push(
        "- Delete (`kb_delete_document`), move (`kb_move_document`), copy (`kb_copy_document`), and publish (`kb_publish_document`) must ONLY run when explicitly requested by the user.",
      );
    } else {
      rules.push(
        "- Copy (`kb_copy_document`) and publish (`kb_publish_document`) must ONLY run when explicitly requested by the user.",
      );
    }
  } else {
    rules.push("- Current mode is `readonly`; only read/search/list operations are permitted.");
  }

  rules.push(
    "- Prefer dedicated structured tools over `kb_execute_command`. Use `kb_execute_command` only to pass newly added flags on subcommands allowed by the current mode.",
    "- After a tool error, do not assume state changed; re-read to verify.",
  );

  return [
    "TorchV AIS is a persistent, versioned enterprise knowledge base shared with human users. Operations take real effect.",
    "",
    "Data model:",
    "- Hierarchy: repo (space/workspace) -> folder -> document (page/wiki).",
    "- Names can collide across repos or folders; always prefer stable unique `code` once obtained.",
    "- Binary files (.pdf, .docx, .xlsx) are returned as cleaned text when read.",
    "",
    "Default workflow:",
    ...workflow,
    "",
    "Strict rules:",
    ...rules,
  ].join("\n");
}

export const SERVER_INSTRUCTIONS = buildServerInstructions("admin");
