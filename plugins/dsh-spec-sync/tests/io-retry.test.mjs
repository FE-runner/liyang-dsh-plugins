import test from "node:test";
import assert from "node:assert/strict";

import { mapLimit, requestWithRetry, SyncError } from "../io.js";

const noSleep = async () => {};

function response(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
  };
}

test("mapLimit never exceeds the configured concurrency", async () => {
  let inFlight = 0;
  let peak = 0;
  const items = Array.from({ length: 12 }, (_value, index) => index);

  const results = await mapLimit(items, 4, async (item) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight -= 1;
    return item * 2;
  });

  assert.equal(peak <= 4, true, `peak was ${peak}`);
  assert.deepEqual(results, items.map((item) => item * 2));
});

test("mapLimit keeps input order regardless of completion order", async () => {
  const results = await mapLimit([30, 10, 20], 3, async (item) => {
    await new Promise((resolve) => setTimeout(resolve, item));
    return item;
  });
  assert.deepEqual(results, [30, 10, 20]);
});

test("a rate-limited request is retried and then succeeds", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return response({ message: "rate limited" }, { status: 429 });
    return response({ ok: true });
  };

  const result = await requestWithRetry({
    fetchImpl,
    url: "http://x",
    init: {},
    sleep: noSleep,
  });

  assert.equal(calls, 2);
  assert.equal(result.ok, true);
});

test("a persistent 5xx gives up after the attempt budget", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return response({ message: "boom" }, { status: 503 });
  };

  await assert.rejects(
    () => requestWithRetry({ fetchImpl, url: "http://x", init: {}, attempts: 3, sleep: noSleep }),
    (error) => error instanceof SyncError && error.status === 503,
  );
  assert.equal(calls, 3);
});

test("a 4xx other than 429 is not retried", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return response({ message: "unauthorized" }, { status: 401 });
  };

  await assert.rejects(
    () => requestWithRetry({ fetchImpl, url: "http://x", init: {}, sleep: noSleep }),
    /HTTP 401/,
  );
  assert.equal(calls, 1);
});
test("a deterministic connection reset is not retried and is marked payload-rejected", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    const error = new TypeError("fetch failed");
    error.cause = { code: "ECONNRESET" };
    throw error;
  };

  await assert.rejects(
    () => requestWithRetry({ fetchImpl, url: "http://x", init: {}, attempts: 3, sleep: noSleep }),
    (error) => error instanceof SyncError && error.code === "payload-rejected" && /ECONNRESET/.test(error.message),
  );
  assert.equal(calls, 1, "the same body would be rejected again, so no retry");
});

test("other network failures keep the cause code and stay retryable", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    const error = new TypeError("fetch failed");
    error.cause = { code: "ETIMEDOUT" };
    throw error;
  };

  await assert.rejects(
    () => requestWithRetry({ fetchImpl, url: "http://x", init: {}, attempts: 3, sleep: noSleep }),
    (error) => error instanceof SyncError && error.code === "network" && /ETIMEDOUT/.test(error.message),
  );
  assert.equal(calls, 3);
});
