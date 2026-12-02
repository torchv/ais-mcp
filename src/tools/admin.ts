import { z } from "zod";
import { buildDeleteCommand, buildMoveCommand } from "../commands.js";
import { DESTRUCTIVE_ANNOTATIONS, runAtomixCommand, type ToolContext } from "./common.js";

export function registerAdminTools({ server, client }: ToolContext): void {
  server.registerTool(
    "kb_move_document",
    {
      title: "Move or Rename AIS Document",
      description:
        "Move or rename an AIS document/folder (`kb mv`). High-risk structural change — execute ONLY when explicitly requested by the user. Provide EITHER `from` OR `docCode` as the source, not both.",
      inputSchema: {
        from: z
          .string()
          .min(1)
          .optional()
          .describe("Source path, e.g. 'team-workspace/old.md'. Mutually exclusive with `docCode`."),
        docCode: z
          .string()
          .min(1)
          .optional()
          .describe("Source document/folder code. Mutually exclusive with `from`."),
        to: z.string().min(1).describe("Destination path, e.g. 'team-workspace/archive/old.md'."),
        ifMatch: z
          .string()
          .min(1)
          .optional()
          .describe("Optional ETag for optimistic concurrency control (`--if-match`)."),
      },
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildMoveCommand(input)),
  );

  server.registerTool(
    "kb_delete_document",
    {
      title: "Delete AIS Document or Empty Directory",
      description:
        "Permanently delete an AIS document or empty directory (`kb rm`). Destructive operation — confirm the exact target and execute ONLY when the user explicitly asks to delete. Provide EITHER `path` OR `docCode`, not both.",
      inputSchema: {
        path: z
          .string()
          .min(1)
          .optional()
          .describe("Target document/folder path. Mutually exclusive with `docCode`."),
        docCode: z
          .string()
          .min(1)
          .optional()
          .describe("Target document/folder code (preferred to avoid deleting ambiguous names). Mutually exclusive with `path`."),
      },
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async (input) => runAtomixCommand(client, () => buildDeleteCommand(input)),
  );
}
