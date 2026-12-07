import { test } from "node:test";
import { strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";

test("試験用の認証と HTTP 保存先を実際の編集画面に接続し、再読込とアカウント分離を確認する", { timeout: 60000 }, async t => {
  const { page, origin, close } = await openApp(t);
  t.diagnostic("このテストの認証・HTTP 保存先は sessionStorage を使う模擬実装。Neon や実サーバーは使用しない。");
  try {
    await page.goto(`${origin}/`);
    const mount = async () => {
      await page.evaluate(async () => {
        const { mountApp } = await import("/src/ui/app.ts");
        document.body.replaceChildren(document.createElement("div"));
        const transport = async (path, init) => {
          const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
          const get = key => JSON.parse(sessionStorage.getItem(key) ?? "null");
          const set = (key, value) => sessionStorage.setItem(key, JSON.stringify(value));
          let user = get("fake-user");
          if (path === "/auth/session") return response({ authenticated: Boolean(user) });
          if (path === "/auth/csrf") return response({ csrfToken: "A".repeat(43) });
          if (path === "/auth/login") { user = JSON.parse(init.body).username; set("fake-user", user); return response({ ok: true }); }
          if (path === "/auth/logout") { set("fake-user", null); return response({ ok: true }); }
          if (!user) return response({}, 401);
          const docs = get("fake-docs") ?? {};
          if (init.method === "GET") {
            if (path === "/api/documents") return response({ documents: Object.values(docs).filter(item => item.owner === user && !item.deleted).map(({ document, version }) => ({ document, version })) });
            if (path === "/api/documents?deleted=1") return response({ documents: Object.values(docs).filter(item => item.owner === user && item.deleted).map(({ document, version }) => ({ id: document.id, title: document.title, version, deletedAt: "2026-12-07T00:00:00.000Z", expiresAt: "2027-01-06T00:00:00.000Z" })) });
            const id = new URL(path, location.href).searchParams.get("id");
            const found = docs[id];
            return found && found.owner === user && !found.deleted ? response({ document: found.document, version: found.version }) : response({}, 404);
          }
          const input = JSON.parse(init.body);
          const id = input.document?.id ?? input.id;
          const found = docs[id];
          if (input.action === "create") {
            if (found) return response({}, 409);
            docs[id] = { owner: user, document: input.document, version: "0", deleted: false };
          } else {
            if (!found || found.owner !== user || found.version !== input.version || (input.action === "restore" ? !found.deleted : found.deleted)) return response({}, 409);
            found.version = String(Number(found.version) + 1);
            if (input.action === "delete") found.deleted = true;
            else if (input.action === "restore") found.deleted = false;
            else found.document = input.document;
          }
          set("fake-docs", docs);
          return input.action === "delete" || input.action === "restore" ? response({ version: docs[id].version }) : response({ document: docs[id].document, version: docs[id].version }, input.action === "create" ? 201 : 200);
        };
        mountApp(document.querySelector("div"), { experimentalHttpTransport: transport });
      });
    };
    const login = async name => {
      await page.locator('input[autocomplete="username"]').fill(name);
      await page.locator('input[type="password"]').fill("password");
      await page.getByRole("button", { name: "ログイン", exact: true }).click();
      await page.getByRole("button", { name: "新しい文書" }).waitFor();
    };
    await mount();
    await login("alice");
    await page.getByText(/これは検証用の保存画面です/).waitFor();
    await page.getByRole("button", { name: "新しい文書" }).click();
    await page.getByLabel("タイトル").fill("文章");
    await page.getByLabel("本文").fill("hello");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.reload();
    await mount();
    await page.getByRole("button", { name: "文章", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "hello");
    await page.getByLabel("本文").fill("hello!");
    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "hello!");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await login("bob");
    strictEqual(await page.getByRole("button", { name: "文章", exact: true }).count(), 0);
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await login("alice");
    await page.getByRole("button", { name: "文章", exact: true }).waitFor();
    await page.getByRole("button", { name: "「文章」を削除" }).click();
    await page.getByText("「文章」を削除しますか？ 削除後30日間は復元できます。").waitFor();
    await page.getByRole("button", { name: "削除する" }).click();
    await page.getByRole("button", { name: "文章", exact: true }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "削除した文書を表示" }).click();
    await page.getByRole("button", { name: "「文章」を復元" }).click();
    await page.getByText("文書を復元しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "文章", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "hello!");
    await page.getByLabel("本文").fill("hello again");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
  } finally { await close(); }
});
