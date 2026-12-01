import assert from "node:assert/strict";
import { test } from "node:test";

import { ApiError, createSettingsApi } from "../lib/api.js";

/** A settings API over an in-memory preset, mirroring the real store's semantics. */
function harness(initial = {}) {
  let preset = { ...initial };
  const api = createSettingsApi({
    loadPreset: () => ({ ...preset }),
    savePreset: (patch) => {
      for (const [field, value] of Object.entries(patch)) {
        if (value === "") delete preset[field];
        else preset[field] = value;
      }
      return { ...preset };
    },
    clearPreset: () => {
      const existed = Object.keys(preset).length > 0;
      preset = {};
      return existed;
    },
    presetPath: () => "/tmp/preset.json",
    listRoutes: async () => [{ provider: "blueai", model: "m1" }],
  });
  return { api, read: () => preset };
}

test("get 返回预设、文件路径与可选路由", async () => {
  const { api } = harness({ analyst1: "blueai/m1", reviewer: "blueai/m3" });
  const value = await api.get();
  assert.deepEqual(value.preset, { analyst1: "blueai/m1", reviewer: "blueai/m3" });
  assert.equal(value.path, "/tmp/preset.json");
  assert.deepEqual(value.routes, [{ provider: "blueai", model: "m1" }]);
});

test("set 合并字段，空串表示清除该角色", async () => {
  const { api, read } = harness({ analyst1: "blueai/m1", analyst2: "blueai/m2" });
  const value = await api.set({ patch: { analyst2: "", reviewer: "blueai/m3:high" } });
  assert.deepEqual(read(), { analyst1: "blueai/m1", reviewer: "blueai/m3:high" });
  assert.deepEqual(value.preset, { analyst1: "blueai/m1", reviewer: "blueai/m3:high" });
});

test("set 拒绝非对象 patch", async () => {
  const { api, read } = harness({ analyst1: "blueai/m1" });
  for (const patch of [undefined, null, "x", [], 3]) {
    await assert.rejects(() => api.set({ patch }), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 400);
      return true;
    });
  }
  assert.deepEqual(read(), { analyst1: "blueai/m1" });
});

test("存储层拒绝非法值时映射为 ApiError 400 并保留原因", async () => {
  const api = createSettingsApi({
    loadPreset: () => ({}),
    savePreset: () => {
      throw new Error("analyst1 不是合法的 provider/model[:effort]：bad");
    },
    clearPreset: () => false,
    presetPath: () => "/tmp/preset.json",
    listRoutes: async () => [],
  });
  await assert.rejects(() => api.set({ patch: { analyst1: "bad" } }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 400);
    assert.match(error.message, /不是合法的 provider\/model/);
    return true;
  });
});

test("clear 报告是否删除并回读空预设", async () => {
  const { api, read } = harness({ analyst1: "blueai/m1" });
  const value = await api.clear();
  assert.equal(value.cleared, true);
  assert.deepEqual(value.preset, {});
  assert.deepEqual(read(), {});
  assert.equal((await api.clear()).cleared, false);
});