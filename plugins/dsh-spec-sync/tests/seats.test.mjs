import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { OPTIONAL_SEATS, SEATS } from "../lib/seats.js";

async function clientSource() {
  return readFile(join(import.meta.dirname, "..", "client.js"), "utf8");
}

test("the settings seat is the only seat", () => {
  assert.equal(SEATS.settings, "settings.section");
  assert.deepEqual(OPTIONAL_SEATS, []);
});

test("the browser bundle references every declared seat", async () => {
  const source = await clientSource();
  for (const seat of Object.values(SEATS)) {
    assert.equal(source.includes(`'${seat}'`), true, `client.js 缺少座位 ${seat}`);
  }
});

test("the browser bundle registers seats through the degrading guard", async () => {
  const source = await clientSource();
  assert.equal(source.includes("function seatGuard("), true, "缺少运行时座位守卫");
  assert.equal(source.includes("console.warn"), true, "降级时必须留下告警");
  assert.equal(source.includes("degradedSeats.push"), true, "降级必须被记录");
  // The only bare inject call must be the one inside seatGuard; every seat
  // registration goes through the guard.
  const injectCalls = source.split("slots.inject(").length - 1;
  const guardedCalls = source.split("seatGuard(ctx.slots,").length - 1;
  assert.equal(injectCalls, 1, "守卫之外不得直接 inject 座位");
  assert.equal(guardedCalls, Object.keys(SEATS).length, "每个座位都要经 seatGuard 注册");
});

test("the page surfaces which seats degraded", async () => {
  const source = await clientSource();
  assert.equal(source.includes("已降级"), true, "页面需要显示降级提示");
});

test("the client contributes only the settings section", async () => {
  const source = await clientSource();
  assert.equal(source.includes("sidebar.panellist"), false, "不应再注册侧栏入口");
  assert.equal(source.includes("name: 'main'"), false, "不应再注册主区域面板");
});