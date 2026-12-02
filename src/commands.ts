import type { KbMode } from "./config.js";

export interface ListReposInput {
  pageNo?: number;
  pageSize?: number;
  long?: boolean;
}

export interface ListPathInput {
  path?: string;
  repoCode?: string;
  pageNo?: number;
  pageSize?: number;
  long?: boolean;
}

export interface TreeInput {
  path: string;
  depth?: number;
  limit?: number;
}

export interface SearchInput {
  query: string;
  repoCode?: string;
  repo?: string;
  path?: string;
  file?: string;
  docCode?: string;
  codes?: string[];
  mode?: "lex" | "sem" | "hybrid";
  topk?: number;
}

export interface SearchOntologyInput {
  query: string;
  topk?: number;
  mode?: "lex" | "sem" | "hybrid";
}

export interface ReadDocumentInput {
  code?: string;
  name?: string;
  range?: string;
  head?: number;
  tail?: number;
  lineNumbers?: boolean;
  forEdit?: boolean;
}

export interface DownloadLinkInput {
  code: string;
  extractIs?: boolean;
}

export interface WriteDocumentInput {
  name?: string;
  repoCode?: string;
  path?: string;
  html: string;
}

export interface EditDocumentInput {
  code?: string;
  name?: string;
  oldString: string;
  newString: string;
  replaceAll?: boolean;
}

export interface CreateDirectoryInput {
  name?: string;
  repoCode?: string;
  path?: string;
  parents?: boolean;
  existOk?: boolean;
}

export interface PublishInput {
  code?: string;
  name?: string;
}

export interface MoveInput {
  from?: string;
  docCode?: string;
  to: string;
}

export interface CopyInput {
  from?: string;
  docCode?: string;
  to: string;
  recursive?: boolean;
}

export interface DeleteInput {
  path?: string;
  docCode?: string;
}

const READONLY_SUBCOMMANDS = new Set([
  "ls",
  "tree",
  "search",
  "cat",
  "download_link",
  "help",
  "--help",
  "-h",
]);

const WRITE_SUBCOMMANDS = new Set([
  ...READONLY_SUBCOMMANDS,
  "write",
  "edit",
  "mkdir",
  "cp",
  "publish",
]);

const ADMIN_SUBCOMMANDS = new Set([
  ...WRITE_SUBCOMMANDS,
  "mv",
  "rm",
]);

const MODE_ALLOWED_SUBCOMMANDS: Record<KbMode, Set<string>> = {
  readonly: READONLY_SUBCOMMANDS,
  write: WRITE_SUBCOMMANDS,
  admin: ADMIN_SUBCOMMANDS,
};

/**
 * Quotes an argument for AIS Atomix CommandLineTokenizer.
 *
 * Atomix CommandLineTokenizer treats backslash (`\`) as an escape character even inside single quotes.
 * Always wrapping non-trivial values in double quotes with `\\` and `\"` escaping preserves backslashes,
 * single quotes, double quotes, newlines, and HTML attributes losslessly.
 */
export function quoteAtomixArg(value: string): string {
  if (/^[A-Za-z0-9_./,:=@-]+$/.test(value)) {
    return value;
  }
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function ensureExclusiveIdentifier(label: string, values: Record<string, string | undefined>): void {
  const provided = Object.entries(values).filter(([, value]) => Boolean(value?.trim()));
  if (provided.length !== 1) {
    const options = Object.keys(values).join(", ");
    throw new Error(`${label} requires exactly one of: ${options}. Provide one and omit the other.`);
  }
}

function pushFlag(parts: string[], flag: string, value: string | number | undefined): void {
  if (value === undefined || value === "") {
    return;
  }
  parts.push(flag, quoteAtomixArg(String(value)));
}

export function buildListReposCommand(input: ListReposInput = {}): string {
  const parts = ["kb", "ls"];
  pushFlag(parts, "--page_no", input.pageNo);
  pushFlag(parts, "--page_size", input.pageSize);
  if (input.long) {
    parts.push("-l");
  }
  return parts.join(" ");
}

export function buildListPathCommand(input: ListPathInput): string {
  ensureExclusiveIdentifier("kb_list_path", { path: input.path, repoCode: input.repoCode });
  const parts = ["kb", "ls"];
  if (input.path) {
    parts.push(quoteAtomixArg(input.path));
  } else {
    pushFlag(parts, "--repo-code", input.repoCode);
  }
  pushFlag(parts, "--page_no", input.pageNo);
  pushFlag(parts, "--page_size", input.pageSize);
  if (input.long) {
    parts.push("-l");
  }
  return parts.join(" ");
}

export function buildTreeCommand(input: TreeInput): string {
  const parts = ["kb", "tree", quoteAtomixArg(input.path)];
  pushFlag(parts, "--depth", input.depth);
  pushFlag(parts, "--limit", input.limit);
  return parts.join(" ");
}

function validateSearchFilePattern(rawFile: string): void {
  const glob = rawFile.trim();
  if (!glob) {
    return;
  }
  if (glob.includes("?")) {
    throw new Error(
      "kb_search: `file` does not support `?` wildcard. Supported forms: `*.ext`, `name.ext`, `prefix*.ext`, `*suffix.ext`, `*part*.ext`, `prefix*`, `*suffix`, `*part*`.",
    );
  }
  const collapsed = glob.replace(/\*+/g, "*");
  if (collapsed === "*" || collapsed === "*.*") {
    return;
  }
  const lastDot = collapsed.lastIndexOf(".");
  const hasDot = lastDot >= 0 && lastDot < collapsed.length - 1;
  const suffixPart = hasDot ? collapsed.slice(lastDot + 1) : "";
  if (hasDot && suffixPart.includes("*")) {
    throw new Error(
      "kb_search: `file` does not support wildcards in the file extension (e.g. `report.*`). Supported forms: `*.ext`, `name.ext`, `prefix*.ext`, `*suffix.ext`, `*part*.ext`, `prefix*`, `*suffix`, `*part*`.",
    );
  }
  const targetPart = hasDot ? collapsed.slice(0, lastDot) : collapsed;
  const core = targetPart.replace(/^\*+|\*+$/g, "");
  if (core.includes("*")) {
    throw new Error(
      "kb_search: `file` does not support multi-star patterns (e.g. `a*b*c.pdf`). Supported forms: `*.ext`, `name.ext`, `prefix*.ext`, `*suffix.ext`, `*part*.ext`, `prefix*`, `*suffix`, `*part*`.",
    );
  }
}

export function buildSearchCommand(input: SearchInput, defaultRepoCode?: string): string {
  if (input.repoCode && input.repo) {
    throw new Error("kb_search: `repoCode` and `repo` are mutually exclusive. Provide at most one.");
  }
  if (input.docCode && input.codes?.length) {
    throw new Error("kb_search: `docCode` and `codes` are mutually exclusive. Provide at most one.");
  }
  if (input.topk !== undefined && input.topk > 50) {
    throw new Error("kb_search: `topk` cannot exceed 50 (Atomix server maximum).");
  }
  if (input.path !== undefined && input.path.trim().length > 256) {
    throw new Error("kb_search: `path` cannot exceed 256 characters.");
  }
  if (input.file !== undefined) {
    if (input.file.trim().length > 256) {
      throw new Error("kb_search: `file` cannot exceed 256 characters.");
    }
    validateSearchFilePattern(input.file);
  }

  const parts = ["kb", "search", "--query", quoteAtomixArg(input.query)];
  if (input.repo) {
    pushFlag(parts, "--repo", input.repo);
  } else {
    pushFlag(parts, "--repo-code", input.repoCode ?? defaultRepoCode);
  }
  pushFlag(parts, "--path", input.path);
  pushFlag(parts, "--file", input.file);
  pushFlag(parts, "--doc-code", input.docCode);
  if (input.codes?.length) {
    pushFlag(parts, "--codes", input.codes.join(","));
  }
  pushFlag(parts, "--mode", input.mode);
  pushFlag(parts, "--topk", input.topk);
  return parts.join(" ");
}

export function buildSearchOntologyCommand(input: SearchOntologyInput): string {
  if (input.topk !== undefined && input.topk > 50) {
    throw new Error("kb_search_ontology: `topk` cannot exceed 50 (Atomix server maximum).");
  }
  const parts = ["kb", "search", "--ontology", quoteAtomixArg(input.query)];
  pushFlag(parts, "--mode", input.mode);
  pushFlag(parts, "--topk", input.topk);
  return parts.join(" ");
}

export function buildReadDocumentCommand(input: ReadDocumentInput): string {
  ensureExclusiveIdentifier("kb_read_document", { code: input.code, name: input.name });
  const sliceCount = [input.range !== undefined && input.range !== "", input.head !== undefined, input.tail !== undefined].filter(
    Boolean,
  ).length;
  if (sliceCount > 1) {
    throw new Error("kb_read_document: `range`, `head`, and `tail` are mutually exclusive. Provide at most one.");
  }
  const parts = ["kb", "cat"];
  pushFlag(parts, "--code", input.code);
  pushFlag(parts, "--name", input.name);
  pushFlag(parts, "--range", input.range);
  pushFlag(parts, "--head", input.head);
  pushFlag(parts, "--tail", input.tail);
  if (input.lineNumbers) {
    parts.push("-n");
  }
  if (input.forEdit) {
    parts.push("--for-edit");
  }
  return parts.join(" ");
}

export function buildDownloadLinkCommand(input: DownloadLinkInput): string {
  const parts = ["kb", "download_link", "--code", quoteAtomixArg(input.code)];
  if (input.extractIs !== undefined) {
    parts.push("--extract-is", input.extractIs ? "true" : "false");
  }
  return parts.join(" ");
}

export function buildHelpCommand(): string {
  return "kb help";
}

export function buildWriteDocumentCommand(input: WriteDocumentInput): string {
  const hasName = Boolean(input.name?.trim());
  const hasRepoPath = Boolean(input.repoCode?.trim() && input.path?.trim());
  const hasPartialRepoPath = Boolean(input.repoCode?.trim()) !== Boolean(input.path?.trim());
  if (hasPartialRepoPath) {
    throw new Error("kb_write_document: `repoCode` and `path` must be provided together.");
  }
  if (hasName === hasRepoPath) {
    throw new Error("kb_write_document requires either `name` (e.g. 'repo/dir/doc.md') OR both `repoCode` + `path`.");
  }

  const parts = ["kb", "write"];
  pushFlag(parts, "--name", input.name);
  pushFlag(parts, "--repo-code", input.repoCode);
  pushFlag(parts, "--path", input.path);
  pushFlag(parts, "--content", input.html);
  return parts.join(" ");
}

export function buildEditDocumentCommand(input: EditDocumentInput): string {
  ensureExclusiveIdentifier("kb_edit_document", { code: input.code, name: input.name });
  if (!input.oldString) {
    throw new Error("kb_edit_document: `oldString` must be non-empty.");
  }
  if (input.oldString === input.newString) {
    throw new Error("kb_edit_document: `oldString` and `newString` are identical; no change to apply.");
  }

  const parts = ["kb", "edit"];
  pushFlag(parts, "--code", input.code);
  pushFlag(parts, "--name", input.name);
  parts.push("--old-string", quoteAtomixArg(input.oldString));
  parts.push("--new-string", quoteAtomixArg(input.newString));
  if (input.replaceAll !== undefined) {
    parts.push("--replace-all", input.replaceAll ? "true" : "false");
  }
  return parts.join(" ");
}

export function buildCreateDirectoryCommand(input: CreateDirectoryInput): string {
  const hasName = Boolean(input.name?.trim());
  const hasRepoPath = Boolean(input.repoCode?.trim() && input.path?.trim());
  const hasPartialRepoPath = Boolean(input.repoCode?.trim()) !== Boolean(input.path?.trim());
  if (hasPartialRepoPath) {
    throw new Error("kb_create_directory: `repoCode` and `path` must be provided together.");
  }
  if (hasName === hasRepoPath) {
    throw new Error("kb_create_directory requires either `name` (e.g. 'repo/dir/') OR both `repoCode` + `path`.");
  }

  const parts = ["kb", "mkdir"];
  if (input.name) {
    parts.push(quoteAtomixArg(input.name));
  } else {
    pushFlag(parts, "--repo-code", input.repoCode);
    pushFlag(parts, "--path", input.path);
  }

  if (input.parents) {
    parts.push("--parents");
  }
  if (input.existOk !== undefined) {
    parts.push("--exist-ok", input.existOk ? "true" : "false");
  }
  return parts.join(" ");
}

export function buildPublishCommand(input: PublishInput): string {
  ensureExclusiveIdentifier("kb_publish_document", { code: input.code, name: input.name });
  const parts = ["kb", "publish"];
  pushFlag(parts, "--doc-code", input.code);
  pushFlag(parts, "--name", input.name);
  return parts.join(" ");
}

export function buildMoveCommand(input: MoveInput): string {
  ensureExclusiveIdentifier("kb_move_document", { from: input.from, docCode: input.docCode });
  const parts = ["kb", "mv"];
  pushFlag(parts, "--from", input.from);
  pushFlag(parts, "--doc-code", input.docCode);
  pushFlag(parts, "--to", input.to);
  return parts.join(" ");
}

export function buildCopyCommand(input: CopyInput): string {
  ensureExclusiveIdentifier("kb_copy_document", { from: input.from, docCode: input.docCode });
  const parts = ["kb", "cp"];
  pushFlag(parts, "--from", input.from);
  pushFlag(parts, "--doc-code", input.docCode);
  pushFlag(parts, "--to", input.to);
  if (input.recursive !== undefined) {
    parts.push("--recursive", input.recursive ? "true" : "false");
  }
  return parts.join(" ");
}

export function buildDeleteCommand(input: DeleteInput): string {
  ensureExclusiveIdentifier("kb_delete_document", { path: input.path, docCode: input.docCode });
  const parts = ["kb", "rm"];
  if (input.path) {
    parts.push(quoteAtomixArg(input.path));
  } else {
    pushFlag(parts, "--doc-code", input.docCode);
  }
  return parts.join(" ");
}

export function validateRawCommandForMode(rawCommand: string, mode: KbMode): string {
  const normalized = rawCommand.trim();
  if (!normalized) {
    throw new Error("kb_execute_command requires a non-empty `kb ...` command string.");
  }

  const tokens = normalized.split(/\s+/);
  const prefix = tokens[0]?.toLowerCase();
  const subcommand = tokens[1]?.toLowerCase();

  if (prefix !== "kb" || !subcommand) {
    throw new Error(
      'kb_execute_command only accepts commands starting with "kb <subcommand> ...". Example: "kb ls" or "kb help".',
    );
  }

  const allowed = MODE_ALLOWED_SUBCOMMANDS[mode];
  if (!allowed.has(subcommand)) {
    const allowedList = Array.from(allowed).join(", ");
    throw new Error(
      `Command "kb ${subcommand}" is not permitted in KB_MODE="${mode}". Allowed subcommands in this mode: ${allowedList}.`,
    );
  }

  return normalized;
}
