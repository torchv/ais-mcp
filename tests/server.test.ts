import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { KbConfig, KbMode } from "../src/config.js";
import { AtomixCommandError } from "../src/errors.js";
import { buildServerInstructions, SERVER_INSTRUCTIONS } from "../src/instructions.js";
import type { KbClient } from "../src/kb-client.js";
import { createKbServer } from "../src/server.js";

function makeConfig(mode: KbMode, enableLocalFileTools = true): KbConfig {
  return {
    executeUrl: "https://bot.torchv.com/kb/atomix/execute",
    token: "tk-test",
    timeoutMs: 30_000,
    extraHeaders: {},
    mode,
    enableLocalFileTools,
  };
}

async function connectTestClient(
  mode: KbMode,
  executeMock: (command: string) => Promise<unknown>,
  enableLocalFileTools = true,
) {
  const fakeClient = {
    execute: executeMock,
    uploadFile: async () => ({ ok: true }),
    downloadFile: async () => ({ savedPath: "/tmp/a.txt", fileName: "a.txt", size: 1, contentType: "text/plain" }),
  } as unknown as KbClient;

  const server = createKbServer(makeConfig(mode, enableLocalFileTools), fakeClient);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

test("SERVER_INSTRUCTIONS stays within OpenClaw 2000-char budget", () => {
  assert.ok(SERVER_INSTRUCTIONS.length > 200);
  assert.ok(SERVER_INSTRUCTIONS.length < 1800, `instructions too long: ${SERVER_INSTRUCTIONS.length}`);
});

test("tools/list exposes expected tools, descriptions, and annotations per mode, and removes kb_patch_document", async () => {
  const readonlyConn = await connectTestClient("readonly", async () => ({ success: true }));
  try {
    const instructions = readonlyConn.client.getInstructions();
    assert.equal(instructions, buildServerInstructions("readonly"));
    assert.ok(!instructions?.includes("kb_write_document"));
    assert.ok(!instructions?.includes("kb_delete_document"));

    const { tools } = await readonlyConn.client.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(names.includes("kb_search_ontology"));
    assert.ok(names.includes("kb_help"));
    assert.ok(names.includes("kb_execute_command"));
    assert.ok(!names.includes("kb_render_link"));
    assert.ok(!names.includes("kb_patch_document"));
    assert.ok(!names.includes("kb_edit_document"));
    assert.ok(!names.includes("kb_write_document"));
    assert.ok(!names.includes("kb_delete_document"));

    for (const tool of tools) {
      assert.ok(tool.description && tool.description.length > 20, `missing description on ${tool.name}`);
      assert.ok(tool.annotations, `missing annotations on ${tool.name}`);
      if (tool.name === "kb_download_file") {
        assert.equal(tool.annotations?.readOnlyHint, false, "kb_download_file writes local disk");
      } else {
        assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} should be readOnly in readonly mode`);
      }
    }
  } finally {
    await readonlyConn.close();
  }

  const httpConn = await connectTestClient("write", async () => ({ success: true }), false);
  try {
    const { tools } = await httpConn.client.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(!names.includes("kb_download_file"));
    assert.ok(!names.includes("kb_upload_file"));
  } finally {
    await httpConn.close();
  }

  const writeConn = await connectTestClient("write", async () => ({ success: true }));
  try {
    const { tools } = await writeConn.client.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(names.includes("kb_edit_document"));
    assert.ok(names.includes("kb_write_document"));
    assert.ok(!names.includes("kb_patch_document"));
    assert.ok(!names.includes("kb_delete_document"));
  } finally {
    await writeConn.close();
  }

  const adminConn = await connectTestClient("admin", async () => ({ success: true }));
  try {
    const { tools } = await adminConn.client.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(names.includes("kb_move_document"));
    assert.ok(names.includes("kb_delete_document"));
    const delTool = tools.find((t) => t.name === "kb_delete_document");
    assert.equal(delTool?.annotations?.destructiveHint, true);
  } finally {
    await adminConn.close();
  }
});

test("kb_execute_command enforces mode allowlist and kb_edit_document surfaces Atomix errors with isError=true", async () => {
  const executed: string[] = [];
  const conn = await connectTestClient("write", async (command) => {
    executed.push(command);
    if (command.startsWith("kb edit")) {
      throw new AtomixCommandError({
        message: "KB command failed (edit): [string_not_found] not found",
        errorCode: "string_not_found",
        hint: "Re-read with kb_read_document.",
      });
    }
    return { success: true, data: { outputContent: "ok" } };
  });

  try {
    const blocked = await conn.client.callTool({
      name: "kb_execute_command",
      arguments: { command: "kb rm --doc-code 123" },
    });
    assert.equal(blocked.isError, true);
    assert.equal(executed.length, 0);

    const allowed = await conn.client.callTool({
      name: "kb_search_ontology",
      arguments: { query: "交易限额" },
    });
    assert.equal(allowed.isError, undefined);
    assert.equal(executed[0], 'kb search --ontology "交易限额"');

    const editErr = await conn.client.callTool({
      name: "kb_edit_document",
      arguments: { code: "DOC_1", oldString: "<p>a</p>", newString: "<p>b</p>" },
    });
    assert.equal(editErr.isError, true);
    const textBlock = (editErr.content as Array<{ type: string; text?: string }>)[0];
    assert.match(textBlock?.text ?? "", /string_not_found/);
    assert.match(textBlock?.text ?? "", /kb_read_document/);
  } finally {
    await conn.close();
  }
});
