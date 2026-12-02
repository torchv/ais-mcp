import { z } from "zod";
import {
  buildDownloadLinkCommand,
  buildHelpCommand,
  buildListPathCommand,
  buildListReposCommand,
  buildReadDocumentCommand,
  buildRenderLinkCommand,
  buildSearchCommand,
  buildSearchOntologyCommand,
  buildTreeCommand,
} from "../commands.js";
import { READONLY_ANNOTATIONS, runAtomixCommand, type ToolContext } from "./common.js";

export function registerReadTools({ server, client, config }: ToolContext): void {
  server.registerTool(
    "kb_list_repos",
    {
      title: "List Accessible AIS Repositories",
      description:
        "List all AIS repositories (spaces/workspaces) accessible to the current token. Use this first when you do not yet know the repository name or `repoCode`.",
      inputSchema: {
        sort: z.enum(["name", "updated", "size"]).optional().describe("Sort order: `name`, `updated`, or `size`."),
        limit: z.number().int().positive().optional().describe("Maximum number of entries to return."),
        pageNo: z.number().int().positive().optional().describe("1-based page number for pagination."),
        pageSize: z.number().int().positive().optional().describe("Page size for pagination."),
        long: z.boolean().optional().describe("Include detailed metadata columns (`-l`)."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildListReposCommand(input)),
  );

  server.registerTool(
    "kb_list_path",
    {
      title: "List AIS Directory Contents",
      description:
        "List child folders and documents under a repository or folder path. Provide EITHER `path` (e.g. 'team-workspace/docs') OR `repoCode` (e.g. 'TEAM_DOCS'), not both.",
      inputSchema: {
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
        sort: z.enum(["name", "updated", "size"]).optional().describe("Sort order: `name`, `updated`, or `size`."),
        limit: z.number().int().positive().optional().describe("Maximum number of entries to return."),
        pageNo: z.number().int().positive().optional().describe("1-based page number for pagination."),
        pageSize: z.number().int().positive().optional().describe("Page size for pagination."),
        long: z.boolean().optional().describe("Include detailed metadata columns (`-l`)."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildListPathCommand(input)),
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
        limit: z.number().int().positive().optional().describe("Maximum number of nodes to return."),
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
      inputSchema: {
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
            "Restrict search by file glob pattern (pushed down to index-level `suffix`/`title` filters), e.g. '*.pdf', 'readme.md', '*合同*.pdf'.",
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
        page: z.number().int().positive().optional().describe("1-based page number for paginated results."),
        pageSize: z.number().int().positive().optional().describe("Page size for paginated results."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildSearchCommand(input, config.defaultRepoCode)),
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
        "Read the content of a specific AIS document (`kb cat`). Provide EITHER `code` (strongly preferred) OR `name` (e.g. 'repo/path/doc.md'), not both. By default returns a reading view (HTML converted to Markdown) up to 500 lines; if `truncated: true` or `has_more: true`, call again with `range: next_range` to read remaining lines. Before calling `kb_edit_document`, set `forEdit: true` to confirm the latest editable source (prioritizes edit/draft state and raw HTML; may fall back to published version or Markdown, always logically the latest).",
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
        range: z.string().min(1).optional().describe("Line range slice in `start:end` format, e.g. '1:100'."),
        head: z.number().int().positive().optional().describe("Read only the first N lines."),
        tail: z.number().int().positive().optional().describe("Read only the last N lines."),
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
    "kb_render_link",
    {
      title: "Render Clickable AIS Document Links",
      description:
        "Convert one or more AIS document codes into clickable UI links (`kb render`). Call this ONLY at the end of a task for documents you actually cite in the final answer.",
      inputSchema: {
        codes: z.array(z.string().min(1)).min(1).describe("Non-empty list of AIS document codes to render as links."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ codes }) => runAtomixCommand(client, () => buildRenderLinkCommand(codes)),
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
