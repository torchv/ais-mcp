import { z } from "zod";
import { READONLY_ANNOTATIONS, runAction, WRITE_ANNOTATIONS, type ToolContext } from "./common.js";

export function registerFileTools({ server, client, config }: ToolContext): void {
  server.registerTool(
    "kb_download_file",
    {
      title: "Download AIS File to Local Disk",
      description:
        "Download a file or extracted markdown from AIS to a local path on the machine running this MCP server (intended for local STDIO usage). By default (when `extractIs` is omitted or `true`), AIS returns extracted `.md` text; pass `extractIs: false` explicitly to download the original uploaded binary file (e.g. `.docx`, `.pdf`). If download fails with an API error, fall back to `kb_get_download_link`.",
      inputSchema: {
        code: z.string().min(1).describe("Stable AIS document/file code."),
        localPath: z
          .string()
          .min(1)
          .describe("Destination local file path or existing directory on the MCP server host, e.g. '/tmp/' or '/tmp/report.pdf'."),
        extractIs: z
          .boolean()
          .optional()
          .describe("`true` or omitted (default): download AIS-extracted `.md` content; `false`: download the original uploaded file."),
        overwrite: z
          .boolean()
          .optional()
          .describe("Allow overwriting an existing local file. Defaults to `false`."),
      },
      annotations: {
        ...READONLY_ANNOTATIONS,
        idempotentHint: false,
      },
    },
    async (input) => runAction(() => client.downloadFile(input)),
  );

  if (config.mode === "write" || config.mode === "admin") {
    server.registerTool(
      "kb_upload_file",
      {
        title: "Upload Local File to AIS",
        description:
          "Upload a binary/document file from the local machine running this MCP server into an AIS directory (intended for local STDIO usage).",
        inputSchema: {
          localPath: z.string().min(1).describe("Existing local file path on the MCP server host, e.g. './demo.pdf'."),
          pathName: z.string().min(1).describe("Target AIS folder path, e.g. '/团队空间/附件'."),
          fileName: z
            .string()
            .min(1)
            .optional()
            .describe("Optional remote file name override; defaults to the basename of `localPath`."),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      async (input) => runAction(() => client.uploadFile(input)),
    );
  }
}
