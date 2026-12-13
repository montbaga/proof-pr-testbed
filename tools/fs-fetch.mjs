// fs-fetch.mjs: a fetch stand-in that serves files from local folders, for tests and
// command-line inspection. Map an origin to a folder: new FsFetch({"http://a.test": "/path"}).
import { readFile } from "node:fs/promises";
import path from "node:path";

export function fsFetch(roots) {
  return async (url) => {
    const u = new URL(url);
    const root = roots[u.origin];
    if (!root) throw new TypeError("Failed to fetch");
    const base = path.resolve(root);
    const file = path.join(base, decodeURIComponent(u.pathname));
    if (file !== base && !file.startsWith(base + path.sep)) return notFound(u.href);
    try {
      const text = await readFile(file, "utf8");
      return { ok: true, status: 200, url: u.href, redirected: false, text: async () => text, json: async () => JSON.parse(text) };
    } catch {
      return notFound(u.href);
    }
  };
}

function notFound(href) {
  return { ok: false, status: 404, url: href, redirected: false, text: async () => "", json: async () => { throw new SyntaxError("Not JSON"); } };
}
