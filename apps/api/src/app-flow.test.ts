import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { DraftSet, DraftVersion, SortedReply } from "@eric-demo/contracts";
import { LocalDraftWriter, type DraftWriter } from "@eric-demo/email-generator";
import type { ScrapeResult, StoreScraper } from "@eric-demo/scraper";
import { openDatabase } from "./database.js";
import { DraftService } from "./draft-service.js";
import { createHttpServer, type HttpServerOptions } from "./http-server.js";
import { Repository } from "./repository.js";
import { ResearchService } from "./research-service.js";

const ID = "ascot-shop"; // mens, $64 wholesale in the demo pricing
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const good = (storeId: string): ScrapeResult => ({
  storeId, pagesVisited: ["https://x.example/denim"], warnings: [], contactEmail: null,
  products: [218, 228, 238].map((price, index) => ({ brand: "Paige", title: `Jean ${index}`, price, isSale: false, evidenceUrl: `https://x.example/products/${index}` }))
});

async function setup(
  scrape: StoreScraper["scrape"],
  timeoutMs = 2_000,
  options: { writer?: DraftWriter; forceDraftFailure?: boolean; http?: HttpServerOptions } = {}
) {
  const database = openDatabase(":memory:");
  database.exec("DELETE FROM research_shown; DELETE FROM research_runs; UPDATE stores SET status='not_started'");
  const repository = new Repository(database);
  const drafts = new DraftService(
    repository,
    options.writer ?? new LocalDraftWriter(),
    options.forceDraftFailure === undefined ? {} : { forceFail: options.forceDraftFailure }
  );
  const server = createHttpServer(repository, new ResearchService(repository, { scrape }, { timeoutMs, retryDelayMs: 1 }), drafts, options.http);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async <T = any>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<{ status: number; data: T }> => {
    const headers = { ...(body === undefined ? {} : { "content-type": "application/json" }), ...extraHeaders };
    const response = await fetch(`${root}/api/v1${path}`, { method, ...(Object.keys(headers).length ? { headers } : {}), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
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
    assert.equal((await app.call("POST", `${drafts}/versions/${two.id}/approve`)).data.error.code, "UNDO_REQUIRED");
    assert.equal((await app.call("POST", `${drafts}/send`)).status, 404);
  } finally { app.close(); }
});

test("double write joins one job and a failed write keeps the last good version", async () => {
  const local = new LocalDraftWriter();
  let writes = 0;
  let fail = false;
  const writer: DraftWriter = {
    async write(input) {
      writes += 1;
      await pause(25);
      if (fail) throw new Error("fake provider failed");
      return local.write(input);
    }
  };
  const app = await setup(async (request) => good(request.storeId), 2_000, { writer });
  const path = `/stores/${ID}/drafts`;
  try {
    await app.run();
    const [one, joined] = await Promise.all([
      app.call<DraftVersion>("POST", path, { selectedFindings: ["brands"] }),
      app.call<DraftVersion>("POST", path, { selectedFindings: ["brands"] })
    ]);
    assert.equal(writes, 1);
    assert.equal(one.data.id, joined.data.id);
    fail = true;
    const failed = await app.call("POST", path, { selectedFindings: ["brands"] });
    assert.deepEqual([failed.status, failed.data.error.code], [502, "DRAFT_WRITE_FAILED"]);
    assert.equal(app.repository.listDrafts(ID).length, 1);
  } finally { app.close(); }
});

test("generated drafts cannot smuggle an unticked brand", async () => {
  const email = (body: string) => ({ subject: "Denim", body });
  const malicious: DraftWriter = { async write() { return { first: email("Paige"), followUp1: email("Follow up"), followUp2: email("Last note") } as DraftSet; } };
  const app = await setup(async (request) => good(request.storeId), 2_000, { writer: malicious });
  try {
    await app.run();
    const result = await app.call("POST", `/stores/${ID}/drafts`, { selectedFindings: ["prices"] });
    assert.deepEqual([result.status, result.data.error.code], [422, "UNTICKED_BRAND_IN_DRAFT"]);
    assert.equal(app.repository.listDrafts(ID).length, 0);
  } finally { app.close(); }
});

test("no denim is a completed researched result, not a failed run", async () => {
  const app = await setup(async (request) => ({ ...good(request.storeId), products: [] }));
  try {
    const run = await app.run();
    assert.equal(run.state, "completed");
    assert.equal(run.result?.brands.length, 0);
    assert.equal(app.repository.getStore(ID)?.status, "research_ready");
  } finally { app.close(); }
});

test("closing the client does not stop a running research job", async () => {
  const app = await setup(async (request) => { await pause(30); return good(request.storeId); });
  try {
    const started = await app.call("POST", `/stores/${ID}/research`);
    await pause(60); // no polling took place while the browser was notionally closed
    const run = await app.call("GET", `/stores/${ID}/research/${started.data.runId}`);
    assert.equal(run.data.state, "completed");
  } finally { app.close(); }
});

test("changing the outreach message affects only newly written versions", async () => {
  const app = await setup(async (request) => good(request.storeId));
  const draftsPath = `/stores/${ID}/drafts`;
  try {
    await app.run();
    const before = (await app.call<DraftVersion>("POST", draftsPath, { selectedFindings: ["brands"] })).data;
    await app.call("PUT", "/outreach-message", { text: "Hi {Store name} team,\n\nThis is the new message." });
    assert.equal(app.repository.listDrafts(ID)[0]?.emails.first.body, before.emails.first.body);
    const after = (await app.call<DraftVersion>("POST", draftsPath, { selectedFindings: ["brands"] })).data;
    assert.match(after.emails.first.body, /This is the new message/);
    assert.doesNotMatch(before.emails.first.body, /This is the new message/);
  } finally { app.close(); }
});

test("forced sort failure keeps the last saved reply set", async () => {
  const app = await setup(async (request) => good(request.storeId), 2_000, { http: { forceSortFailure: true } });
  try {
    const before = await app.call<{ replies: SortedReply[] }>("GET", "/replies");
    const failed = await app.call("POST", "/replies/sort");
    const after = await app.call<{ replies: SortedReply[] }>("GET", "/replies");
    assert.deepEqual([failed.status, failed.data.error.code], [502, "SORT_FAILED"]);
    assert.deepEqual(after.data.replies, before.data.replies);
  } finally { app.close(); }
});

test("team actions require the private key and start actions are rate limited", async () => {
  const app = await setup(async (request) => good(request.storeId), 2_000, {
    http: { teamKey: "test-team-key", rateLimitMax: 2, rateLimitWindowMs: 60_000 }
  });
  const key = { "x-team-key": "test-team-key" };
  try {
    assert.equal((await app.call("GET", "/capabilities")).data.teamActions, false);
    assert.equal((await app.call("GET", "/capabilities", undefined, key)).data.teamActions, true);
    assert.equal((await app.call("POST", "/replies/sort")).status, 403);
    assert.equal((await app.call("POST", "/stores/refresh")).status, 403);
    assert.equal((await app.call("PUT", "/voice", { style: "warm" })).status, 403);
    assert.equal((await app.call("POST", "/replies/sort", undefined, key)).status, 200);
    assert.equal((await app.call("POST", "/stores/refresh", undefined, key)).status, 200);
    assert.equal((await app.call("POST", "/stores/resync", undefined, key)).data.resynced, 15);
    assert.equal((await app.call("POST", "/stores/resync", undefined, key)).data.resynced, 15);

    assert.equal((await app.call("POST", `/stores/${ID}/research`)).status, 202);
    assert.equal((await app.call("POST", `/stores/${ID}/research`)).status, 202);
    const limited = await app.call("POST", `/stores/${ID}/research`);
    assert.deepEqual([limited.status, limited.data.error.code], [429, "RATE_LIMITED"]);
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

    const landing = await fetch(app.root);
    assert.match(await landing.text(), /<!doctype html>/i);
    assert.equal(landing.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");
    assert.equal((await fetch(`${app.root}/..%2f..%2f..%2fREADME.txt`)).status, 404);
    assert.equal((await fetch(`${app.root}/api/v1/nothing`)).status, 404);
  } finally { app.close(); }
});
