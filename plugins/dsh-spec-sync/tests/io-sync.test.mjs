import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sha256Hex, syncProject } from "../io.js";

async function tempDir() {
  return mkdtemp(join(tmpdir(), "spec-sync-run-"));
}

function jsonResponse(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
  };
}

const project = {
  name: "skills-market",
  gitlab: "bmc/skills-market",
  kbId: 30,
  ref: "master",
  include: ["openspec/specs/**"],
  exclude: [],
  enabled: true,
};

const files = {
  "openspec/specs/a/spec.md": "# a\n",
  "openspec/specs/b/spec.md": "# b\n",
  "openspec/specs/c/spec.md": "# c\n",
  "openspec/changes/x/proposal.md": "# change\n",
  "docs/readme.md": "# docs\n",
};

/** Fake GitLab + Context0 behind one fetch router. */
function makeFetch({ serverHashes, freeze = false }) {
  const docs = new Map(Object.entries(serverHashes ?? {}));
  const uploads = [];

  const fetchImpl = async (url, init = {}) => {
    if (url.includes("/repository/tree")) {
      return jsonResponse(
        Object.keys(files).map((path) => ({ type: "blob", path })),
      );
    }
    if (url.includes("/repository/files/")) {
      const path = decodeURIComponent(url.match(/files\/([^/]+?)\/raw/)[1]);
      const body = files[path];
      if (body === undefined) return jsonResponse({ message: "404 File Not Found" }, { status: 404 });
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({}),
        arrayBuffer: async () => new TextEncoder().encode(body).buffer,
      };
    }
    if (url.includes("/documents/upload")) {
      const form = init.body;
      const externalId = form.get("external_id");
      const blob = form.get("file");
      uploads.push({ externalId, folderPath: form.get("folder_path"), title: form.get("title") });
      if (!freeze) docs.set(externalId, sha256Hex(new Uint8Array(await blob.arrayBuffer())));
      return jsonResponse({ code: 0, data: { external_id: externalId } });
    }
    if (url.includes("/documents")) {
      return jsonResponse({
        code: 0,
        data: {
          content: [...docs].map(([externalId, contentHash]) => ({
            external_id: externalId,
            content_hash: contentHash,
          })),
          total_pages: 1,
        },
      });
    }
    throw new Error(`unexpected url ${url}`);
  };

  return { fetchImpl, uploads, docs };
}

const credentials = { gitlabToken: "t", context0Key: "k", endpoint: "http://kb:8080" };

test("a dry run reads everything but uploads nothing", async () => {
  const dataDir = await tempDir();
  const { fetchImpl, uploads } = makeFetch({ serverHashes: {} });

  const result = await syncProject({ project, apply: false, credentials, fetchImpl, dataDir });

  assert.equal(uploads.length, 0);
  assert.equal(result.mode, "dry-run");
  assert.equal(result.plan.unchanged.length, 0);
  // only the three in-scope spec files are scanned
  assert.equal(result.plan.add.length, 3);
  assert.equal(result.plan.remoteOnly.length, 0);
});

test("applying uploads exactly the add and update set", async () => {
  const dataDir = await tempDir();
  const staleHash = sha256Hex(new TextEncoder().encode("old content"));
  const { fetchImpl, uploads } = makeFetch({
    serverHashes: {
      "openspec/specs/a/spec.md": sha256Hex(new TextEncoder().encode(files["openspec/specs/a/spec.md"])),
      "openspec/specs/b/spec.md": staleHash,
      "openspec/specs/gone/spec.md": "deadbeef",
      "docs/readme.md": "unrelated",
    },
  });

  const result = await syncProject({ project, apply: true, credentials, fetchImpl, dataDir });

  const uploaded = uploads.map((item) => item.externalId).sort();
  assert.deepEqual(uploaded, ["openspec/specs/b/spec.md", "openspec/specs/c/spec.md"]);
  assert.equal(result.plan.unchanged.length, 1);
  assert.equal(result.plan.update.length, 1);
  assert.equal(result.plan.add.length, 1);
  assert.deepEqual(result.plan.remoteOnly.map((item) => item.externalId), ["openspec/specs/gone/spec.md"]);
  assert.equal(result.failed.length, 0);
});

test("upload folder and title follow the repository path", async () => {
  const dataDir = await tempDir();
  const { fetchImpl, uploads } = makeFetch({ serverHashes: {} });
  await syncProject({ project, apply: true, credentials, fetchImpl, dataDir });

  const entry = uploads.find((item) => item.externalId === "openspec/specs/a/spec.md");
  assert.equal(entry.folderPath, "openspec/specs/a");
  assert.equal(entry.title, "spec");
});

test("out-of-scope documents never become remoteOnly candidates", async () => {
  const dataDir = await tempDir();
  const { fetchImpl } = makeFetch({
    serverHashes: { "docs/readme.md": "aaa", "openspec/changes/x/proposal.md": "bbb" },
  });

  const result = await syncProject({ project, apply: false, credentials, fetchImpl, dataDir });
  assert.equal(result.plan.remoteOnly.length, 0);
});

test("a read-back mismatch stops the run instead of looping uploads", async () => {
  const dataDir = await tempDir();
  const staleHash = sha256Hex(new TextEncoder().encode("always stale"));
  const { fetchImpl } = makeFetch({ serverHashes: { "openspec/specs/a/spec.md": staleHash }, freeze: true });

  await assert.rejects(
    () => syncProject({ project, apply: true, credentials, fetchImpl, dataDir }),
    (error) => error.code === "hash-mismatch" && /哈希口径不匹配/.test(error.message),
  );
});

test("a single unreadable file is collected, not thrown", async () => {
  const dataDir = await tempDir();
  const { fetchImpl } = makeFetch({ serverHashes: {} });
  const broken = async (url, init) => {
    if (url.includes("files%2Fopenspec%2Fspecs%2Fb%2Fspec.md") || url.includes("files/openspec%2Fspecs%2Fb%2Fspec.md")) {
      return jsonResponse({ message: "boom" }, { status: 404 });
    }
    return fetchImpl(url, init);
  };

  const result = await syncProject({ project, apply: false, credentials, fetchImpl: broken, dataDir });
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].path, "openspec/specs/b/spec.md");
  assert.equal(result.plan.add.length, 2);
});
test("progress is reported during scan and upload", async () => {
  const dataDir = await tempDir();
  const { fetchImpl } = makeFetch({ serverHashes: {} });
  const events = [];

  await syncProject({
    project,
    apply: true,
    credentials,
    fetchImpl,
    dataDir,
    onProgress: (event) => events.push(event),
  });

  const scan = events.filter((event) => event.phase === "scan");
  const upload = events.filter((event) => event.phase === "upload");
  assert.equal(scan.length > 0, true);
  assert.equal(scan.at(-1).processed, scan.at(-1).total);
  assert.equal(scan.at(-1).total, 3);
  assert.equal(upload.at(-1).processed, upload.at(-1).total);
});

test("a broken progress consumer cannot fail the run", async () => {
  const dataDir = await tempDir();
  const { fetchImpl } = makeFetch({ serverHashes: {} });

  const result = await syncProject({
    project,
    apply: false,
    credentials,
    fetchImpl,
    dataDir,
    onProgress: () => {
      throw new Error("consumer bug");
    },
  });

  assert.equal(result.plan.add.length, 3);
  assert.equal(result.failed.length, 0);
});

test("a full GitLab URL routes tree and raw requests to that host's API root", async () => {
  const dataDir = await tempDir();
  const { fetchImpl } = makeFetch({ serverHashes: {} });
  const seenUrls = [];
  const spyFetch = async (url, init) => {
    seenUrls.push(url);
    return fetchImpl(url, init);
  };

  const selfHosted = {
    ...project,
    name: "bmc_skills_market",
    gitlab: "http://git.domob-inc.cn/bmc/skills/bmc_skills_market.git",
  };
  await syncProject({ project: selfHosted, apply: false, credentials, fetchImpl: spyFetch, dataDir });

  const gitlabUrls = seenUrls.filter((url) => url.includes("/repository/"));
  assert.ok(gitlabUrls.length > 0);
  for (const url of gitlabUrls) {
    assert.equal(
      url.startsWith("http://git.domob-inc.cn/api/v4/projects/bmc%2Fskills%2Fbmc_skills_market/repository/"),
      true,
      `unexpected GitLab URL: ${url}`,
    );
  }
});
