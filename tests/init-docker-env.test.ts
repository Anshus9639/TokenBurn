import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const repoRoot = process.cwd();
const scriptPath = path.join(repoRoot, "scripts", "init-docker-env.mjs");
const templatePath = path.join(repoRoot, ".env.docker.example");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "tokenburn-init-"));
}

function runInit(args: string[], nodeEnv: "development" | "production" | "test", cwd: string) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    env: { ...process.env, NODE_ENV: nodeEnv },
    encoding: "utf8",
  });
}

function readEnv(file: string) {
  const text = fs.readFileSync(file, "utf8");
  return (key: string) => text.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1];
}

test("init:docker refuses --demo when NODE_ENV=production", () => {
  const dir = makeTempDir();
  try {
    fs.copyFileSync(templatePath, path.join(dir, ".env.docker.example"));
    const result = runInit(["--demo"], "production", dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /refusing to run with NODE_ENV=production/);
    assert.equal(fs.existsSync(path.join(dir, ".env")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("init:docker refuses a non-demo run in production without the override", () => {
  const dir = makeTempDir();
  try {
    fs.copyFileSync(templatePath, path.join(dir, ".env.docker.example"));
    const result = runInit([], "production", dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--allow-production/);
    assert.equal(fs.existsSync(path.join(dir, ".env")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("init:docker --demo works in development and enables the mock provider", () => {
  const dir = makeTempDir();
  try {
    fs.copyFileSync(templatePath, path.join(dir, ".env.docker.example"));
    const result = runInit(["--demo"], "development", dir);
    assert.equal(result.status, 0, result.stderr);
    const env = readEnv(path.join(dir, ".env"));
    assert.equal(env("TOKENBURN_MOCK_PROVIDER"), "true");
    assert.equal(env("TOKENBURN_BASE_URL"), "http://localhost:3000");
    assert.equal(env("POSTGRES_PASSWORD")?.length, 48);
    assert.equal(env("AUTH_SECRET")?.length, 64);
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(path.join(dir, ".env")).mode & 0o777, 0o600);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("init:docker without --demo disables the mock provider", () => {
  const dir = makeTempDir();
  try {
    fs.copyFileSync(templatePath, path.join(dir, ".env.docker.example"));
    const result = runInit([], "development", dir);
    assert.equal(result.status, 0, result.stderr);
    const env = readEnv(path.join(dir, ".env"));
    assert.equal(env("TOKENBURN_MOCK_PROVIDER"), "false");
    assert.notEqual(env("TOKENBURN_BASE_URL"), "http://localhost:3000");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("init:docker --allow-production --demo is explicit and warns", () => {
  const dir = makeTempDir();
  try {
    fs.copyFileSync(templatePath, path.join(dir, ".env.docker.example"));
    const result = runInit(["--allow-production", "--demo"], "production", dir);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /WARNING: --allow-production with --demo/);
    const env = readEnv(path.join(dir, ".env"));
    assert.equal(env("TOKENBURN_MOCK_PROVIDER"), "true");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
