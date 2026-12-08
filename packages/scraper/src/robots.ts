interface Rule { allow: boolean; path: string }

/** Reads the rules that apply to every crawler ("User-agent: *"). */
export function parseRobots(text: string): (pathAndQuery: string) => boolean {
  const rules: Rule[] = [];
  let applies = false;
  let readingAgents = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (field === "user-agent") {
      applies = (readingAgents && applies) || value === "*";
      readingAgents = true;
      continue;
    }
    readingAgents = false;
    if (applies && value && (field === "allow" || field === "disallow")) rules.push({ allow: field === "allow", path: value });
  }
  return (path) => {
    let best: Rule | null = null;
    for (const rule of rules) {
      if (!toPattern(rule.path).test(path)) continue;
      if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
    }
    return best?.allow ?? true;
  };
}

function toPattern(path: string): RegExp {
  const anchored = path.endsWith("$");
  const source = (anchored ? path.slice(0, -1) : path).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`);
}
