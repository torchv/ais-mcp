import { z } from "zod";
import {
  buildCopyCommand,
  buildCreateDirectoryCommand,
  buildEditDocumentCommand,
  buildPublishCommand,
  buildWriteDocumentCommand,
} from "../commands.js";
import { runAtomixCommand, WRITE_ANNOTATIONS, type ToolContext } from "./common.js";

export function registerWriteTools({ server, client }: ToolContext): void {
  server.registerTool(
    "kb_write_document",
    {
      title: "Create New AIS Document",
      description:
        "Create and immediately publish a NEW AIS document (`kb write`). New documents are published on creation (AIS does not keep drafts via `kb write`). Only use when the target document does not yet exist — do NOT use to overwrite existing docs (use `kb_edit_document` instead). Provide EITHER `name` OR `repoCode`+`path`. IMPORTANT: `html` MUST be valid HTML (e.g. `<h1>Title</h1><p>...</p>`), NOT Markdown.",
      inputSchema: z
        .object({
          name: z
            .string()
            .min(1)
            .optional()
            .describe("Full target path including repo, e.g. 'team-workspace/reports/q1.md'. Mutually exclusive with `repoCode`+`path`."),
          repoCode: z
            .string()
            .min(1)
            .optional()
            .describe("Target repository code. Must be paired with `path` and mutually exclusive with `name`."),
          path: z
            .string()
            .min(1)
            .optional()
            .describe("Document path within `repoCode`, e.g. 'reports/q1.md'. Must be paired with `repoCode`."),
          html: z
            .string()
            .min(1)
            .describe("Document body in HTML format (e.g. `<h1>Summary</h1><p>Content</p>`). Use HTML `<table>` for tables, NOT Markdown."),
        })
        .passthrough(),
      annotations: WRITE_ANNOTATIONS,
    },
    async (input) =>
      runAtomixCommand(client, () => {
        const raw = input as Record<string, unknown>;
        if (raw.status !== undefined) {
          throw new Error(
            'kb_write_document: parameter `status` has been removed because AIS always publishes newly created documents immediately (`status: "draft"` is not supported). Omit `status`.',
          );
        }
        const allowed = new Set(["name", "repoCode", "path", "html"]);
        const unknown = Object.keys(raw).filter((key) => !allowed.has(key) && raw[key] !== undefined);
        if (unknown.length > 0) {
          throw new Error(
            `kb_write_document: unexpected parameter(s): ${unknown.map((k) => `\`${k}\``).join(", ")}. Allowed parameters: name, repoCode, path, html.`,
          );
        }
        return buildWriteDocumentCommand(input);
      }),
  );

  server.registerTool(
    "kb_edit_document",
    {
      title: "Edit Existing AIS Document",
      description:
        "Perform targeted string replacement on an existing AIS document (`kb edit --old-string ... --new-string ...`). ALWAYS call `kb_read_document(..., forEdit: true)` first so you receive the latest editable source (prioritizing edit/draft state and raw HTML) and pick an exact unique substring. Provide EITHER `code` (preferred) OR `name`, not both. Fails with `string_not_found` or `string_not_unique` if the match is missing or ambiguous.",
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
        oldString: z
          .string()
          .min(1)
          .describe("Exact non-empty continuous text (including HTML tags/whitespace) from `kb_read_document` to replace."),
        newString: z
          .string()
          .describe("Replacement text (HTML for rich pages). Must differ from `oldString`."),
        replaceAll: z
          .boolean()
          .optional()
          .describe("Set `true` ONLY when you intentionally want to replace every occurrence of `oldString`. Defaults to unique match."),
      },
      annotations: {
        ...WRITE_ANNOTATIONS,
        destructiveHint: true,
      },
    },
    async (input) => runAtomixCommand(client, () => buildEditDocumentCommand(input)),
  );

  server.registerTool(
    "kb_create_directory",
    {
      title: "Create AIS Directory",
      description:
        "Create a folder in AIS (`kb mkdir`). Provide EITHER `name` (e.g. 'team-workspace/reports/2026/') OR `repoCode`+`path`, not both.",
      inputSchema: {
        name: z
          .string()
          .min(1)
          .optional()
          .describe("Full directory path including repo, e.g. 'team-workspace/reports/2026/'. Mutually exclusive with `repoCode`+`path`."),
        repoCode: z
          .string()
          .min(1)
          .optional()
          .describe("Target repository code. Must be paired with `path` and mutually exclusive with `name`."),
        path: z
          .string()
          .min(1)
          .optional()
          .describe("Directory path within `repoCode`, e.g. 'reports/2026/'. Must be paired with `repoCode`."),
        parents: z.boolean().optional().describe("Create missing parent directories automatically (`--parents`)."),
        existOk: z.boolean().optional().describe("Do not error if the directory already exists (`--exist-ok`)."),
      },
      annotations: {
        ...WRITE_ANNOTATIONS,
        idempotentHint: true,
      },
    },
    async (input) => runAtomixCommand(client, () => buildCreateDirectoryCommand(input)),
  );

  server.registerTool(
    "kb_copy_document",
    {
      title: "Copy AIS Document or Directory",
      description:
        "Copy an AIS document or folder to a target path (`kb cp`). Use ONLY when explicitly requested by the user. Provide EITHER `from` OR `docCode` as the source, not both.",
      inputSchema: {
        from: z
          .string()
          .min(1)
          .optional()
          .describe("Source path, e.g. 'team-workspace/project-a/'. Mutually exclusive with `docCode`."),
        docCode: z
          .string()
          .min(1)
          .optional()
          .describe("Source document/folder code. Mutually exclusive with `from`."),
        to: z.string().min(1).describe("Destination path, e.g. 'archive/project-a/'."),
        recursive: z
          .boolean()
          .optional()
          .describe("Set `true` when copying a directory with its nested contents. Defaults to `false`."),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildCopyCommand(input)),
  );

  server.registerTool(
    "kb_publish_document",
    {
      title: "Publish AIS Document",
      description:
        "Publish an AIS document so draft changes take effect (`kb publish`). Call ONLY when the user explicitly requests publishing. Provide EITHER `code` OR `name`, not both.",
      inputSchema: {
        code: z.string().min(1).optional().describe("Stable document code to publish. Mutually exclusive with `name`."),
        name: z.string().min(1).optional().describe("Document path to publish. Mutually exclusive with `code`."),
      },
      annotations: {
        ...WRITE_ANNOTATIONS,
        idempotentHint: true,
      },
    },
    async (input) => runAtomixCommand(client, () => buildPublishCommand(input)),
  );
}
