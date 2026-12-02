import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig, normalizeExecuteUrl } from "../src/config.js";

test("normalizeExecuteUrl appends /kb/atomix/execute for site origin URLs", () => {
  assert.equal(normalizeExecuteUrl("https://bot.torchv.com"), "https://bot.torchv.com/kb/atomix/execute");
  assert.equal(normalizeExecuteUrl("https://bot.torchv.com/"), "https://bot.torchv.com/kb/atomix/execute");
  assert.equal(
    normalizeExecuteUrl("https://bot.torchv.com/kb/atomix/execute"),
    "https://bot.torchv.com/kb/atomix/execute",
  );
});

test("loadConfig injects scope and app context headers without overriding explicit KB_EXTRA_HEADERS_JSON", () => {
  const config = loadConfig({
    KB_EXECUTE_URL: "https://bot.torchv.com",
    KB_TOKEN: "tk-123456",
    KB_MODE: "write",
    KB_ATOMIX_SCOPE_ID: "scope-from-env",
    KB_APP_ID: "app-1",
    KB_THREAD_ID: "thread-2",
    KB_TASK_ID: "task-3",
    KB_EXTRA_HEADERS_JSON: JSON.stringify({
      "x-atomix-scope-id": "scope-from-extra",
      "X-Custom": "hello",
    }),
  });

  assert.equal(config.mode, "write");
  assert.equal(config.extraHeaders["x-atomix-scope-id"], "scope-from-extra");
  assert.equal(config.extraHeaders["X-Atomix-Scope-Id"], undefined);
  assert.equal(config.extraHeaders["appId"], "app-1");
  assert.equal(config.extraHeaders["threadId"], "thread-2");
  assert.equal(config.extraHeaders["taskId"], "task-3");
  assert.equal(config.extraHeaders["X-Custom"], "hello");
});
