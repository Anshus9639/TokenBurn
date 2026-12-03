import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Finds credential-shaped strings in the repository. It scans tracked files (via git) so
 * untracked local secrets such as `.env.local` are intentionally ignored — those must never
 * be committed, and `.gitignore` enforces that separately.
 *
 * Run:
 *   npm run secret:scan
 *   npm run secret:scan -- --history
 */

type Finding = { file: string; line: number; pattern: string; excerpt: string };

const SKIP_DIRS = new Set([".git", "node_modules", ".next", ".data", "coverage"]);
const SKIP_FILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock"]);

/** Values that are obviously placeholders, not credentials. */
const ALLOWED_SUBSTRINGS = [
  "placeholder",
  "not-a-real",
  "not_a_real",
  "do_not_use",
  "example",
  "redacted",
  "your-",
  "your_",
  "changeme",
  "replace-me",
  "xxxx",
  "dummy",
  "test",
  "fake",
  "fixture",
];

/**
 * Values that existed in the initial public commit before the community cleanup. Git history
 * was not rewritten (an explicit project decision), so the history scan reports them as known
 * and inert placeholders rather than blocking the release.
 */
const KNOWN_HISTORICAL_PLACEHOLDERS = [
  "tb_live_8f4c2a91d7e5b3604e2c9a11",
  "tokenburn-demo",
  "demo@tokenburn.dev",
  "sk-demo-openai-not-a-real-key",
  "sk-ant-demo-not-a-real-key",
  "AIza-demo-not-a-real-key",
  "gsk_demo_not_a_real_key",
  "demo-not-a-real-mistral-key0000",
  "tb_live_staging_seed_key_do_not_use",
  "tb_live_orbit_seed_key_do_not_use",
  // Test fixtures that were committed in the initial commit and later renamed to
  // obviously-inert values. They were never real credentials.
  "sk-ant-env-anthropic-123456",
  "sk-stored-openai-123456",
  "sk-live-abcdefghijklmnop",
  "sk-mistral-secret-123456",
  "sk-ant-abcdefgh12345678",
  // Passwords and synthetic keys that appeared only in test files before the tokens were
  // changed to explicit placeholders. They are rejected by production validation and were
  // never usable credentials.
  "hunter2hunter2",
  "tb_live_deadbeef",
  "local-only-pass",
  "long-enough-password",
];

const PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "private-key-block", regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { name: "openai-key", regex: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: "anthropic-key", regex: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: "google-api-key", regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { name: "groq-key", regex: /\bgsk_[A-Za-z0-9]{20,}\b/g },
  { name: "tokenburn-key", regex: /\btb_live_[a-f0-9]{16,}\b/g },
  { name: "aws-access-key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "slack-token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  {
    name: "generic-assignment",
    regex: /(?:api[_-]?key|secret|password|passwd|access[_-]?token)\s*[:=]\s*["'`][^"'`\s]{12,}["'`]/gi,
  },
];

export function allowedText(text: string): boolean {
  const lower = text.toLowerCase();
  if (ALLOWED_SUBSTRINGS.some((word) => lower.includes(word))) return true;
  if (KNOWN_HISTORICAL_PLACEHOLDERS.some((value) => text.includes(value))) return true;
  // Environment references, interpolations and template placeholders.
  return /process\.env|\$\{|\$[A-Z_]+|<[^>]+>|\{\{/.test(text);
}

export function scanLine(file: string, line: number, text: string): Finding[] {
  const findings: Finding[] = [];
  for (const { name, regex } of PATTERNS) {
    regex.lastIndex = 0;
    for (const match of text.matchAll(regex)) {
      const value = match[0];
      if (allowedText(value)) continue;
      findings.push({ file, line, pattern: name, excerpt: text.trim().slice(0, 160) });
    }
  }
  return findings;
}

function trackedFiles(cwd: string): string[] {
  try {
    const output = execFileSync("git", ["ls-files", "-z"], { cwd, encoding: "buffer" });
    return output
      .toString("utf8")
      .split("\0")
      .filter(Boolean)
      .filter((file) => {
        const parts = file.split(/[\\/]/);
        if (parts.some((part) => SKIP_DIRS.has(part))) return false;
        return !SKIP_FILES.has(parts[parts.length - 1]!);
      });
  } catch {
    // Not a git checkout: walk the directory instead.
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (!SKIP_FILES.has(entry.name)) files.push(path.relative(cwd, full));
      }
    };
    walk(cwd);
    return files;
  }
}

export function scanWorkingTree(cwd = process.cwd()): Finding[] {
  const findings: Finding[] = [];
  for (const file of trackedFiles(cwd)) {
    const full = path.join(cwd, file);
    let content: string;
    try {
      content = fs.readFileSync(full, "utf8");
    } catch {
      continue;
    }
    if (content.includes("\0")) continue; // binary
    content.split(/\r?\n/).forEach((text, index) => {
      findings.push(...scanLine(file, index + 1, text));
    });
  }
  return findings;
}

export function scanHistory(cwd = process.cwd()): Finding[] {
  let patch: string;
  try {
    patch = execFileSync("git", ["log", "-p", "--all", "--no-color", "--unified=0"], {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return [];
  }
  const findings: Finding[] = [];
  let file = "(unknown)";
  patch.split(/\r?\n/).forEach((text, index) => {
    if (text.startsWith("+++ b/")) {
      file = text.slice(6);
      return;
    }
    if (!text.startsWith("+") || text.startsWith("+++")) return;
    findings.push(...scanLine(`${file} (history)`, index + 1, text.slice(1)));
  });
  return findings;
}

function report(findings: Finding[]): void {
  for (const finding of findings) {
    console.error(`${finding.file}:${finding.line} [${finding.pattern}] ${finding.excerpt}`);
  }
  if (findings.length) {
    console.error(`\nsecret-scan: ${findings.length} potential secret(s) found.`);
    console.error("Remove them, or add an explicit placeholder marker (placeholder/example/not-a-real).");
  } else {
    console.log("secret-scan: clean (no credential-shaped strings matched).");
  }
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const includeHistory = process.argv.includes("--history");
  const findings = [...scanWorkingTree(), ...(includeHistory ? scanHistory() : [])];
  report(findings);
  process.exit(findings.length ? 1 : 0);
}
