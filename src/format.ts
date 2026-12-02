function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pruneEmpty(value: unknown): unknown {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }
  if (Array.isArray(value)) {
    const items = value.map(pruneEmpty).filter((item) => item !== undefined);
    return items;
  }
  if (isRecord(value)) {
    const cleaned: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      const pruned = pruneEmpty(entry);
      if (pruned !== undefined) {
        cleaned[key] = pruned;
      }
    }
    return Object.keys(cleaned).length > 0 ? cleaned : undefined;
  }
  return value;
}

function pickDefined(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const pruned = pruneEmpty(source[key]);
    if (pruned !== undefined) {
      out[key] = pruned;
    }
  }
  return out;
}

function tryJsonLikeString(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }
  const trimmed = value.trim();
  return (trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"));
}

/**
 * Compacts a successful `AtomixCommandExecuteResp` into a concise, LLM-friendly payload:
 * - strips null/empty fields and redundant wrapper keys
 * - avoids duplicating structured fields that are also serialized inside `outputContent`
 * - preserves stable `code`, paths, pagination, truncation/continuation hints, `etag`, and `fail_codes`
 */
export function compactAtomixResult(response: unknown): unknown {
  if (!isRecord(response)) {
    return response;
  }

  const command = typeof response.command === "string" ? response.command.toLowerCase() : "";
  const inner = isRecord(response.data) ? response.data : undefined;
  const opSource = typeof response.operation_source === "string" && response.operation_source.trim()
    ? response.operation_source.trim()
    : undefined;
  const opTarget = typeof response.operation_target === "string" && response.operation_target.trim()
    ? response.operation_target.trim()
    : undefined;

  if (command === "cat" && inner) {
    const out: Record<string, unknown> = {
      ...pickDefined(inner, [
        "code",
        "name",
        "path",
        "type",
        "author",
        "modifiedTime",
        "truncated",
        "has_more",
        "total_lines",
        "read_range",
        "next_range",
        "msg",
        "outputContent",
      ]),
    };
    if (!out.path && opSource) {
      out.path = opSource;
    }
    if (out.has_more === undefined && typeof response.has_more === "boolean") {
      out.has_more = response.has_more;
    }
    if (!out.msg && typeof response.msg === "string" && response.msg.trim()) {
      out.msg = response.msg.trim();
    }
    return out;
  }

  if (command === "ls" && inner) {
    const out: Record<string, unknown> = {};
    if (opSource) {
      out.path = opSource;
    }
    if (Array.isArray(inner.entries)) {
      out.entries = pruneEmpty(inner.entries) ?? [];
    } else if (typeof inner.outputContent === "string" && inner.outputContent.trim()) {
      out.outputContent = inner.outputContent;
    }
    const pagination = pickDefined(response, ["total_count", "page_no", "page_size", "total_pages", "has_more"]);
    if (Object.keys(pagination).length > 0) {
      out.pagination = pagination;
    }
    return out;
  }

  if (command === "download_link" && inner) {
    return pickDefined(inner, ["code", "fileName", "downloadUrl", "extractIs", "expireAt", "ttlSeconds"]);
  }

  if (command === "render" && inner) {
    const out = pickDefined(inner, ["items", "links", "documents", "fail_codes", "fail_count"]);
    if (Object.keys(out).length === 0 && typeof inner.outputContent === "string") {
      out.outputContent = inner.outputContent;
    } else if (!out.items && !out.links && !out.documents && typeof inner.outputContent === "string") {
      out.outputContent = inner.outputContent;
    }
    return out;
  }

  if (inner) {
    const cleanedInner = (pruneEmpty(inner) as Record<string, unknown> | undefined) ?? {};
    delete cleanedInner.command;

    // Drop outputContent when it only re-encodes structured fields already present in the payload.
    const hasStructuredCollection =
      Array.isArray(cleanedInner.entries) ||
      Array.isArray(cleanedInner.hits) ||
      Array.isArray(cleanedInner.items) ||
      Array.isArray(cleanedInner.results);
    if (hasStructuredCollection && tryJsonLikeString(cleanedInner.outputContent)) {
      delete cleanedInner.outputContent;
    }

    if (opSource && !cleanedInner.path && !cleanedInner.operation_source) {
      cleanedInner.path = opSource;
    }
    if (opTarget && !cleanedInner.targetPath && !cleanedInner.operation_target) {
      cleanedInner.targetPath = opTarget;
    }

    const pagination = pickDefined(response, ["total_count", "page_no", "page_size", "total_pages", "has_more"]);
    if (Object.keys(pagination).length > 0) {
      cleanedInner.pagination = pagination;
    }
    return cleanedInner;
  }

  return pruneEmpty(response) ?? response;
}
