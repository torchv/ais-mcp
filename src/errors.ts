export class AtomixCommandError extends Error {
  readonly errorCode?: string;
  readonly command?: string;
  readonly hint?: string;
  readonly rawResponse?: unknown;

  constructor(options: {
    message: string;
    errorCode?: string;
    command?: string;
    hint?: string;
    rawResponse?: unknown;
  }) {
    const parts = [options.message];
    if (options.hint) {
      parts.push(`Hint: ${options.hint}`);
    }
    super(parts.join("\n"));
    this.name = "AtomixCommandError";
    this.errorCode = options.errorCode;
    this.command = options.command;
    this.hint = options.hint;
    this.rawResponse = options.rawResponse;
  }
}

const RECOVERY_HINTS: Record<string, string> = {
  string_not_found:
    "Re-read the document with `kb_read_document` and verify the exact text, HTML tags, and whitespace before retrying `kb_edit_document`.",
  string_not_unique:
    "Provide a longer, unique `oldString` with surrounding context, or explicitly set `replaceAll: true` if every occurrence should be replaced.",
  empty_old_string:
    "`oldString` cannot be empty. Read the document first and select a unique non-empty snippet to replace.",
  no_change:
    "`oldString` and `newString` are identical. Provide different replacement text.",
  missing_target:
    "Provide exactly one target identifier (`code` or `name`), not both and not neither.",
  APP_TOOL_DISABLED:
    "This AIS application policy disables the requested capability. Inform the user of the restriction and do not retry the same command.",
  missing_thread_context:
    "The target AIS policy requires session context headers (`appId`/`threadId`). Check `KB_APP_ID`/`KB_THREAD_ID` or `KB_EXTRA_HEADERS_JSON`.",
  workspace_folder_unresolved:
    "The target session folder could not be resolved. Verify the `threadId` mapping or workspace configuration.",
  not_found:
    "Target not found or inaccessible. Use `kb_list_repos`, `kb_list_path`, or `kb_search` to confirm the exact `code` or path.",
  permission_denied:
    "The current token does not have access to the requested repository or action. Check API Key permissions or `KB_ATOMIX_SCOPE_ID`.",
  forbidden:
    "Operation is forbidden by AIS permissions or document state. Verify access rights before retrying.",
  duplicate:
    "A document or directory with the same name already exists. Use `kb_list_path` to disambiguate or choose a new name.",
  conflict:
    "A concurrent modification or version conflict occurred. Re-read the latest document content with `kb_read_document` before retrying.",
};

export function getRecoveryHint(errorCode?: string): string | undefined {
  if (!errorCode) {
    return undefined;
  }
  const exact = RECOVERY_HINTS[errorCode];
  if (exact) {
    return exact;
  }
  return RECOVERY_HINTS[errorCode.toLowerCase()];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Unwraps an AIS HTTP `Result<AtomixCommandExecuteResp>` payload.
 *
 * AIS often returns HTTP 200 even when a command fails (`data.success === false` or top-level `success === false`).
 * This function detects those failures, throws `AtomixCommandError` with an actionable recovery hint,
 * and otherwise returns the normalized inner payload.
 */
export function unwrapAtomixExecuteResponse(payload: unknown, command: string): unknown {
  if (!isRecord(payload)) {
    return payload;
  }

  const topSuccess = payload.success;
  const topMsg = asNonEmptyString(payload.msg) ?? asNonEmptyString(payload.message);
  const topCode = payload.code !== undefined ? String(payload.code) : undefined;
  const inner = payload.data;

  if (isRecord(inner) && "success" in inner) {
    if (inner.success === true) {
      return inner;
    }
    const errorCode = asNonEmptyString(inner.errorCode) ?? asNonEmptyString(inner.error_code) ?? topCode;
    const errorMessage =
      asNonEmptyString(inner.errorMessage) ??
      asNonEmptyString(inner.error_message) ??
      asNonEmptyString(inner.msg) ??
      topMsg ??
      "Atomix command failed.";
    const commandName = asNonEmptyString(inner.command) ?? command;
    const label = errorCode ? `[${errorCode}] ${errorMessage}` : errorMessage;
    throw new AtomixCommandError({
      message: `KB command failed (${commandName}): ${label}`,
      errorCode,
      command: commandName,
      hint: getRecoveryHint(errorCode),
      rawResponse: payload,
    });
  }

  if (topSuccess === false) {
    const errorMessage = topMsg ?? "Atomix request failed.";
    const label = topCode ? `[${topCode}] ${errorMessage}` : errorMessage;
    throw new AtomixCommandError({
      message: `KB command failed (${command}): ${label}`,
      errorCode: topCode,
      command,
      hint: getRecoveryHint(topCode),
      rawResponse: payload,
    });
  }

  return payload;
}

/**
 * Validates non-Atomix AIS JSON API responses (e.g. file upload).
 */
export function unwrapApiEnvelope(payload: unknown, label: string): unknown {
  if (!isRecord(payload)) {
    return payload;
  }
  if (payload.success === false) {
    const code = payload.code !== undefined ? String(payload.code) : undefined;
    const msg = asNonEmptyString(payload.msg) ?? asNonEmptyString(payload.message) ?? `${label} failed.`;
    throw new AtomixCommandError({
      message: code ? `${label} failed [${code}]: ${msg}` : `${label} failed: ${msg}`,
      errorCode: code,
      hint: getRecoveryHint(code),
      rawResponse: payload,
    });
  }
  return payload;
}
