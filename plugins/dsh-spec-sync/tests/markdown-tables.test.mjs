import test from "node:test";
import assert from "node:assert/strict";

import { splitMarkdownTables } from "../lib/markdown-tables.js";

const tableLines = (markdown) => markdown.split("\n").filter((line) => line.trim().startsWith("|"));

test("small tables pass through unchanged", () => {
  const source = "# T\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n";
  assert.equal(splitMarkdownTables(source), source.trimEnd() + (source.endsWith("\n") ? "\n" : ""));
  assert.equal(tableLines(source).length, 3);
});

test("long tables split into parts that each repeat the header", () => {
  const header = "| 名称 | 说明 |";
  const rows = Array.from({ length: 20 }, (_value, index) => `| r${index} | v${index} |`);
  const source = ["# T", "", header, "| --- | --- |", ...rows, "", "after"].join("\n");

  const output = splitMarkdownTables(source);
  const parts = output.split("\n\n").filter((block) => block.trim().startsWith("|"));
  assert.equal(parts.length, 3, "20 data rows over 8-row chunks should produce 3 tables");
  for (const part of parts) {
    const lines = part.split("\n");
    assert.equal(lines[0], header, "every part repeats the header");
    assert.equal(lines[1], "| --- | --- |");
    // header + separator + at most 8 data rows = 9 Feishu rows plus the separator line.
    assert.ok(lines.length <= 10, `part has ${lines.length} lines, expected at most 10`);
  }
  assert.equal(output.includes("after"), true);
  // Every data row survives exactly once.
  for (const index of [0, 7, 8, 19]) assert.equal(output.includes(`| r${index} | v${index} |`), true);
});

test("wide tables are split by columns", () => {
  const header = `| ${Array.from({ length: 12 }, (_value, index) => `h${index}`).join(" | ")} |`;
  const row = `| ${Array.from({ length: 12 }, (_value, index) => `v${index}`).join(" | ")} |`;
  const separator = `| ${Array.from({ length: 12 }, () => "---").join(" | ")} |`;
  const source = [header, separator, row].join("\n");

  const output = splitMarkdownTables(source);
  const parts = output.split("\n\n").filter((block) => block.trim().startsWith("|"));
  assert.equal(parts.length, 2, "12 columns should split into 9 + 3");
  for (const part of parts) {
    const cells = part.split("\n")[0].split("|").filter((cell) => cell.trim() !== "");
    assert.ok(cells.length <= 9, `part has ${cells.length} columns`);
  }
  assert.equal(output.includes("h0"), true);
  assert.equal(output.includes("h11"), true);
});

test("tables inside fenced code blocks are left untouched", () => {
  const header = "| a | b |";
  const rows = Array.from({ length: 15 }, (_value, index) => `| r${index} | v${index} |`);
  const source = ["```md", header, "| --- | --- |", ...rows, "```"].join("\n");
  assert.equal(splitMarkdownTables(source), source);
});

test("a trailing table without a final newline still splits", () => {
  const rows = Array.from({ length: 12 }, (_value, index) => `| ${index} | x |`);
  const source = ["| n | v |", "| --- | --- |", ...rows].join("\n");
  const output = splitMarkdownTables(source);
  assert.equal(output.split("\n\n").filter((block) => block.trim().startsWith("|")).length, 2);
});
