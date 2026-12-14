import { test } from "node:test";
import { deepStrictEqual } from "node:assert";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// 画面の文の書き方をそろえる（R1-070）。進行中の文は「〜しています…」にし、「〜中…」と混ぜない。

const listSources = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map(entry => entry.isDirectory() ? listSources(join(dir, entry.name)) : Promise.resolve(entry.name.endsWith(".ts") ? [join(dir, entry.name)] : [])));
  return files.flat();
};

test("画面の進行中の文に「〜中…」の形がない", async () => {
  const found: string[] = [];
  for (const file of await listSources("src/ui")) {
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(/["`]([^"`\n]*中…)["`]/g)) found.push(`${file}: ${match[1]}`);
  }
  deepStrictEqual(found, []);
});

test("既定の著者名は「tenote ユーザー」（サーバー・模擬 API・画面の案内で同じ）", async () => {
  const files = ["server/publications/postgres-publications.ts", "tests/browser/fake-http-api.ts", "src/ui/publications/publication-controls.ts"];
  const old: string[] = [];
  for (const file of files) if ((await readFile(file, "utf8")).includes("tenoteユーザー")) old.push(file);
  deepStrictEqual(old, []);
});
