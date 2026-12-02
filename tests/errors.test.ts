import assert from "node:assert/strict";
import test from "node:test";
import { AtomixCommandError, unwrapApiEnvelope, unwrapAtomixExecuteResponse } from "../src/errors.js";

test("unwrapAtomixExecuteResponse returns inner data when Atomix command succeeds", () => {
  const payload = {
    code: 200,
    success: true,
    data: {
      success: true,
      command: "ls",
      data: { outputContent: "TEAM_DOCS" },
    },
  };
  assert.deepEqual(unwrapAtomixExecuteResponse(payload, "kb ls"), payload.data);
});

test("unwrapAtomixExecuteResponse throws AtomixCommandError with recovery hint when HTTP 200 has data.success=false", () => {
  const payload = {
    code: 500,
    msg: "操作失败",
    data: {
      success: false,
      command: "edit",
      errorCode: "string_not_found",
      errorMessage: "old_string not found in document",
    },
  };

  assert.throws(
    () => unwrapAtomixExecuteResponse(payload, "kb edit ..."),
    (error: unknown) => {
      assert.ok(error instanceof AtomixCommandError);
      assert.equal(error.errorCode, "string_not_found");
      assert.match(error.message, /string_not_found/);
      assert.match(error.message, /kb_read_document/);
      return true;
    },
  );
});

test("unwrapAtomixExecuteResponse surfaces APP_TOOL_DISABLED hint", () => {
  const payload = {
    code: 500,
    msg: "tool disabled",
    data: {
      success: false,
      command: "write",
      errorCode: "APP_TOOL_DISABLED",
      errorMessage: "write disabled by app policy",
    },
  };

  assert.throws(
    () => unwrapAtomixExecuteResponse(payload, "kb write ..."),
    (error: unknown) => {
      assert.ok(error instanceof AtomixCommandError);
      assert.match(error.message, /APP_TOOL_DISABLED/);
      assert.match(error.message, /do not retry/i);
      return true;
    },
  );
});

test("unwrapApiEnvelope throws on top-level success=false", () => {
  assert.throws(
    () => unwrapApiEnvelope({ success: false, code: "403", msg: "forbidden" }, "KB upload"),
    /KB upload failed \[403\]: forbidden/,
  );
});

test("unwrapAtomixExecuteResponse preserves errorDetails and matches recovery hints by reason", () => {
  const payload = {
    code: 500,
    msg: "操作失败",
    data: {
      success: false,
      command: "edit",
      errorCode: "INVALID_ARGS",
      errorMessage: "multiple occurrences found",
      errorDetails: {
        reason: "string_not_unique",
        match_count: 3,
      },
    },
  };

  assert.throws(
    () => unwrapAtomixExecuteResponse(payload, "kb edit ..."),
    (error: unknown) => {
      assert.ok(error instanceof AtomixCommandError);
      assert.equal(error.errorCode, "INVALID_ARGS");
      assert.equal(error.reason, "string_not_unique");
      assert.match(error.message, /INVALID_ARGS\/string_not_unique/);
      assert.match(error.message, /"match_count":3/);
      assert.match(error.message, /replaceAll/);
      return true;
    },
  );
});

test("unwrapAtomixExecuteResponse surfaces document_not_editable recovery hint", () => {
  const payload = {
    code: 500,
    msg: "操作失败",
    data: {
      success: false,
      command: "edit",
      errorCode: "document_not_editable",
      errorMessage: "attachment cannot be edited",
    },
  };

  assert.throws(
    () => unwrapAtomixExecuteResponse(payload, "kb edit ..."),
    (error: unknown) => {
      assert.ok(error instanceof AtomixCommandError);
      assert.equal(error.errorCode, "document_not_editable");
      assert.match(error.message, /kb_read_document/);
      assert.match(error.message, /forEdit: true/);
      assert.match(error.message, /kb_write_document/);
      return true;
    },
  );
});
