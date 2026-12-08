import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("../../web/public", import.meta.url)));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8"
};
const PAGES: Record<string, string> = { "/": "/index.html", "/login": "/login.html", "/app": "/app.html" };

/** Serves the website from the same address as the API. Returns false when there is no such file. */
export async function serveStatic(pathname: string, response: ServerResponse, headOnly: boolean): Promise<boolean> {
  let path: string;
  try { path = decodeURIComponent(PAGES[pathname] ?? pathname); } catch { return false; }
  const file = resolve(ROOT, `.${path}`);
  const type = TYPES[extname(file)];
  if (!type || path.includes("\0") || !file.startsWith(ROOT + sep)) return false;
  try {
    const content = await readFile(file);
    response.writeHead(200, {
      "content-type": type, "content-length": content.byteLength, "cache-control": "no-cache",
      "x-content-type-options": "nosniff", "referrer-policy": "same-origin",
      "x-robots-tag": "noindex, nofollow, noarchive"
    });
    response.end(headOnly ? undefined : content);
    return true;
  } catch {
    return false;
  }
}
