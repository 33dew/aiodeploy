const ALWAYS_IGNORED = new Set([".git"]);

function globToRegExp(pattern: string): RegExp {
  let source = "";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index] as string;
    if (char === "*") {
      if (pattern[index + 1] === "*") {
        source += ".*";
        index += 1;
        if (pattern[index + 1] === "/") {
          index += 1;
          source += "(?:/)?";
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

export type IgnoreMatcher = (relativePath: string, isDir: boolean) => boolean;

export function createIgnoreMatcher(content: string, extra: string[] = []): IgnoreMatcher {
  const rules = [...content.split(/\r?\n/), ...extra]
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const negate = line.startsWith("!");
      const body = (negate ? line.slice(1) : line).replace(/^\/+/, "").replace(/\/+$/, "");
      return { negate, regex: globToRegExp(body) };
    })
    .filter((rule) => rule.regex.source !== "^$");

  return (relativePath: string) => {
    const parts = relativePath.split("/");
    if (parts.some((part) => ALWAYS_IGNORED.has(part))) {
      return true;
    }
    let ignored = false;
    for (const rule of rules) {
      for (let depth = 1; depth <= parts.length; depth++) {
        if (rule.regex.test(parts.slice(0, depth).join("/"))) {
          ignored = !rule.negate;
          break;
        }
      }
    }
    return ignored;
  };
}
