import { test } from "node:test";
import { ok, strictEqual } from "node:assert";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";
import { openApp } from "./app-harness.mjs";

// URL の変化と、版（ローカル版・Neon Auth 版）ごとの表示の欠点の再発を防ぐ（R1-068）。

const visibleViews = page => page.evaluate(() => Array.from(document.querySelectorAll("[data-view]")).filter(view => !view.hidden).map(view => view.dataset.view));

test("本番と同じ設定：開いたまま hash だけを共有リンクに変えると共有ページが開き、戻ると本体に戻る", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    // アドレス欄に共有 URL を貼ったときと同じく、同じタブで hash だけを変える。
    await page.evaluate(token => { location.hash = `#share=${token}`; }, SAMPLE.shareToken);
    await page.getByText("共有された執筆の記録です。閲覧専用です。色は証明ではありません。").waitFor();
    strictEqual((await visibleViews(page)).length, 0, "本体の画面が残っている");
    // ブラウザーの戻るで共有リンクを離れると、本体のフィードに戻る。
    await page.goBack();
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    strictEqual(await page.evaluate(() => location.hash), "#feed");
    strictEqual(await page.getByText("共有された執筆の記録です。閲覧専用です。色は証明ではありません。").count(), 0);
  } finally { await close(); }
});

test("本番と同じ設定：ID のない #article= では直前の記事を残さず「見つかりません」を出す", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open(`article=${SAMPLE.walk}`);
    await page.locator(".article-title", { hasText: "朝の散歩" }).waitFor();
    await page.evaluate(() => { location.hash = "#article="; });
    await page.getByText("記事が見つからないか、公開が停止されています。", { exact: true }).waitFor();
    strictEqual(await page.locator("[data-article]").getByText("朝の散歩").count(), 0);
    strictEqual(await page.title(), "記事が見つかりません – tenote");
    // 直接開いても空白にならない。
    await open("article=");
    await page.getByText("記事が見つからないか、公開が停止されています。", { exact: true }).waitFor();
    strictEqual(await page.title(), "記事が見つかりません – tenote");
  } finally { await close(); }
});

test("Neon Auth 版：アカウントを作ってログアウトすると、作成ではなくログインのフォームが出る", { timeout: 60000 }, async t => {
  const { page, origin, close } = await openApp(t);
  try {
    await page.goto(origin);
    await page.evaluate(async () => {
      const { mountApp } = await import("/src/ui/app.ts");
      document.body.replaceChildren(document.createElement("div"));
      let user = null;
      mountApp(document.querySelector("div"), { auth: {
        currentUser: async () => user,
        signIn: async email => { user = { email }; },
        signUp: async (_name, email) => { user = { email }; },
        signOut: async () => { user = null; },
      } });
    });
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "アカウントを作成する" }).click();
    await page.getByLabel("名前").fill("利用者");
    await page.getByLabel("メールアドレス").fill("a@example.invalid");
    await page.getByLabel("パスワード").fill("password-1234");
    await page.getByRole("button", { name: "アカウントを作成", exact: true }).click();
    await page.locator("[data-create]").waitFor();
    await page.locator('[data-view-button="account"]').click();
    await page.locator('[data-account-item="logout"]').click();
    await page.getByText("ログアウトしました。", { exact: true }).waitFor();
    strictEqual(await page.getByRole("button", { name: "ログイン", exact: true }).isVisible(), true);
    strictEqual(await page.getByRole("button", { name: "アカウントを作成", exact: true }).count(), 0);
    strictEqual(await page.getByLabel("名前").isVisible(), false);
  } finally { await close(); }
});

test("ローカル版：「保存方法」にログインやアカウントがある前提の文を出さず、表記は「ブラウザー」", { timeout: 60000 }, async t => {
  const { page, origin, close } = await openApp(t);
  try {
    await page.goto(origin);
    await page.getByRole("button", { name: "保存方法", exact: true }).click();
    await page.getByRole("heading", { name: "保存とデータについて" }).waitFor();
    const text = await page.locator('[data-view="account"]').innerText();
    ok(text.includes("このブラウザー内にだけ保存されます"), text);
    for (const phrase of ["別のアカウントでログイン", "ログアウトしても", "ブラウザ内", "ブラウザの"]) ok(!text.includes(phrase), `「${phrase}」が出ている: ${text}`);
  } finally { await close(); }
});
