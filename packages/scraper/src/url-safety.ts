import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

export type HostResolver = (hostname: string) => Promise<string[]>;

const defaultResolver: HostResolver = async (hostname) => {
  const answers = await lookup(hostname, { all: true, verbatim: true });
  return answers.map((answer) => answer.address);
};

export async function assertPublicHttpUrl(rawUrl: string, resolver: HostResolver = defaultResolver): Promise<URL> {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new TypeError("Only HTTP(S) URLs are allowed");
  if (url.username || url.password) throw new TypeError("URL credentials are not allowed");
  if (url.port && url.port !== "80" && url.port !== "443") throw new TypeError("Only standard web ports are allowed");

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname) ? [hostname] : await resolver(hostname);
  if (addresses.length === 0) throw new TypeError("Hostname did not resolve");
  for (const address of addresses) {
    if (isPrivateAddress(address)) throw new TypeError("Private or local network URLs are not allowed");
  }
  return url;
}

export function isPrivateAddress(address: string): boolean {
  const value = address.toLowerCase();
  if (value === "::1" || value === "::" || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80:")) return true;
  if (value.startsWith("::ffff:")) return isPrivateAddress(value.slice(7));
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a = 0, b = 0] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
}
