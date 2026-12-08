import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ignored = new Set([".git", "node_modules", "dist", "coverage"]);
const textExtensions = new Set([".js", ".mjs", ".cjs", ".ts", ".json", ".yml", ".yaml", ".md", ".html", ".css", ".txt", ".toml"]);
const files = [];

function walk(directory) {
  for (const name of readdirSync(directory)) {
    if (ignored.has(name)) continue;
    const path = join(directory, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path);
    else if (textExtensions.has(extname(name)) || name === "Dockerfile") files.push(path);
  }
}

walk(root);
const failures = [];
const secretPatterns = [
  ["OpenAI-style API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{30,}\b/g],
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
  ["credential in URL", /https?:\/\/[^\s/:]+:[^\s/@]+@/g]
];
const mailPackages = /\b(nodemailer|sendgrid|@sendgrid\/mail|mailgun|resend|postmark|smtp-server|@aws-sdk\/client-ses)\b/i;
const sendRoute = /(?:app|router)\.(?:post|put|patch)\s*\(\s*["'`]\/?[^"'`]*\bsend\b/i;

for (const file of files) {
  const name = relative(root, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  for (const [label, pattern] of secretPatterns) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) failures.push(`${name}: possible ${label}`);
  }
  if (name.endsWith("package.json") && mailPackages.test(text)) failures.push(`${name}: mail-sending dependency is not allowed`);
  if (!/\.test\.[cm]?[jt]s$/.test(name) && sendRoute.test(text)) failures.push(`${name}: email send route is not allowed`);
}

const workspace = new Map();
for (const file of files.filter((item) => item.endsWith("package.json"))) {
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  if (manifest.name) workspace.set(manifest.name, manifest);
}
const visiting = new Set();
const visited = new Set();
function checkCycles(name, trail = []) {
  if (visiting.has(name)) {
    failures.push(`workspace dependency cycle: ${[...trail, name].join(" -> ")}`);
    return;
  }
  if (visited.has(name)) return;
  visiting.add(name);
  const manifest = workspace.get(name);
  const dependencies = { ...manifest?.dependencies, ...manifest?.devDependencies };
  for (const dependency of Object.keys(dependencies).filter((item) => workspace.has(item))) checkCycles(dependency, [...trail, name]);
  visiting.delete(name);
  visited.add(name);
}
for (const name of workspace.keys()) checkCycles(name);

if (failures.length) {
  console.error(`Security boundary check failed:\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exitCode = 1;
} else {
  console.log(`Security boundary check passed (${files.length} files): no secrets, mail dependency or send route found.`);
}
