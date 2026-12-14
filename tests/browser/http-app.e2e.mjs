import { test } from "node:test";
import { strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";
import { answerConfirm, DELETE_ACCOUNT, SIGN_OUT } from "./confirm-helpers.mjs";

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
          if (path === "/auth/delete-account") {
            if (JSON.parse(init.body).password !== "password") return response({}, 401);
            set("fake-user", null);
            set("fake-docs", Object.fromEntries(Object.entries(get("fake-docs") ?? {}).filter(([, item]) => item.owner !== user)));
            set("fake-shares", (get("fake-shares") ?? []).filter(item => item.owner !== user));
            return response({ ok: true });
          }
          const shares = get("fake-shares") ?? [];
          if (path === "/api/shared") {
            const found = shares.find(item => item.token === init.headers?.["X-Share-Token"] && !item.revoked);
            const doc = (get("fake-docs") ?? {})[found?.documentId];
            return found && doc && !doc.deleted ? response({ document: found.mode === "snapshot" ? found.snapshot : { title: doc.document.title, text: doc.document.text, spans: doc.document.spans } }) : response({}, 404);
          }
          if (!user) return response({}, 401);
          const docs = get("fake-docs") ?? {};
          if (path.startsWith("/api/shares")) {
            if (init.method === "GET") {
              const id = new URL(path, location.href).searchParams.get("documentId");
              return response({ shares: shares.filter(item => item.owner === user && item.documentId === id).map(({ id, mode, createdAt, revoked }) => ({ id, mode, createdAt, revoked })) });
            }
            const input = JSON.parse(init.body);
            if (input.action === "create") {
              const doc = docs[input.documentId];
              if (!doc || doc.owner !== user || doc.deleted) return response({}, 404);
              const item = { id: crypto.randomUUID(), owner: user, documentId: input.documentId, token: "A".repeat(43), mode: input.mode, createdAt: new Date().toISOString(), revoked: false, snapshot: { title: doc.document.title, text: doc.document.text, spans: doc.document.spans } };
              shares.push(item); set("fake-shares", shares);
              return response({ token: item.token, share: { id: item.id, mode: item.mode, createdAt: item.createdAt, revoked: false } }, 201);
            }
            const item = shares.find(share => share.id === input.shareId && share.owner === user && !share.revoked);
            if (!item) return response({}, 404);
            item.revoked = true; set("fake-shares", shares); return response({ ok: true });
          }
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
        mountApp(document.querySelector("div"), { httpTransport: transport, focusMode: false });
      });
    };
    const login = async name => {
      await page.getByRole("button", { name: "アカウント", exact: true }).click();
      await page.locator('input[autocomplete="username"]').fill(name);
      await page.locator("[data-auth] form").first().getByLabel("パスワード").fill("password");
      await page.getByRole("button", { name: "ログイン", exact: true }).click();
      await page.getByRole("button", { name: "記事を書く", exact: true }).click();
      await page.getByRole("button", { name: "新規作成" }).waitFor();
    };
    // アカウントのメニューを開いて項目を選ぶ。
    const menu = async item => {
      await page.locator('[data-view-button="account"]').click();
      await page.locator(`[data-account-item="${item}"]`).click();
    };
    await mount();
    await login("alice");
    // 保存先の説明は執筆画面ではなく、アカウント設定の「保存とデータについて」に出る。
    await page.getByText("保存と共有について").first().waitFor({ state: "detached" });
    await menu("account");
    await page.getByRole("heading", { name: "保存とデータについて" }).waitFor();
    await page.getByText(/Vercel の API を経由して Neon に送られ/).waitFor();
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "新規作成" }).click();
    await page.getByLabel("タイトル").fill("文章");
    await page.getByLabel("本文").fill("hello");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.reload();
    await mount();
    await page.getByRole("button", { name: "文章", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "hello");
    await page.getByLabel("本文").fill("hello!");
    await menu("logout");
    await answerConfirm(page, "cancel", SIGN_OUT);
    strictEqual(await page.getByLabel("本文").inputValue(), "hello!");
    await page.locator('[data-view-button="documents"]').click();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await menu("logout");
    await login("bob");
    strictEqual(await page.getByRole("button", { name: "文章", exact: true }).count(), 0);
    await menu("logout");
    await login("alice");
    await page.getByRole("button", { name: "文章", exact: true }).waitFor();
    await page.getByRole("button", { name: "「文章」を削除" }).click();
    await page.getByText("「文章」を削除しますか？ 削除後30日間は復元できます。").waitFor();
    await page.getByRole("button", { name: "削除する" }).click();
    await page.getByRole("button", { name: "文章", exact: true }).waitFor({ state: "detached" });
    await menu("recovery");
    // 復元画面は開いたらすぐ一覧を読み込む（表示のボタンは押さない）。
    await page.getByRole("button", { name: "「文章」を復元" }).click();
    await page.getByText("記事を復元しました。", { exact: true }).waitFor();
    await page.locator('[data-view-button="documents"]').click();
    await page.getByRole("button", { name: "文章", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "hello!");
    await page.getByLabel("本文").fill("hello again");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "「文章」を共有" }).click();
    // 共有はダイアログで開き、フォーカスはダイアログの見出し「「文章」の共有」にある（読み上げでダイアログの名前が分かる）。
    await page.getByRole("dialog", { name: "「文章」の共有" }).waitFor();
    strictEqual(await page.evaluate(() => document.activeElement?.closest("dialog") !== null && document.activeElement?.tagName + ":" + document.activeElement?.textContent), "H2:「文章」の共有");
    await page.getByRole("button", { name: "共有リンクを作成" }).click();
    const shareUrl = await page.getByLabel("共有 URL（この画面で控えてください）").inputValue();
    strictEqual(new URL(shareUrl).hash, `#share=${"A".repeat(43)}`);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await menu("logout");
    // ログアウトの完了（URL が #account にそろう）を待ってから、共有リンクへ移る。
    await page.waitForFunction(() => location.hash === "#account");
    await page.evaluate(url => history.replaceState(null, "", url), shareUrl);
    await mount();
    await page.getByText("共有された執筆の記録です。閲覧専用です。色は証明ではありません。").waitFor();
    strictEqual(await page.getByRole("heading", { name: "文章" }).count(), 1);
    await page.getByText("hello again", { exact: true }).first().waitFor();
    strictEqual(await page.getByRole("button", { name: "保存", exact: true }).count(), 0);
    await page.evaluate(() => history.replaceState(null, "", "/"));
    await mount();
    await login("alice");
    await page.getByRole("button", { name: "「文章」を共有" }).click();
    await page.getByRole("button", { name: /有効の共有を停止/ }).click();
    await answerConfirm(page, "ok", { title: "この共有リンクを停止しますか？", confirmLabel: "共有を停止", danger: true });
    await page.getByText("共有を停止しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "閉じる", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await menu("logout");
    // ログアウトの完了（URL が #account にそろう）を待ってから、共有リンクへ移る。
    await page.waitForFunction(() => location.hash === "#account");
    await page.evaluate(url => history.replaceState(null, "", url), shareUrl);
    await mount();
    await page.getByText("共有リンクが見つからないか、共有が停止されています。", { exact: true }).waitFor();
    await page.evaluate(() => history.replaceState(null, "", "/"));
    await mount();
    await login("alice");
    await menu("account");
    await page.getByRole("button", { name: "アカウント削除へ進む" }).click();
    await page.getByLabel("本人確認のため現在のパスワードを入力").fill("wrong");
    await page.getByRole("button", { name: "アカウントと保存データを削除" }).click();
    await answerConfirm(page, "ok", DELETE_ACCOUNT);
    await page.getByText("アカウントを削除できませんでした。入力内容と接続を確認してください。", { exact: true }).waitFor();
    await page.getByLabel("本人確認のため現在のパスワードを入力").fill("password");
    await page.getByRole("button", { name: "アカウントと保存データを削除" }).click();
    await answerConfirm(page, "ok", DELETE_ACCOUNT);
    await page.getByText("アカウントと保存データを削除しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "アカウントを作成する" }).waitFor();
    strictEqual(await page.getByRole("button", { name: "文章", exact: true }).count(), 0);
  } finally { await close(); }
});
