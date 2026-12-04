import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { SEATS, guardSeat, hasRequiredSeats } from "../lib/seats.js";

test("a missing seat degrades instead of throwing", () => {
  const result = guardSeat(() => {
    throw new Error("seat not available: sidebar.panellist");
  });
  assert.equal(result.registered, false);
  assert.match(result.error, /sidebar.panellist/);
});

test("an available seat registers and reports success", () => {
  const result = guardSeat(() => {});
  assert.deepEqual(result, { registered: true });
});

test("the settings seat is the only required one", () => {
  assert.equal(hasRequiredSeats([SEATS.settings]), true);
  assert.equal(hasRequiredSeats([SEATS.panel, SEATS.main]), false);
  assert.equal(hasRequiredSeats([]), false);
  assert.equal(hasRequiredSeats(undefined), false);
});

test("the client bundle references every declared seat", async () => {
  const source = await readFile(join(import.meta.dirname, "..", "client.js"), "utf8");
  for (const seat of Object.values(SEATS)) {
    assert.equal(source.includes(`'${seat}'`), true, `client.js 缺少座位 ${seat}`);
  }
});

test("the client bundle guards the optional seats", async () => {
  const source = await readFile(join(import.meta.dirname, "..", "client.js"), "utf8");
  const guarded = source.split("try {").length - 1;
  assert.equal(guarded >= 2, true, "侧边栏与主区域座位应各自受 try/catch 保护");
});