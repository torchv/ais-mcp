import { z } from "zod";
import {
  buildDownloadLinkCommand,
  buildHelpCommand,
  buildListPathCommand,
  buildListReposCommand,
  buildReadDocumentCommand,
  buildSearchCommand,
  buildSearchOntologyCommand,
  buildTreeCommand,
} from "../commands.js";
import { READONLY_ANNOTATIONS, runAtomixCommand, type ToolContext } from "./common.js";

function assertValidParams(
  toolName: string,
  input: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>,
  removed: Record<string, string>,
): void {
  for (const [param, guidance] of Object.entries(removed)) {
    if (input[param] !== undefined) {
      throw new Error(`${toolName}: parameter \`${param}\` has been removed. ${guidance}`);
    }
  }
  const unknown = Object.keys(input).filter((key) => !allowedKeys.has(key) && input[key] !== undefined);
  if (unknown.length > 0) {
    throw new Error(
      `${toolName}: unexpected parameter(s): ${unknown.map((k) => `\`${k}\``).join(", ")}. Allowed parameters: ${Array.from(allowedKeys).join(", ")}.`,
    );
  }
}

const LIST_REPOS_ALLOWED = new Set(["pageNo", "pageSize", "long"]);
const LIST_PATH_ALLOWED = new Set(["path", "repoCode", "pageNo", "pageSize", "long"]);
const SEARCH_ALLOWED = new Set(["query", "repoCode", "repo", "path", "file", "docCode", "codes", "mode", "topk"]);

const LIST_REMOVED_PARAMS: Record<string, string> = {
  limit: "Use `pageNo` and `pageSize` for pagination instead.",
  sort: "Sorting is no longer supported.",
};

const SEARCH_REMOVED_PARAMS: Record<string, string> = {
  page: "Search pagination parameters (`page`, `pageSize`) are no longer supported; use `topk` (1-50) instead.",
  pageSize: "Search pagination parameters (`page`, `pageSize`) are no longer supported; use `topk` (1-50) instead.",
};

export function registerReadTools({ server, client, config }: ToolContext): void {
  server.registerTool(
    "kb_list_repos",
    {
      title: "List Accessible AIS Repositories",
      description:
        "List all AIS repositories (spaces/workspaces) accessible to the current token. Use this first when you do not yet know the repository name or `repoCode`.",
      inputSchema: z
        .object({
          pageNo: z.number().int().positive().optional().describe("1-based page number for pagination."),
          pageSize: z.number().int().positive().optional().describe("Page size for pagination."),
          long: z.boolean().optional().describe("Include detailed metadata columns (`-l`)."),
        })
        .passthrough(),
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) =>
      runAtomixCommand(client, () => {
        assertValidParams("kb_list_repos", input, LIST_REPOS_ALLOWED, LIST_REMOVED_PARAMS);
        return buildListReposCommand(input);
      }),
  );

  server.registerTool(
    "kb_list_path",
    {
      title: "List AIS Directory Contents",
      description:
        "List child folders and documents under a repository or folder path. Provide EITHER `path` (e.g. 'team-workspace/docs') OR `repoCode` (e.g. 'TEAM_DOCS'), not both.",
      inputSchema: z
        .object({
          path: z
            .string()
            .min(1)
            .optional()
            .describe("Repository or folder path, e.g. 'team-workspace/docs'. Mutually exclusive with `repoCode`."),
          repoCode: z
            .string()
            .min(1)
            .optional()
            .describe("Stable repository code, e.g. 'TEAM_DOCS'. Mutually exclusive with `path`."),
          pageNo: z.number().int().positive().optional().describe("1-based page number for pagination."),
          pageSize: z.number().int().positive().optional().describe("Page size for pagination."),
          long: z.boolean().optional().describe("Include detailed metadata columns (`-l`)."),
        })
        .passthrough(),
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) =>
      runAtomixCommand(client, () => {
        assertValidParams("kb_list_path", input, LIST_PATH_ALLOWED, LIST_REMOVED_PARAMS);
        return buildListPathCommand(input);
      }),
  );

  server.registerTool(
    "kb_tree",
    {
      title: "Show AIS Directory Tree",
      description:
        "Display nested folder and document hierarchy under a repository or folder path. Use this to understand structure; do NOT use it as a substitute for full-text search (`kb_search`).",
      inputSchema: {
        path: z.string().min(1).describe("Repository or folder path, e.g. 'team-workspace/docs/'."),
        depth: z.number().int().positive().optional().describe("Maximum traversal depth (e.g. 2)."),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum number of child entries returned per parent directory (not total tree nodes)."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildTreeCommand(input)),
  );

  server.registerTool(
    "kb_search",
    {
      title: "Search AIS Knowledge Base",
      description:
        "Search document content across accessible AIS repositories. Ideal when you know the topic but not the file name. Use `kb_search_ontology` instead when looking up business concepts, entity relations, metrics, or rules in AIS-Ontology.",
      inputSchema: z
        .object({
          query: z.string().min(1).describe("Search query keywords or natural-language question."),
          repoCode: z
            .string()
            .min(1)
            .optional()
            .describe("Filter by stable repository code. Mutually exclusive with `repo`."),
          repo: z
            .string()
            .min(1)
            .optional()
            .describe("Filter by repository name. Mutually exclusive with `repoCode`."),
          path: z
            .string()
            .min(1)
            .optional()
            .describe(
              "Restrict search by folder path (pushed down to index-level `pathTitle` contains filter). With `repo`/`repoCode`, pass an in-repo path like 'docs/process'; without `repo`/`repoCode`, prefix with repo name or code like 'team-workspace/docs/process'.",
            ),
          file: z
            .string()
            .min(1)
            .optional()
            .describe(
              "Restrict search by file pattern, e.g. '*.pdf', 'readme.md', '*合同*.pdf' (case-insensitive; `?` and multi-star patterns are rejected by server).",
            ),
          docCode: z
            .string()
            .min(1)
            .optional()
            .describe("Restrict search to a single document code. Mutually exclusive with `codes`."),
          codes: z
            .array(z.string().min(1))
            .min(1)
            .optional()
            .describe("Restrict search to multiple document codes. Mutually exclusive with `docCode`."),
          mode: z
            .enum(["lex", "sem", "hybrid"])
            .optional()
            .describe("Retrieval mode: `lex` (keyword), `sem` (semantic), or `hybrid` (recommended)."),
          topk: z
            .number()
            .int()
            .positive()
            .max(50)
            .optional()
            .describe("Maximum number of hits to return (1-50, server default 20)."),
        })
        .passthrough(),
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) =>
      runAtomixCommand(client, () => {
        assertValidParams("kb_search", input, SEARCH_ALLOWED, SEARCH_REMOVED_PARAMS);
        return buildSearchCommand(input, config.defaultRepoCode);
      }),
  );

  server.registerTool(
    "kb_search_ontology",
    {
      title: "Search AIS Business Ontology",
      description:
        "Search business concepts, objects, metrics, relationships, and governance rules in the `AIS-Ontology` repository (`kb search --ontology`). Call this FIRST for business-domain questions (e.g. 'who can adjust transaction limits?'), then verify source rules with `kb_read_document`.",
      inputSchema: {
        query: z.string().min(1).describe("Business term, object, metric, or rule name, e.g. '交易限额'."),
        mode: z.enum(["lex", "sem", "hybrid"]).optional().describe("Optional retrieval mode: `lex`, `sem`, or `hybrid`."),
        topk: z.number().int().positive().max(50).optional().describe("Maximum number of ontology hits (1-50)."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildSearchOntologyCommand(input)),
  );

  server.registerTool(
    "kb_read_document",
    {
      title: "Read AIS Document",
      description:
        "Read the content of a specific AIS document (`kb cat`). Provide EITHER `code` (strongly preferred) OR `name` (e.g. 'repo/path/doc.md'), not both. By default returns a reading view (HTML converted to Markdown) up to 500 lines; only when `has_more: true` and `next_range` is present, call again with `range: next_range` to continue reading forward (`tail` may return `truncated: true, has_more: false` without `next_range`, in which case no forward continuation is needed). Before calling `kb_edit_document`, set `forEdit: true` to confirm the latest editable source (prioritizes edit/draft state and raw HTML; may fall back to published version or Markdown, always logically the latest).",
      inputSchema: {
        code: z
          .string()
          .min(1)
          .optional()
          .describe("Stable document code, e.g. '2031630406710923264'. Mutually exclusive with `name`."),
        name: z
          .string()
          .min(1)
          .optional()
          .describe("Document path, e.g. 'team-workspace/docs/guide.md'. Mutually exclusive with `code`."),
        range: z
          .string()
          .min(1)
          .optional()
          .describe("Line range slice in `start:end` format, e.g. '1:100'. Mutually exclusive with `head` and `tail`."),
        head: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Read only the first N lines. Mutually exclusive with `range` and `tail`."),
        tail: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Read only the last N lines. Mutually exclusive with `range` and `head`."),
        lineNumbers: z.boolean().optional().describe("Prefix output lines with line numbers (`-n`)."),
        forEdit: z
          .boolean()
          .optional()
          .describe(
            "Pre-edit confirmation mode (`--for-edit`): matches `kb_edit_document` version resolution (prioritizes edit/draft state over published) and returns raw HTML without Markdown conversion (may return published version/Markdown when no draft or HTML exists, always logically the latest). Use this before `kb_edit_document`.",
          ),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildReadDocumentCommand(input)),
  );

  server.registerTool(
    "kb_get_download_link",
    {
      title: "Get Temporary AIS File Download Link",
      description:
        "Generate a temporary direct-download URL for a document/file via `kb download_link`. When `extractIs` is omitted or `true`, returns the extracted clean text/markdown link (recommended for online pages created by `kb_write_document`). Set `extractIs: false` for the original uploaded binary file.",
      inputSchema: {
        code: z.string().min(1).describe("Stable AIS document/file code."),
        extractIs: z
          .boolean()
          .optional()
          .describe("`true` (default) for extracted markdown/text content; `false` for the original uploaded binary file."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildDownloadLinkCommand(input)),
  );

  server.registerTool(
    "kb_help",
    {
      title: "List Supported Remote Atomix Commands",
      description:
        "Query the connected AIS server (`kb help`) to inspect which Atomix commands and flags this deployment supports.",
      inputSchema: {},
      annotations: READONLY_ANNOTATIONS,
    },
    async () => runAtomixCommand(client, () => buildHelpCommand()),
  );
}
