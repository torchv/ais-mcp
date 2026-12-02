/**
 * Server-level instructions returned in the MCP initialize handshake.
 * Kept concise (< 1500 chars) so hosts with strict prompt budgets (e.g. OpenClaw's 2000-char cap)
 * never truncate critical guidance.
 */
export const SERVER_INSTRUCTIONS = [
  "TorchV AIS is a persistent, versioned enterprise knowledge base shared with human users. Operations take real effect.",
  "",
  "Data model:",
  "- Hierarchy: repo (space/workspace) -> folder -> document (page/wiki).",
  "- Names can collide across repos or folders; always prefer stable unique `code` once obtained.",
  "- Binary files (.pdf, .docx, .xlsx) are returned as cleaned text when read.",
  "",
  "Default workflow:",
  "1. For business concepts, entity relationships, metrics, or rules, call `kb_search_ontology` first, then read cited docs with `kb_read_document`.",
  "2. To locate content, start with `kb_list_repos`, `kb_list_path`, `kb_tree`, or `kb_search`.",
  "3. Before ANY edit, read the latest editable source with `kb_read_document(..., forEdit: true)` (prioritizes edit state and raw HTML) and make minimal targeted edits via `kb_edit_document`.",
  "4. Only call `kb_render_link` at the end when the user needs clickable KB links.",
  "",
  "Strict rules:",
  "- `kb_write_document` creates AND immediately publishes a NEW document; its `html` body MUST be valid HTML (not Markdown).",
  "- For non-editable formats (.pdf/.xlsx/.docx), read the content first and create a semantic equivalent `.md` document with HTML body.",
  "- Delete (`kb_delete_document`), move (`kb_move_document`), copy (`kb_copy_document`), and publish (`kb_publish_document`) must ONLY run when explicitly requested by the user.",
  "- Prefer dedicated structured tools over `kb_execute_command`. Use `kb_execute_command` only as a fallback for newly added Atomix flags or commands.",
  "- After a tool error, do not assume state changed; re-read to verify.",
].join("\n");
