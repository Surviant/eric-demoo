import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const base = (process.env.DEMO_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const teamKey = process.env.TEAM_KEY?.trim() || null;
const prepare = process.env.DRY_RUN_PREPARE === "1";
const snapshotPath = process.env.DRY_RUN_SNAPSHOT_PATH?.trim();
const comparePath = process.env.DRY_RUN_COMPARE_PATH?.trim();
const problems = [];

async function api(method, path, body) {
  const headers = { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(teamKey ? { "x-team-key": teamKey } : {}) };
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${data?.error?.code ?? "invalid response"}`);
  return data;
}

async function waitForResearch(storeId, runId) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const run = await api("GET", `/stores/${encodeURIComponent(storeId)}/research/${encodeURIComponent(runId)}`);
    if (run.state !== "running") return run;
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  }
  throw new Error(`${storeId}: research did not finish within 50 seconds`);
}

const health = await api("GET", "/health");
if (health.ok !== true || health.db !== true) problems.push("Health check did not confirm the database");
const { stores } = await api("GET", "/stores");
if (stores.length !== 15) problems.push(`Expected 15 stores, found ${stores.length}`);

const snapshot = { checkedAt: new Date().toISOString(), base, stores: [] };
for (const store of stores) {
  let research = await api("GET", `/stores/${encodeURIComponent(store.id)}/research`);
  if (!research.shown && prepare) {
    const started = await api("POST", `/stores/${encodeURIComponent(store.id)}/research`);
    await waitForResearch(store.id, started.runId);
    research = await api("GET", `/stores/${encodeURIComponent(store.id)}/research`);
  }
  if (!research.shown) problems.push(`${store.name}: no saved research`);

  let drafts = await api("GET", `/stores/${encodeURIComponent(store.id)}/drafts`);
  const selectedFindings = (research.findings ?? []).filter((item) => item.available).map((item) => item.key);
  if (drafts.versions.length === 0 && selectedFindings.length > 0 && prepare) {
    await api("POST", `/stores/${encodeURIComponent(store.id)}/drafts`, { selectedFindings });
    drafts = await api("GET", `/stores/${encodeURIComponent(store.id)}/drafts`);
  }
  if (selectedFindings.length > 0 && drafts.versions.length === 0) problems.push(`${store.name}: no saved draft set`);
  snapshot.stores.push({
    id: store.id,
    researchSavedOn: research.shown?.savedOn ?? null,
    brandCount: research.shown?.brands?.length ?? 0,
    draftVersions: drafts.versions.length
  });
}

const replyData = await api("GET", "/replies");
if (replyData.replies.length !== 10) problems.push(`Expected 10 sample replies, found ${replyData.replies.length}`);
if (replyData.replies.filter((reply) => reply.needsEric).length !== 5) problems.push("Sample replies do not have five Needs Eric rows");

if (comparePath) {
  const before = JSON.parse(readFileSync(resolve(comparePath), "utf8"));
  for (const current of snapshot.stores) {
    const previous = before.stores.find((item) => item.id === current.id);
    if (!previous) problems.push(`${current.id}: missing after redeploy`);
    else if (current.draftVersions < previous.draftVersions || (!current.researchSavedOn && previous.researchSavedOn)) {
      problems.push(`${current.id}: persisted data went backwards after redeploy`);
    }
  }
}

if (snapshotPath) writeFileSync(resolve(snapshotPath), `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
if (problems.length) {
  console.error(`Dry run failed against ${base}:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  process.exitCode = 1;
} else {
  console.log(`Dry run passed against ${base}: 15 stores, saved research/drafts where usable, 10 sorted replies, database healthy.`);
}
