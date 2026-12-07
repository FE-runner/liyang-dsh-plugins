import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  clearCredential,
  readCredentials,
  readCtxdb0Endpoint,
  resolveCredentials,
  writeCredentials,
} from "../io.js";

async function tempDir() {
  return mkdtemp(join(tmpdir(), "spec-sync-cred-"));
}

test("the credential file wins over environment and host", async () => {
  const dataDir = await tempDir();
  await writeCredentials({ dataDir, gitlabToken: "file-token", context0Key: "file-key", endpoint: "http://file" });

  const resolved = await resolveCredentials({
    dataDir,
    env: { SPEC_SYNC_GITLAB_TOKEN: "env-token", SPEC_SYNC_CONTEXT0_KEY: "env-key" },
    hostLookup: async () => ({ gitlabToken: "host-token", context0Key: "host-key", endpoint: "http://host" }),
  });

  assert.equal(resolved.gitlabToken, "file-token");
  assert.equal(resolved.context0Key, "file-key");
  assert.equal(resolved.endpoint, "http://file");
  assert.equal(resolved.source, "file");
});

test("environment is used when the file has nothing", async () => {
  const dataDir = await tempDir();
  const resolved = await resolveCredentials({
    dataDir,
    env: { SPEC_SYNC_GITLAB_TOKEN: "env-token", SPEC_SYNC_CONTEXT0_KEY: "env-key", SPEC_SYNC_CONTEXT0_ENDPOINT: "http://env" },
    hostLookup: async () => ({ gitlabToken: "host-token" }),
  });

  assert.equal(resolved.gitlabToken, "env-token");
  assert.equal(resolved.endpoint, "http://env");
  assert.equal(resolved.source, "env");
});

test("the host service fills the gaps last", async () => {
  const dataDir = await tempDir();
  const resolved = await resolveCredentials({
    dataDir,
    env: { SPEC_SYNC_CONTEXT0_KEY: "env-key", SPEC_SYNC_CONTEXT0_ENDPOINT: "http://env" },
    hostLookup: async () => ({ gitlabToken: "host-token" }),
  });

  assert.equal(resolved.gitlabToken, "host-token");
  assert.equal(resolved.context0Key, "env-key");
  assert.equal(resolved.source, "mixed");
});

test("missing credentials fail fast with an explicit code", async () => {
  const dataDir = await tempDir();
  await assert.rejects(
    () => resolveCredentials({ dataDir, env: {} }),
    (error) => error.code === "no-credentials" && /未配置凭据/.test(error.message),
  );
});

test("the credential file is written with mode 0600", async () => {
  const dataDir = await tempDir();
  await writeCredentials({ dataDir, gitlabToken: "t", context0Key: "k", endpoint: "http://x" });
  const info = await stat(join(dataDir, "credentials.json"));
  assert.equal(info.mode & 0o777, 0o600);
});

test("an empty value keeps the stored credential", async () => {
  const dataDir = await tempDir();
  await writeCredentials({ dataDir, gitlabToken: "t", context0Key: "k", endpoint: "http://x" });
  await writeCredentials({ dataDir, gitlabToken: "", context0Key: "", endpoint: "" });

  const stored = await readCredentials(dataDir);
  assert.equal(stored.gitlabToken, "t");
  assert.equal(stored.context0Key, "k");
  assert.equal(stored.endpoint, "http://x");
});

test("clearing one credential leaves the other intact", async () => {
  const dataDir = await tempDir();
  await writeCredentials({ dataDir, gitlabToken: "t", context0Key: "k", endpoint: "http://x" });
  await clearCredential("gitlab", { dataDir });

  const stored = await readCredentials(dataDir);
  assert.equal(stored.gitlabToken, undefined);
  assert.equal(stored.context0Key, "k");
});

test("ctxdb0 config supplies the default endpoint when none is saved", async () => {
  const dir = await tempDir();
  const cfgPath = join(dir, "config.json");
  await writeFile(
    cfgPath,
    JSON.stringify({
      active_profile: "dsh-desktop",
      profiles: { "dsh-desktop": { endpoint: "http://ctx0.example:8080/" } },
    }),
  );

  assert.equal(await readCtxdb0Endpoint(cfgPath), "http://ctx0.example:8080");

  const resolved = await resolveCredentials({
    dataDir: dir,
    env: { SPEC_SYNC_GITLAB_TOKEN: "t", SPEC_SYNC_CONTEXT0_KEY: "k" },
    fallbackEndpoint: () => readCtxdb0Endpoint(cfgPath),
  });
  assert.equal(resolved.endpoint, "http://ctx0.example:8080");
});