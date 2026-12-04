#!/usr/bin/env node
/** CLI entry: the same syncProject the tool and the console use. */

import { dataDirOf, readConfig, resolveCredentials, syncProject } from "../io.js";
import { findProject, normalizeConfig } from "../lib/config.js";

const USAGE = `用法: dsh-spec-sync [选项]

  --project <name>   只同步指定项目（默认：全部启用项目）
  --ref <ref>        覆盖分支
  --apply            真正写入知识库（默认只读试运行）
  --json             输出结构化结果
  --help             显示本帮助

凭据顺序：$DSH_HOME/dsh-spec-sync/credentials.json → 环境变量 → 宿主凭据服务。
`;

function parseArgs(argv) {
  const options = { apply: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--apply") options.apply = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--project") options.project = argv[++index];
    else if (arg === "--ref") options.ref = argv[++index];
    else if (arg.startsWith("--")) throw new Error(`未知选项：${arg}`);
  }
  return options;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const dataDir = dataDirOf();
  const loaded = await readConfig(dataDir);
  if (!loaded.ok) {
    process.stderr.write(`配置不可用：${loaded.errors.join("；")}\n`);
    return 2;
  }

  const config = loaded.value;
  let targets;
  if (options.project) {
    const project = findProject(config, options.project);
    if (!project) {
      process.stderr.write(`未知项目：${options.project}\n`);
      return 2;
    }
    targets = [project];
  } else {
    targets = normalizeConfig({ projects: config.projects.filter((item) => item.enabled !== false) }).value.projects;
  }
  if (options.ref) targets = targets.map((project) => ({ ...project, ref: options.ref }));

  let credentials;
  try {
    credentials = await resolveCredentials({ dataDir });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }

  const results = [];
  let failed = false;
  for (const project of targets) {
    try {
      results.push(await syncProject({ project, apply: options.apply, credentials, dataDir }));
    } catch (error) {
      failed = true;
      results.push({ project: project.name, error: error instanceof Error ? error.message : String(error) });
    }
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  } else {
    for (const result of results) {
      process.stdout.write(result.error ? `${result.project}: ${result.error}\n` : `${result.summary}\n`);
    }
  }
  return failed ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);