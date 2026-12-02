export class AtomixCommandError extends Error {
  readonly errorCode?: string;
  readonly reason?: string;
  readonly command?: string;
  readonly hint?: string;
  readonly details?: Record<string, unknown>;
  readonly rawResponse?: unknown;

  constructor(options: {
    message: string;
    errorCode?: string;
    reason?: string;
    command?: string;
    hint?: string;
    details?: Record<string, unknown>;
    rawResponse?: unknown;
  }) {
    const parts = [options.message];
    if (options.details && Object.keys(options.details).length > 0) {
      parts.push(`Details: ${JSON.stringify(options.details)}`);
    }
    if (options.hint) {
      parts.push(`Hint: ${options.hint}`);
    }
    super(parts.join("\n"));
    this.name = "AtomixCommandError";
    this.errorCode = options.errorCode;
    this.reason = options.reason;
    this.command = options.command;
    this.hint = options.hint;
    this.details = options.details;
    this.rawResponse = options.rawResponse;
  }
}

const RECOVERY_HINTS: Record<string, string> = {
  string_not_found:
    "Re-read the document with `kb_read_document(..., forEdit: true)` to get the latest editable raw HTML/source and verify exact tags and whitespace before retrying `kb_edit_document`.",
  string_not_unique:
    "Provide a longer, unique `oldString` with surrounding context, or explicitly set `replaceAll: true` if every occurrence should be replaced.",
  empty_old_string:
    "`oldString` cannot be empty. Read the document first and select a unique non-empty snippet to replace.",
  no_change:
    "`oldString` and `newString` are identical. Provide different replacement text.",
  missing_target:
    "Provide exactly one target identifier (`code` or `name`), not both and not neither.",
  missing_string:
    "Provide both `oldString` (non-empty) and `newString` (may be empty string to delete matched text).",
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
  file_processing:
    "The document is currently being parsed or processed asynchronously. Wait a few seconds and retry `kb_read_document` (do not treat this as a permanent failure).",
  file_not_ready:
    "The document has not finished initializing yet. Wait a few seconds and retry `kb_read_document`.",
  file_process_failed:
    "Document processing failed permanently in AIS. Do not retry `kb_read_document`; inform the user to inspect or re-upload the document.",
  document_not_editable:
    "Attachment or non-page files cannot be edited directly. Read the content with `kb_read_document` (without `forEdit: true`), then create a new document via `kb_write_document`.",
};

export function getRecoveryHint(errorCode?: string, reason?: string): string | undefined {
  for (const key of [reason, errorCode]) {
    if (!key) {
      continue;
    }
    const exact = RECOVERY_HINTS[key];
    if (exact) {
      return exact;
    }
    const lower = RECOVERY_HINTS[key.toLowerCase()];
    if (lower) {
      return lower;
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function extractErrorDetails(source: Record<string, unknown>): Record<string, unknown> | undefined {
  const raw = source.errorDetails ?? source.error_details ?? source.details;
  if (!isRecord(raw) || Object.keys(raw).length === 0) {
    return undefined;
  }
  return raw;
}

/**
 * Unwraps an AIS HTTP `Result<AtomixCommandExecuteResp>` payload.
 *
 * AIS often returns HTTP 200 even when a command fails (`data.success === false` or top-level `success === false`).
 * This function detects those failures, throws `AtomixCommandError` preserving `errorDetails` and actionable hints,
 * and otherwise returns the inner `AtomixCommandExecuteResp` payload.
 */
export function unwrapAtomixExecuteResponse(payload: unknown, command: string): unknown {
  if (!isRecord(payload)) {
    throw new AtomixCommandError({
      message: `KB command failed (${command}): unexpected non-JSON response from execute endpoint.`,
      errorCode: "INVALID_RESPONSE",
      command,
      hint: "Verify `KB_EXECUTE_URL` points to an AIS instance and `KB_TOKEN` is valid (not redirected to a login HTML page).",
      rawResponse: payload,
    });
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
    const errorDetails = extractErrorDetails(inner);
    const reason = errorDetails ? asNonEmptyString(errorDetails.reason) : undefined;
    const errorMessage =
      asNonEmptyString(inner.errorMessage) ??
      asNonEmptyString(inner.error_message) ??
      asNonEmptyString(inner.msg) ??
      topMsg ??
      "Atomix command failed.";
    const commandName = asNonEmptyString(inner.command) ?? command;
    const tag = reason && reason !== errorCode ? `${errorCode ?? "ERROR"}/${reason}` : errorCode;
    const label = tag ? `[${tag}] ${errorMessage}` : errorMessage;
    throw new AtomixCommandError({
      message: `KB command failed (${commandName}): ${label}`,
      errorCode,
      reason,
      command: commandName,
      details: errorDetails,
      hint: getRecoveryHint(errorCode, reason),
      rawResponse: payload,
    });
  }

  if (topSuccess === false) {
    const errorDetails = extractErrorDetails(payload);
    const reason = errorDetails ? asNonEmptyString(errorDetails.reason) : undefined;
    const errorMessage = topMsg ?? "Atomix request failed.";
    const label = topCode ? `[${topCode}] ${errorMessage}` : errorMessage;
    throw new AtomixCommandError({
      message: `KB command failed (${command}): ${label}`,
      errorCode: topCode,
      reason,
      command,
      details: errorDetails,
      hint: getRecoveryHint(topCode, reason),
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
    throw new AtomixCommandError({
      message: `${label} failed: unexpected non-JSON response.`,
      errorCode: "INVALID_RESPONSE",
      hint: "Verify `KB_EXECUTE_URL` and `KB_TOKEN` (the server may have returned an HTML login/error page).",
      rawResponse: payload,
    });
  }
  if (payload.success === false) {
    const code = payload.code !== undefined ? String(payload.code) : undefined;
    const msg = asNonEmptyString(payload.msg) ?? asNonEmptyString(payload.message) ?? `${label} failed.`;
    const details = extractErrorDetails(payload);
    const reason = details ? asNonEmptyString(details.reason) : undefined;
    throw new AtomixCommandError({
      message: code ? `${label} failed [${code}]: ${msg}` : `${label} failed: ${msg}`,
      errorCode: code,
      reason,
      details,
      hint: getRecoveryHint(code, reason),
      rawResponse: payload,
    });
  }
  return payload;
}
