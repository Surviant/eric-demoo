import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { DraftVersion, SortedReply } from "@eric-demo/contracts";
import type { ScrapeResult, StoreScraper } from "@eric-demo/scraper";
import { openDatabase } from "./database.js";
import { createHttpServer } from "./http-server.js";
import { Repository } from "./repository.js";
import { ResearchService } from "./research-service.js";

const ID = "ascot-shop"; // mens, $64 wholesale in the demo pricing
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const good = (storeId: string): ScrapeResult => ({
  storeId, pagesVisited: ["https://x.example/denim"], warnings: [], contactEmail: null,
  products: [218, 228, 238].map((price, index) => ({ brand: "Paige", title: `Jean ${index}`, price, isSale: false, evidenceUrl: `https://x.example/products/${index}` }))
});

async function setup(scrape: StoreScraper["scrape"], timeoutMs = 2_000) {
  const database = openDatabase(":memory:");
  database.exec("DELETE FROM research_shown; DELETE FROM research_runs; UPDATE stores SET status='not_started'");
  const repository = new Repository(database);
  const server = createHttpServer(repository, new ResearchService(repository, { scrape }, { timeoutMs, retryDelayMs: 1 }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async <T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> => {
    const response = await fetch(`${root}/api/v1${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json() as T };
  };
  const run = async () => {
    const { data } = await call("POST", `/stores/${ID}/research`);
    for (let i = 0; i < 200 && repository.getResearchRun(data.runId)?.state === "running"; i += 1) await pause(10);
    return repository.getResearchRun(data.runId)!;
  };
  return { repository, call, run, root, close: () => { server.close(); server.closeAllConnections(); database.close(); } };
}

test("drafts: write, edit, approve, undo, reject, and nothing can send", async () => {
  const app = await setup(async (request) => good(request.storeId));
  const drafts = `/stores/${ID}/drafts`;
  try {
    assert.equal((await app.call("POST", drafts, { selectedFindings: ["brands"] })).data.error.code, "RESEARCH_REQUIRED");
    await app.run();
    assert.equal((await app.call("POST", drafts, { selectedFindings: [] })).data.error.code, "FINDING_REQUIRED");

    const one = (await app.call<DraftVersion>("POST", drafts, { selectedFindings: ["brands", "margin"] })).data;
    assert.equal(one.versionNumber, 1);
    assert.match(one.emails.first.body, /The Ascot Shop[\s\S]*Paige/);
    assert.equal((await app.call("POST", `${drafts}/versions/${one.id}/approve`)).status, 200);
    assert.equal(app.repository.getStore(ID)?.status, "approved");

    const emails = { ...one.emails, first: { subject: "New subject", body: "New body" } };
    const two = (await app.call<DraftVersion>("POST", `${drafts}/versions`, { baseVersionId: one.id, emails })).data;
    assert.equal(two.origin, "edited");
    assert.equal(app.repository.getStore(ID)?.status, "drafts_ready");
    const stale = await app.call("POST", `${drafts}/versions/${one.id}/approve`);
    assert.deepEqual([stale.status, stale.data.error.code], [409, "NEWER_VERSION_EXISTS"]);

    const approved = (await app.call<DraftVersion>("POST", `${drafts}/versions/${two.id}/approve`)).data;
    const again = (await app.call<DraftVersion>("POST", `${drafts}/versions/${two.id}/approve`)).data;
    assert.equal(again.approvedAt, approved.approvedAt);
    await app.call("POST", `${drafts}/undo`);
    assert.equal(app.repository.getStore(ID)?.status, "drafts_ready");
    await app.call("POST", `${drafts}/reject`);
    assert.equal(app.repository.getStore(ID)?.status, "rejected");
    assert.equal((await app.call("POST", `${drafts}/send`)).status, 404);
  } finally { app.close(); }
});

test("a failed run retries once, keeps the saved result and lets you choose it", async () => {
  let calls = 0;
  let broken = true;
  const app = await setup(async (request) => { calls += 1; if (broken) throw new Error("HTTP 503"); return good(request.storeId); });
  try {
    assert.equal((await app.run()).state, "failed");
    assert.equal(calls, 2);
    assert.equal(app.repository.getStore(ID)?.status, "not_started");
    assert.equal((await app.call("POST", `/stores/${ID}/research/use-saved`)).status, 409);
    broken = false;
    assert.equal((await app.run()).state, "completed");
    broken = true;
    await pause(5);
    await app.run();
    assert.equal(app.repository.getStore(ID)?.status, "research_ready");
    const failed = (await app.call("GET", `/stores/${ID}/research`)).data;
    assert.equal(failed.failure, "SITE_RESEARCH_FAILED");
    assert.equal(failed.shown.brands[0].brand, "Paige");
    await pause(5);
    await app.call("POST", `/stores/${ID}/research/use-saved`);
    const saved = (await app.call("GET", `/stores/${ID}/research`)).data;
    assert.deepEqual([saved.failure, saved.shownIsSaved], [null, true]);
  } finally { app.close(); }
});

test("a run stops at the time limit and a restart closes unfinished runs", async () => {
  const app = await setup(() => new Promise(() => {}), 40);
  try {
    assert.equal((await app.run()).error, "TIMED_OUT");
    app.repository.createResearchRun("rr_cut_off", ID, new Date().toISOString());
    assert.equal(app.repository.failInterruptedResearch(new Date().toISOString()), 1);
    assert.equal(app.repository.getResearchRun("rr_cut_off")?.error, "INTERRUPTED");
  } finally { app.close(); }
});

test("message, voice, replies and the website", async () => {
  const app = await setup(async (request) => good(request.storeId));
  try {
    assert.equal((await app.call("GET", "/outreach-message")).data.isSample, true);
    assert.equal((await app.call("PUT", "/outreach-message", { text: " " })).status, 400);
    assert.equal((await app.call("PUT", "/outreach-message", { text: "Hello" })).data.error.code, "STORE_NAME_MISSING");
    assert.equal((await app.call("PUT", "/outreach-message", { text: "Hello", allowMissingName: true })).data.isSample, false);
    assert.equal((await app.call("PUT", "/voice", { style: "warm" })).data.style, "warm");
    assert.equal((await app.call("PUT", "/voice", { style: "rude" })).status, 400);

    const { replies } = (await app.call<{ replies: SortedReply[] }>("GET", "/replies")).data;
    assert.deepEqual(replies.map((reply) => reply.category), [
      "pricing", "terms", "margin_objection", "other_brands", "unclear", "out_of_office", "unsubscribe", "not_now", "bounce", "wrong_contact"
    ]);
    assert.equal(replies.filter((reply) => reply.needsEric).length, 5);
    assert.equal(replies.filter((reply) => reply.followUpsStopped).length, 3);

    assert.match(await fetch(app.root).then((response) => response.text()), /<!doctype html>/i);
    assert.equal((await fetch(`${app.root}/..%2f..%2f..%2fREADME.txt`)).status, 404);
    assert.equal((await fetch(`${app.root}/api/v1/nothing`)).status, 404);
  } finally { app.close(); }
});
