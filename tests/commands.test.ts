import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDownloadLinkCommand,
  buildEditDocumentCommand,
  buildListPathCommand,
  buildListReposCommand,
  buildReadDocumentCommand,
  buildSearchCommand,
  buildSearchOntologyCommand,
  buildWriteDocumentCommand,
  quoteAtomixArg,
  validateRawCommandForMode,
} from "../src/commands.js";

/**
 * Mirrors com.torchv.infra.atomix.util.CommandLineTokenizer.tokenize
 */
function tokenizeLikeBackend(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let escaping = false;
  let hasToken = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (escaping) {
      current += ch;
      hasToken = true;
      escaping = false;
      continue;
    }
    if (ch === "\\") {
      escaping = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      hasToken = true;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch) && !inSingle && !inDouble) {
      if (hasToken) {
        tokens.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

test("quoteAtomixArg round-trips HTML, quotes, backslashes, and newlines through Atomix tokenizer", () => {
  const tricky = `<h1 class="title" data-x='a'>标题</h1>\n<p>路径 C:\\docs\\a\\b 和 "引用" 与 '单引号'</p>`;
  const cmd = `kb write --name repo/doc.md --content ${quoteAtomixArg(tricky)}`;
  const tokens = tokenizeLikeBackend(cmd);
  assert.deepEqual(tokens.slice(0, 5), ["kb", "write", "--name", "repo/doc.md", "--content"]);
  assert.equal(tokens[5], tricky);
});

test("buildListReposCommand and buildListPathCommand support pagination and long format", () => {
  assert.equal(
    buildListReposCommand({ pageNo: 2, pageSize: 10, long: true }),
    "kb ls --page_no 2 --page_size 10 -l",
  );
  assert.equal(
    buildListPathCommand({ repoCode: "TEAM_DOCS", pageNo: 1, pageSize: 50 }),
    "kb ls --repo-code TEAM_DOCS --page_no 1 --page_size 50",
  );
  assert.throws(() => buildListPathCommand({ path: "a/b", repoCode: "TEAM_DOCS" }), /exactly one/);
  assert.throws(() => buildListPathCommand({}), /exactly one/);
});

test("buildSearchCommand and buildSearchOntologyCommand enforce constraints", () => {
  assert.equal(
    buildSearchCommand({ query: "发布流程", mode: "hybrid", topk: 10 }, "DEFAULT_REPO"),
    'kb search --query "发布流程" --repo-code DEFAULT_REPO --mode hybrid --topk 10',
  );
  assert.equal(
    buildSearchOntologyCommand({ query: "交易限额", topk: 5 }),
    'kb search --ontology "交易限额" --topk 5',
  );
  assert.throws(() => buildSearchCommand({ query: "x", repo: "a", repoCode: "b" }), /mutually exclusive/);
  assert.throws(() => buildSearchCommand({ query: "x", docCode: "1", codes: ["2"] }), /mutually exclusive/);
  assert.throws(() => buildSearchCommand({ query: "x", topk: 51 }), /exceed 50/);
  assert.doesNotThrow(() => buildSearchCommand({ query: "x", path: "a".repeat(256), file: "b".repeat(256) }));
  assert.doesNotThrow(() => buildSearchCommand({ query: "x", path: `  ${"a".repeat(256)}  ` }));
  assert.throws(() => buildSearchCommand({ query: "x", path: "a".repeat(257) }), /`path` cannot exceed 256/);
  assert.throws(() => buildSearchCommand({ query: "x", file: "b".repeat(257) }), /`file` cannot exceed 256/);
  assert.throws(() => buildSearchCommand({ query: "x", file: "??9*.pdf" }), /\?.*wildcard/);
  assert.throws(() => buildSearchCommand({ query: "x", file: "a*b*c.pdf" }), /multi-star/);
  assert.throws(() => buildSearchCommand({ query: "x", file: "report.*" }), /extension/);
  assert.doesNotThrow(() => buildSearchCommand({ query: "x", file: "*合同*.pdf" }));
});

test("buildReadDocumentCommand validates slice exclusivity", () => {
  assert.throws(
    () => buildReadDocumentCommand({ code: "DOC1", range: "1:10", head: 5 }),
    /mutually exclusive/,
  );
  assert.throws(
    () => buildReadDocumentCommand({ code: "DOC1", head: 5, tail: 5 }),
    /mutually exclusive/,
  );
});

test("buildEditDocumentCommand builds exact string replacement command and validates inputs", () => {
  const cmd = buildEditDocumentCommand({
    code: "2031630406710923264",
    oldString: "<h2>草稿</h2>",
    newString: "<h2>定稿</h2>",
    replaceAll: false,
  });
  const tokens = tokenizeLikeBackend(cmd);
  assert.deepEqual(tokens, [
    "kb",
    "edit",
    "--code",
    "2031630406710923264",
    "--old-string",
    "<h2>草稿</h2>",
    "--new-string",
    "<h2>定稿</h2>",
    "--replace-all",
    "false",
  ]);

  assert.throws(
    () => buildEditDocumentCommand({ code: "1", name: "a/b", oldString: "a", newString: "b" }),
    /exactly one/,
  );
  assert.throws(() => buildEditDocumentCommand({ code: "1", oldString: "", newString: "b" }), /non-empty/);
  assert.throws(() => buildEditDocumentCommand({ code: "1", oldString: "same", newString: "same" }), /identical/);

  const deleteSnippetCmd = buildEditDocumentCommand({
    code: "DOC_DEL",
    oldString: "<p>remove</p>",
    newString: "",
  });
  assert.deepEqual(tokenizeLikeBackend(deleteSnippetCmd), [
    "kb",
    "edit",
    "--code",
    "DOC_DEL",
    "--old-string",
    "<p>remove</p>",
    "--new-string",
    "",
  ]);
});

test("buildWriteDocumentCommand, buildReadDocumentCommand, and buildDownloadLinkCommand", () => {
  assert.equal(
    buildDownloadLinkCommand({ code: "DOC_1", extractIs: false }),
    "kb download_link --code DOC_1 --extract-is false",
  );
  assert.equal(buildDownloadLinkCommand({ code: "DOC_1" }), "kb download_link --code DOC_1");
  assert.equal(
    buildReadDocumentCommand({ code: "DOC_1", forEdit: true, lineNumbers: true }),
    "kb cat --code DOC_1 -n --for-edit",
  );
  assert.throws(() => buildReadDocumentCommand({}), /exactly one/);
  assert.throws(() => buildWriteDocumentCommand({ repoCode: "R1", html: "<p>hi</p>" }), /together/);
  assert.throws(
    () => buildWriteDocumentCommand({ name: "r/a.md", repoCode: "R1", path: "a.md", html: "<p>hi</p>" }),
    /either/,
  );
});

test("validateRawCommandForMode enforces strict subcommand allowlists per KB_MODE", () => {
  assert.equal(validateRawCommandForMode("  kb ls  ", "readonly"), "kb ls");
  assert.equal(validateRawCommandForMode('kb search --ontology "交易限额"', "readonly"), 'kb search --ontology "交易限额"');
  assert.equal(validateRawCommandForMode("kb help", "readonly"), "kb help");

  assert.throws(() => validateRawCommandForMode("kb write --name a/b --content '<p>x</p>'", "readonly"), /not permitted/);
  assert.throws(() => validateRawCommandForMode("kb edit --code 1 --old-string a --new-string b", "readonly"), /not permitted/);
  assert.throws(() => validateRawCommandForMode("kb rm --doc-code 1", "write"), /not permitted/);
  assert.throws(() => validateRawCommandForMode("kb mv --doc-code 1 --to a/b", "write"), /not permitted/);

  assert.equal(validateRawCommandForMode("kb edit --code 1 --old-string a --new-string b", "write"), "kb edit --code 1 --old-string a --new-string b");
  assert.equal(validateRawCommandForMode("kb rm --doc-code 1", "admin"), "kb rm --doc-code 1");
  assert.throws(() => validateRawCommandForMode("ls -la", "admin"), /starting with "kb/);
});
