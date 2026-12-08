const base = (process.env.DEMO_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const teamKey = process.env.TEAM_KEY?.trim() || null;
const allowApproved = process.env.ALLOW_APPROVED === "1";
const only = new Set((process.env.ONLY_STORE_IDS ?? "").split(",").map((item) => item.trim()).filter(Boolean));

async function api(method, path, body) {
  const headers = { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(teamKey ? { "x-team-key": teamKey } : {}) };
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${response.status} ${data?.error?.code ?? "invalid response"}`);
  return data;
}

const { stores } = await api("GET", "/stores");
const queue = stores.filter((store) => only.size === 0 || only.has(store.id));
const failures = [];
const skipped = [];
let cursor = 0;

async function worker() {
  for (;;) {
    const store = queue[cursor++];
    if (!store) return;
    try {
      if (store.status === "approved" && !allowApproved) {
        skipped.push(`${store.id} (approved; set ALLOW_APPROVED=1 only after review)`);
        continue;
      }
      const [research, drafts] = await Promise.all([
        api("GET", `/stores/${encodeURIComponent(store.id)}/research`),
        api("GET", `/stores/${encodeURIComponent(store.id)}/drafts`)
      ]);
      const selectedFindings = (research.findings ?? []).filter((item) => item.available).map((item) => item.key);
      if (selectedFindings.length === 0) {
        skipped.push(`${store.id} (no usable findings)`);
        continue;
      }
      await api("POST", `/stores/${encodeURIComponent(store.id)}/drafts`, { selectedFindings });
      console.log(`${store.id}: wrote version ${(drafts.versions[0]?.versionNumber ?? 0) + 1}`);
    } catch (error) {
      failures.push(`${store.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

await Promise.all([worker(), worker(), worker()]);
if (skipped.length) console.log(`Skipped:\n${skipped.map((item) => `- ${item}`).join("\n")}`);
if (failures.length) {
  console.error(`Failed stores (rerun with ONLY_STORE_IDS):\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exitCode = 1;
} else {
  console.log(`Draft regeneration finished for ${queue.length - skipped.length} store(s), concurrency limited to 3.`);
}
