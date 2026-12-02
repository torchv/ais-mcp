import assert from "node:assert/strict";
import test from "node:test";
import { compactAtomixResult } from "../src/format.js";

test("compactAtomixResult keeps cat truncation metadata and strips redundant empty fields", () => {
  const raw = {
    success: true,
    command: "cat",
    operation_source: "TEAM_DOCS/contract.md",
    operation_target: null,
    total_count: null,
    page_no: null,
    page_size: null,
    total_pages: null,
    has_more: true,
    data: {
      command: "cat",
      code: "DOC_501",
      name: "contract.md",
      type: "PAGE",
      author: "",
      createTime: "2026.12.01 10:00",
      modifiedTime: "2026.12.02 10:00",
      truncated: true,
      has_more: true,
      total_lines: 501,
      read_range: "1:500",
      next_range: "501:501",
      outputContent: "line1\nline2",
    },
  };

  const compact = compactAtomixResult(raw) as Record<string, unknown>;
  assert.equal(compact.code, "DOC_501");
  assert.equal(compact.path, "TEAM_DOCS/contract.md");
  assert.equal(compact.truncated, true);
  assert.equal(compact.has_more, true);
  assert.equal(compact.total_lines, 501);
  assert.equal(compact.read_range, "1:500");
  assert.equal(compact.next_range, "501:501");
  assert.equal(compact.outputContent, "line1\nline2");
  assert.equal("author" in compact, false);
  assert.equal("total_count" in compact, false);
  assert.ok(JSON.stringify(compact).length < JSON.stringify(raw).length);
});

test("compactAtomixResult removes redundant outputContent from ls and download_link", () => {
  const lsRaw = {
    success: true,
    command: "ls",
    operation_source: "TEAM_DOCS",
    total_count: 1,
    page_no: 1,
    page_size: 20,
    total_pages: 1,
    has_more: false,
    data: {
      command: "ls",
      entries: [{ code: "D1", name: "a.md", type: "file", extra: null }],
      outputContent: "pagination: total_count=1, page_no=1, page_size=20",
    },
  };
  const lsCompact = compactAtomixResult(lsRaw) as Record<string, unknown>;
  assert.equal("outputContent" in lsCompact, false);
  assert.deepEqual(lsCompact.entries, [{ code: "D1", name: "a.md", type: "file" }]);
  assert.deepEqual(lsCompact.pagination, {
    total_count: 1,
    page_no: 1,
    page_size: 20,
    total_pages: 1,
    has_more: false,
  });

  const dlRaw = {
    success: true,
    command: "download_link",
    data: {
      command: "download_link",
      code: "D1",
      fileName: "a.pdf",
      downloadUrl: "https://bot.torchv.com/dl/ticket",
      extractIs: false,
      ttlSeconds: 300,
      outputContent: "https://bot.torchv.com/dl/ticket",
    },
  };
  const dlCompact = compactAtomixResult(dlRaw) as Record<string, unknown>;
  assert.equal("outputContent" in dlCompact, false);
  assert.equal(dlCompact.downloadUrl, "https://bot.torchv.com/dl/ticket");
});

test("compactAtomixResult preserves snake_case download_link fields including download_url", () => {
  const dlSnakeRaw = {
    success: true,
    command: "download_link",
    data: {
      command: "download_link",
      code: "D2",
      file_name: "report.pdf",
      download_url: "https://bot.torchv.com/dl/snake-ticket",
      extract_is: false,
      expire_at: "2026-12-02T14:00:00Z",
      ttl_seconds: 300,
      outputContent: "https://bot.torchv.com/dl/snake-ticket",
    },
  };
  const compact = compactAtomixResult(dlSnakeRaw) as Record<string, unknown>;
  assert.equal(compact.code, "D2");
  assert.equal(compact.file_name, "report.pdf");
  assert.equal(compact.download_url, "https://bot.torchv.com/dl/snake-ticket");
  assert.equal(compact.extract_is, false);
  assert.equal(compact.expire_at, "2026-12-02T14:00:00Z");
  assert.equal(compact.ttl_seconds, 300);
  assert.equal("outputContent" in compact, false);
});

test("compactAtomixResult preserves help payload for cat, ls, and download_link --help", () => {
  for (const cmd of ["cat", "ls", "download_link"]) {
    const raw = {
      success: true,
      command: cmd,
      data: {
        command: cmd,
        usage: `kb ${cmd} [options]`,
        detail: `Detailed help for ${cmd}`,
        outputContent: `Usage: kb ${cmd} [options]\nDetailed help for ${cmd}`,
      },
    };
    const compact = compactAtomixResult(raw) as Record<string, unknown>;
    assert.equal(compact.command, cmd);
    assert.equal(compact.usage, `kb ${cmd} [options]`);
    assert.equal(compact.detail, `Detailed help for ${cmd}`);
    assert.equal(compact.outputContent, `Usage: kb ${cmd} [options]\nDetailed help for ${cmd}`);
  }
});

test("compactAtomixResult does not map search operation_source to top-level path", () => {
  const raw = {
    success: true,
    command: "search",
    operation_source: "AIS",
    data: {
      command: "search",
      hits: [{ code: "D1", title: "AIS Overview" }],
      outputContent: '[{"code":"D1"}]',
    },
  };
  const compact = compactAtomixResult(raw) as Record<string, unknown>;
  assert.equal("path" in compact, false);
  assert.deepEqual(compact.hits, [{ code: "D1", title: "AIS Overview" }]);
});
