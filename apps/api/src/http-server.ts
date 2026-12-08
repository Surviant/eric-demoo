import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { listFindings, LocalDraftWriter } from "@eric-demo/email-generator";
import { ApiError } from "./api-error.js";
import { DraftService } from "./draft-service.js";
import { sortReply, type RawReply } from "./reply-sorter.js";
import { Repository } from "./repository.js";
import { ResearchService } from "./research-service.js";
import { serveStatic } from "./static-files.js";

const MAX_BODY = 64_000;
type Reply = [status: number, payload: unknown];
type Handler = (params: string[], request: IncomingMessage) => Promise<Reply> | Reply;

export function createHttpServer(repository: Repository, research: ResearchService, drafts = new DraftService(repository, new LocalDraftWriter())) {
  const store = (id: string) => {
    const found = repository.getStore(id);
    if (!found) throw new ApiError("STORE_NOT_FOUND", 404);
    return found;
  };
  const voice = () => {
    const { label, status, systemPrompt } = repository.getTone();
    const rules = (systemPrompt.split("STYLE\n")[1]?.split("\n\n")[0] ?? "").split("\n").map((line) => line.replace(/^- /, "")).filter(Boolean);
    return { label, status, rules, style: repository.getToneStyle() };
  };
  const replies = () => {
    const raw = JSON.parse(readFileSync(new URL("../../../data/seeds/replies.json", import.meta.url), "utf8")) as RawReply[];
    return { isSample: true, sortedAt: new Date().toISOString(), replies: raw.map(sortReply) };
  };

  const routes: Array<[method: string, path: string, handler: Handler]> = [
    ["GET", "/health", () => [200, { ok: true, db: repository.listStores().length > 0 }]],
    ["GET", "/stores", () => [200, { stores: repository.listStores() }]],
    ["GET", "/stores/:id", ([id]) => [200, store(id!)]],
    ["POST", "/stores/:id/research", ([id]) => {
      const started = research.start(id!);
      return [202, { runId: started.run.runId, joined: started.joined }];
    }],
    ["GET", "/stores/:id/research", ([id]) => {
      const { segment } = store(id!);
      const run = repository.getShownResearch(id!);
      const info = repository.getShownInfo(id!);
      const latestRun = repository.getLatestResearch(id!);
      return [200, {
        shown: run?.result ?? null, run, shownIsSaved: info?.isSaved ?? false, latestRun,
        // Choosing the saved result settles an earlier failure.
        failure: latestRun?.state === "failed" && (!info || info.shownAt < latestRun.finishedAt!) ? latestRun.error : null,
        findings: run?.result ? listFindings(run.result) : [],
        pricing: repository.getPricing(segment)
      }];
    }],
    ["POST", "/stores/:id/research/use-saved", ([id]) => { research.useSaved(id!); return [200, { ok: true }]; }],
    ["GET", "/stores/:id/research/:run", ([id, runId]) => {
      const run = repository.getResearchRun(runId!);
      if (!run || run.storeId !== id) throw new ApiError("RUN_NOT_FOUND", 404);
      return [200, run];
    }],
    ["GET", "/stores/:id/drafts", ([id]) => [200, { versions: repository.listDrafts(store(id!).id) }]],
    ["POST", "/stores/:id/drafts", async ([id], request) => [201, await drafts.write(id!, await readJson(request))]],
    ["POST", "/stores/:id/drafts/versions", async ([id], request) => [201, drafts.edit(id!, await readJson(request))]],
    ["POST", "/stores/:id/drafts/versions/:version/approve", ([id, version]) => [200, drafts.approve(id!, version!)]],
    ["POST", "/stores/:id/drafts/reject", ([id]) => [200, drafts.reject(id!)]],
    ["POST", "/stores/:id/drafts/undo", ([id]) => [200, drafts.undo(id!)]],
    ["GET", "/outreach-message", () => [200, repository.getMessage()]],
    ["PUT", "/outreach-message", async (_params, request) => [200, drafts.saveMessage(await readJson(request))]],
    ["GET", "/voice", () => [200, voice()]],
    ["PUT", "/voice", async (_params, request) => { drafts.saveToneStyle(await readJson(request)); return [200, voice()]; }],
    ["GET", "/replies", () => [200, replies()]],
    ["POST", "/replies/sort", () => [200, replies()]]
  ];
  const compiled = routes.map(([method, path, handler]) => ({ method, handler, pattern: new RegExp(`^/api/v1${path.replace(/:[a-z]+/g, "([^/]+)")}$`) }));

  return createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      for (const { method, pattern, handler } of compiled) {
        const match = method === request.method ? pathname.match(pattern) : null;
        if (!match) continue;
        const [status, payload] = await handler(match.slice(1).map(decode), request);
        return json(response, status, payload);
      }
      const reading = request.method === "GET" || request.method === "HEAD";
      if (reading && !pathname.startsWith("/api/") && await serveStatic(pathname, response, request.method === "HEAD")) return;
      return error(response, 404, "NOT_FOUND");
    } catch (caught) {
      if (caught instanceof ApiError) return error(response, caught.httpStatus, caught.code);
      console.error(caught);
      return error(response, 500, "INTERNAL_ERROR");
    }
  });
}

function decode(value: string): string {
  try { return decodeURIComponent(value); } catch { throw new ApiError("BAD_REQUEST", 400); }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  // Requiring JSON also stops other websites from posting here with a plain form.
  if (!request.headers["content-type"]?.startsWith("application/json")) throw new ApiError("JSON_REQUIRED", 415);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new ApiError("TOO_LARGE", 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new ApiError("BAD_JSON", 400); }
}

function json(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(payload));
}

function error(response: ServerResponse, status: number, code: string): void {
  json(response, status, { error: { code } });
}
