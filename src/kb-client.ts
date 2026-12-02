import { randomBytes } from "node:crypto";
import { createWriteStream, openAsBlob } from "node:fs";
import { link, mkdir, rename, stat, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import type { KbConfig } from "./config.js";
import { unwrapApiEnvelope, unwrapAtomixExecuteResponse } from "./errors.js";

export interface UploadFileInput {
  localPath: string;
  pathName: string;
  fileName?: string;
}

export interface DownloadFileInput {
  code: string;
  localPath: string;
  extractIs?: boolean;
  overwrite?: boolean;
}

export interface DownloadFileResult {
  savedPath: string;
  fileName: string;
  size: number;
  contentType: string;
}

export class KbClient {
  constructor(private readonly config: KbConfig) {}

  async execute(command: string): Promise<unknown> {
    const response = await this.request(this.config.executeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ command }),
    });
    const body = await readJsonStrict(response, "KB execute");
    return unwrapAtomixExecuteResponse(body, command);
  }

  async uploadFile(input: UploadFileInput): Promise<unknown> {
    const info = await stat(input.localPath);
    if (!info.isFile()) {
      throw new Error(`kb_upload_file requires a local file path, got ${JSON.stringify(input.localPath)}.`);
    }

    const fileName = input.fileName?.trim() || basename(input.localPath);
    const form = new FormData();
    form.append("file", await openAsBlob(input.localPath), fileName);
    form.append("fileName", fileName);
    form.append("pathName", input.pathName);

    const response = await this.request(this.getFileUploadUrl(), {
      method: "POST",
      body: form,
    });
    const body = await readJsonStrict(response, "KB upload");
    return unwrapApiEnvelope(body, "KB upload");
  }

  async downloadFile(input: DownloadFileInput): Promise<DownloadFileResult> {
    const response = await this.request(this.getFileDownloadUrl(input.code, input.extractIs), {
      method: "GET",
    });
    if (!response.ok) {
      throw await buildHttpError(response, "KB download");
    }

    const contentType = response.headers.get("content-type") ?? "application/octet-stream";
    const contentDisposition = response.headers.get("content-disposition");
    const isAttachment = hasAttachmentDisposition(contentDisposition);

    // Only treat JSON responses as API error envelopes when they are NOT marked as file attachments.
    if (!isAttachment && isJsonContentType(contentType)) {
      const rawText = await response.text();
      const parsed = tryParseJsonObject(rawText);
      if (parsed && looksLikeApiErrorEnvelope(parsed)) {
        const renderedBody = JSON.stringify(parsed, null, 2);
        throw new Error(
          `KB download returned an API error payload instead of file bytes: ${renderedBody}\nHint: Try \`kb_get_download_link\` with this code to inspect or download via URL.`,
        );
      }
      // Valid non-error JSON file without Content-Disposition: save directly.
      const suggestedName = getSuggestedFileName(contentDisposition) ?? input.code;
      const outputPath = await resolveDownloadPath(input.localPath, suggestedName, input.overwrite ?? false);
      const bytes = Buffer.from(rawText, "utf8");
      const size = await writeStreamToFile(Readable.from([bytes]), outputPath, input.overwrite ?? false);
      return {
        savedPath: outputPath,
        fileName: basename(outputPath),
        size,
        contentType,
      };
    }

    const suggestedName = getSuggestedFileName(contentDisposition) ?? input.code;
    const outputPath = await resolveDownloadPath(input.localPath, suggestedName, input.overwrite ?? false);

    if (!response.body) {
      throw new Error("KB download returned an empty response body.");
    }
    const sourceStream = Readable.fromWeb(response.body as unknown as WebReadableStream);
    const size = await writeStreamToFile(sourceStream, outputPath, input.overwrite ?? false);

    return {
      savedPath: outputPath,
      fileName: basename(outputPath),
      size,
      contentType,
    };
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, {
      ...init,
      headers: {
        ...buildAuthHeaders(this.config.token),
        ...this.config.extraHeaders,
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
  }

  private getFileUploadUrl(): string {
    return new URL("/openapi/partner/sage/file/upload", this.config.executeUrl).toString();
  }

  private getFileDownloadUrl(code: string, extractIs?: boolean): string {
    const url = new URL("/openapi/partner/sage/file/download", this.config.executeUrl);
    url.searchParams.set("code", code);
    if (extractIs !== undefined) {
      url.searchParams.set("extractIs", String(extractIs));
    }
    return url.toString();
  }
}

export function buildAuthHeaders(token: string): Record<string, string> {
  const normalized = token.trim();
  if (normalized.startsWith("tk")) {
    return { Authorization: `Bearer ${normalized}` };
  }
  if (normalized.startsWith("Bearer")) {
    return { Authorization: normalized };
  }
  return { token: normalized };
}

export function hasAttachmentDisposition(contentDisposition: string | null): boolean {
  if (!contentDisposition) {
    return false;
  }
  return /(?:^|;)\s*attachment\b/i.test(contentDisposition) || /\bfilename\*?\s*=/i.test(contentDisposition);
}

function isJsonContentType(contentType: string): boolean {
  return /\bapplication\/json\b|\+json\b/i.test(contentType);
}

function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function tryParseJsonObject(text: string): Record<string, unknown> | undefined {
  const parsed = tryParseJson(text);
  if (parsed.ok && parsed.value && typeof parsed.value === "object" && !Array.isArray(parsed.value)) {
    return parsed.value as Record<string, unknown>;
  }
  return undefined;
}

export function looksLikeApiErrorEnvelope(obj: Record<string, unknown>): boolean {
  if (obj.success === false) {
    return true;
  }
  const hasCode = obj.code !== undefined && obj.code !== null;
  const codeStr = hasCode ? String(obj.code) : "";
  const hasNonSuccessCode = hasCode && codeStr !== "200" && codeStr !== "0";
  const hasMessage = typeof obj.msg === "string" || typeof obj.message === "string";
  return hasNonSuccessCode && hasMessage;
}

async function readJsonStrict(response: Response, label: string): Promise<unknown> {
  const rawBody = await response.text();
  const parsed = tryParseJson(rawBody);
  if (!response.ok) {
    const renderedBody = parsed.ok ? JSON.stringify(parsed.value, null, 2) : rawBody.slice(0, 500);
    throw new Error(`${label} failed with HTTP ${response.status}: ${renderedBody}`);
  }
  if (!parsed.ok) {
    const contentType = response.headers.get("content-type") ?? "unknown";
    const preview = rawBody.trim().slice(0, 200);
    throw new Error(
      `${label} received HTTP ${response.status} with non-JSON response (Content-Type: ${contentType}): ${preview}\nHint: Verify \`KB_EXECUTE_URL\` points to an AIS API endpoint and \`KB_TOKEN\` is valid (not redirected to an HTML login page).`,
    );
  }
  return parsed.value;
}

async function buildHttpError(response: Response, label: string): Promise<Error> {
  const rawBody = await response.text();
  const parsed = tryParseJson(rawBody);
  const renderedBody = parsed.ok ? JSON.stringify(parsed.value, null, 2) : rawBody.slice(0, 500);
  return new Error(`${label} failed with HTTP ${response.status}: ${renderedBody}`);
}

function safeDecodeFileName(rawName: string): string {
  const trimmed = rawName.trim();
  let decoded = trimmed;
  if (/%[0-9A-Fa-f]{2}/.test(trimmed)) {
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {
      decoded = trimmed;
    }
  }
  return basename(decoded.replace(/\\/g, "/"));
}

export function getSuggestedFileName(contentDisposition: string | null): string | undefined {
  if (!contentDisposition) {
    return undefined;
  }

  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);
  if (utf8Match?.[1]) {
    return safeDecodeFileName(utf8Match[1]);
  }

  const quotedMatch = /filename="([^"]+)"/i.exec(contentDisposition);
  if (quotedMatch?.[1]) {
    return safeDecodeFileName(quotedMatch[1]);
  }

  const plainMatch = /filename=([^;]+)/i.exec(contentDisposition);
  if (plainMatch?.[1]) {
    return safeDecodeFileName(plainMatch[1]);
  }
  return undefined;
}

async function writeStreamToFile(source: Readable, outputPath: string, overwrite: boolean): Promise<number> {
  let byteCount = 0;
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      byteCount += Buffer.isBuffer(chunk) ? chunk.byteLength : Buffer.byteLength(String(chunk));
      callback(null, chunk);
    },
  });
  const targetDir = dirname(outputPath);
  const tempPath = join(targetDir, `.ais-download-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  try {
    const destination = createWriteStream(tempPath, { flags: "wx" });
    await pipeline(source, counter, destination);
    if (overwrite) {
      await rename(tempPath, outputPath);
    } else {
      try {
        await link(tempPath, outputPath);
        await unlink(tempPath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EEXIST") {
          throw new Error(`Download target already exists: ${outputPath}`);
        }
        if (code === "EPERM" || code === "ENOTSUP" || code === "ENOSYS") {
          await rename(tempPath, outputPath);
        } else {
          throw error;
        }
      }
    }
    return byteCount;
  } catch (error) {
    await unlink(tempPath).catch(() => {});
    throw error;
  }
}

async function resolveDownloadPath(localPath: string, suggestedName: string, overwrite: boolean): Promise<string> {
  try {
    const existing = await stat(localPath);
    if (existing.isDirectory()) {
      const targetPath = joinOutputPath(localPath, suggestedName);
      if (!overwrite) {
        try {
          await stat(targetPath);
          throw new Error(`Download target already exists: ${targetPath}`);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw error;
          }
        }
      }
      return targetPath;
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Download target already exists:")) {
      throw error;
    }
  }

  const targetDir = dirname(localPath);
  await mkdir(targetDir, { recursive: true });
  if (!overwrite) {
    try {
      await stat(localPath);
      throw new Error(`Download target already exists: ${localPath}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }
  return localPath;
}

function joinOutputPath(directoryPath: string, fileName: string): string {
  return `${directoryPath.replace(/\/+$/, "")}/${fileName}`;
}
