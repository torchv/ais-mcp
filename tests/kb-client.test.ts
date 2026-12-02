import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { KbConfig } from "../src/config.js";
import { getSuggestedFileName, KbClient } from "../src/kb-client.js";

async function withMockServer(
  handler: Parameters<typeof createServer>[0],
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server: Server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

function makeClient(baseUrl: string): KbClient {
  const config: KbConfig = {
    executeUrl: `${baseUrl}/kb/atomix/execute`,
    token: "tk-test",
    timeoutMs: 10_000,
    extraHeaders: {},
    mode: "write",
  };
  return new KbClient(config);
}

test("getSuggestedFileName decodes percent-encoded UTF-8 Chinese filenames", () => {
  assert.equal(
    getSuggestedFileName('attachment; filename="AIS%E6%B5%8B%E8%AF%95.docx"'),
    "AIS测试.docx",
  );
  assert.equal(
    getSuggestedFileName("attachment; filename*=UTF-8''%E5%90%88%E5%90%8C.pdf"),
    "合同.pdf",
  );
  assert.equal(getSuggestedFileName('attachment; filename="../escape/safe.txt"'), "safe.txt");
});

test("KbClient.execute rejects HTTP 200 HTML login page as an error", async () => {
  await withMockServer(
    (_req, res) => {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end("<!doctype html><html><body>Login Required</body></html>");
    },
    async (baseUrl) => {
      const client = makeClient(baseUrl);
      await assert.rejects(
        () => client.execute("kb ls"),
        /non-JSON response.*text\/html.*KB_EXECUTE_URL/s,
      );
    },
  );
});

test("KbClient.downloadFile saves valid JSON attachment and decodes Chinese filename", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ais-mcp-dl-"));
  try {
    await withMockServer(
      (req, res) => {
        if (req.url?.includes("code=JSON_DOC")) {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Content-Disposition", 'attachment; filename="sample.json"');
          res.end('{"title":"review"}');
          return;
        }
        if (req.url?.includes("code=CN_DOC")) {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Content-Disposition", 'attachment; filename="AIS%E6%B5%8B%E8%AF%95.docx"');
          res.end("binary-bytes");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ success: false, code: 500, msg: "file not found" }));
      },
      async (baseUrl) => {
        const client = makeClient(baseUrl);

        const jsonResult = await client.downloadFile({ code: "JSON_DOC", localPath: dir });
        assert.equal(jsonResult.fileName, "sample.json");
        assert.equal(await readFile(jsonResult.savedPath, "utf8"), '{"title":"review"}');

        const cnResult = await client.downloadFile({ code: "CN_DOC", localPath: dir, extractIs: false });
        assert.equal(cnResult.fileName, "AIS测试.docx");
        assert.equal(await readFile(cnResult.savedPath, "utf8"), "binary-bytes");

        await assert.rejects(
          () => client.downloadFile({ code: "ERR_DOC", localPath: dir }),
          /API error payload.*kb_get_download_link/s,
        );
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("KbClient.downloadFile preserves existing file and cleans up temp file when stream aborts mid-download", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ais-mcp-dl-abort-"));
  const targetPath = join(dir, "report.txt");
  await writeFile(targetPath, "original-local-report", "utf8");
  try {
    await withMockServer(
      (_req, res) => {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Content-Disposition", 'attachment; filename="report.txt"');
        res.setHeader("Content-Length", "10000");
        res.write("partial-corrupted-data");
        res.destroy();
      },
      async (baseUrl) => {
        const client = makeClient(baseUrl);
        await assert.rejects(() =>
          client.downloadFile({ code: "BROKEN_DOC", localPath: targetPath, overwrite: true }),
        );
        assert.equal(await readFile(targetPath, "utf8"), "original-local-report");
        assert.deepEqual(await readdir(dir), ["report.txt"]);
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
