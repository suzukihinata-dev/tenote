import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { readFile } from "node:fs/promises";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";
import { answerConfirm, confirmDialogOf, DELETE_ACCOUNT, DISCARD, PUBLISH, SIGN_OUT, UNPUBLISH, UPDATE_TAGS } from "./confirm-helpers.mjs";

// 本番と同じ設定（HTTP API 版・focusMode 有効）で、ボタンの種類、未ログインの案内とアカウント作成後の自動ログイン、
// 共有のダイアログ、アカウント設定の並び、用語、記事ページを確かめる。通信は模擬 API。

const account = page => page.locator('[data-view-button="account"]');
const menu = async (page, name) => { await account(page).click(); await page.locator(`[data-account-item="${name}"]`).click(); };

/** 計算済みの色の文字列（rgb(...)）を [r, g, b] にする。 */
const rgb = value => (value.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);

test("ボタンの種類：アカウント削除は危険の見た目で、主・副・危険の色が区別できる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("account", { user: "alice" });
    const danger = page.getByRole("button", { name: "アカウント削除へ進む" });
    ok((await danger.getAttribute("class")).includes("button--danger"));
    const look = locator => locator.evaluate(element => {
      const style = getComputedStyle(element);
      return { border: style.borderTopColor, background: style.backgroundColor, color: style.color };
    });
    const d = await look(danger);
    const [r, g, b] = rgb(d.border);
    // 赤系の枠線（赤が最大で、緑・青より十分に強い）で、主ボタンの緑ではない。
    ok(r > g + 50 && r > b + 50, `危険の枠線が赤系でない: ${d.border}`);
    const [cr, cg, cb] = rgb(d.color);
    ok(cr > cg + 50 && cr > cb + 50, `危険の文字が赤系でない: ${d.color}`);
    await danger.click();
    const confirmDelete = page.getByRole("button", { name: "アカウントと保存データを削除" });
    ok((await confirmDelete.getAttribute("class")).includes("button--danger"));
    // 主（プロフィールを保存）：緑の塗り。副（ログアウト）：枠線のみ。
    const primary = await look(page.getByRole("button", { name: "プロフィールを保存" }));
    const secondary = await look(page.getByRole("button", { name: "ログアウト", exact: true }));
    ok(rgb(primary.background)[1] > rgb(primary.background)[0], `主の背景が緑系でない: ${primary.background}`);
    const distinct = new Set([primary.background, secondary.background, d.background]);
    strictEqual(distinct.size >= 2, true);
    ok(primary.background !== d.border, "主と危険の色が同じ");
    ok(secondary.color !== d.color && primary.color !== d.color);
    // 一覧の「削除する」・共有を停止・公開を取り消すも危険のクラスを使う。
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "「週末の計画」を削除" }).click();
    ok((await page.getByRole("button", { name: "削除する" }).getAttribute("class")).includes("button--danger"));
  } finally { await close(); }
});

test("未ログインで「記事を書く」を押すと案内と色付きの例文が出て、アカウントを作るとそのままログインする", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    await page.locator('[data-view-button="documents"]').click();
    await page.getByRole("heading", { name: "ログイン", exact: true }).waitFor();
    await page.getByText("記事を書くにはログインが必要です", { exact: true }).waitFor();
    const sample = page.locator("[data-login-sample]");
    await sample.waitFor();
    strictEqual(await sample.getAttribute("data-attribute-colors"), "on");
    // 例文の「速い」「普通」「遅い」「貼り付け」が実際に色付きで見える。
    const colors = await sample.evaluate(element => ["fast", "medium", "slow", "pasted"].map(tone => {
      const span = element.querySelector(`.attr--${tone}`);
      const style = getComputedStyle(span);
      return { tone, color: style.color, background: style.backgroundColor, line: style.textDecorationLine };
    }));
    strictEqual(new Set(colors.slice(0, 3).map(item => item.color)).size, 3);
    ok(colors[3].background !== "rgba(0, 0, 0, 0)" && colors[3].line.includes("underline"));
    ok((await sample.textContent()).includes("貼り付けた文字"));
    // アカウントを作ると、パスワードを入れ直さなくても、ログインした状態で記事を書く画面に進める。
    await page.getByRole("button", { name: "アカウントを作成する" }).click();
    await page.locator('input[autocomplete="username"]').fill("newcomer");
    await page.locator("[data-auth] form").getByLabel("パスワード").fill("new-password-123");
    await page.getByRole("button", { name: "アカウントを作成", exact: true }).click();
    // ログインできたら、押した「記事を書く」の続きとして記事一覧が開く。
    await page.getByRole("heading", { name: "記事一覧" }).waitFor();
    strictEqual(await page.getByRole("button", { name: "新規作成" }).isVisible(), true);
    // アカウント設定にはユーザー名が出る。
    await menu(page, "account");
    await page.getByText("ログイン中のユーザー名：newcomer", { exact: true }).waitFor();
    // ログアウトした後は「記事を書く」を押していないので、ログインが必要という案内は出さない（説明と例文は出す）。
    await menu(page, "logout");
    await page.getByRole("heading", { name: "ログイン", exact: true }).waitFor();
    await page.locator("[data-login-sample]").waitFor();
    strictEqual(await page.getByText("記事を書くにはログインが必要です", { exact: true }).count(), 0);
  } finally { await close(); }
});

test("共有のダイアログ：一覧の共有アイコンから開き、URL を全文表示してコピーでき、Esc でアイコンへ戻る", { timeout: 60000 }, async t => {
  const { page, context, open, close } = await openHttpApp(t, { permissions: ["clipboard-read", "clipboard-write"] });
  try {
    await open("documents", { user: "alice" });
    // ヘッダーに「共有」はない。
    strictEqual(await page.locator(".app-header").getByRole("button", { name: "共有", exact: true }).count(), 0);
    strictEqual(await page.locator('[data-view="sharing"]').count(), 0);
    const opener = page.getByRole("button", { name: "「朝の散歩」を共有" });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "「朝の散歩」の共有" });
    await dialog.waitFor();
    strictEqual(await dialog.evaluate(element => element.matches(":modal")), true);
    await dialog.getByText(/URL を知る人は誰でも閲覧でき、転送を防げません/).waitFor();
    // select は共通のスタイル（文字の大きさ・高さ 44px 前後）で、ラベル・選択欄・ボタンが縦に並ぶ。
    const select = dialog.getByLabel("共有する内容");
    // 共有一覧の読み込みで高さが変わるとダイアログが中央に置き直されるので、読み込みを待ってから測る。
    await dialog.getByText("共有 URL は作成時のみ表示されます。", { exact: true }).waitFor();
    const box = await select.boundingBox();
    ok(box.height >= 40 && box.height <= 52, `select の高さ ${box.height}`);
    ok(parseFloat(await select.evaluate(element => getComputedStyle(element).fontSize)) >= 15);
    const create = dialog.getByRole("button", { name: "共有リンクを作成" });
    ok((await create.getAttribute("class")).includes("button--primary"));
    ok((await create.boundingBox()).y > box.y + box.height - 1, "選択欄の下にボタンがある");
    await create.click();
    const url = dialog.getByLabel("共有 URL（この画面で控えてください）");
    // 欄はダイアログの幅いっぱいに広がり、コピーのボタンはその下に置かれる。
    const widths = await url.evaluate(element => ({ field: element.clientWidth, dialog: element.closest("dialog").clientWidth }));
    ok(widths.field > widths.dialog * 0.8, `共有 URL の欄が狭い: ${JSON.stringify(widths)}`);
    await url.waitFor();
    const text = await url.inputValue();
    ok(/#share=[A-Za-z0-9_-]{43}$/.test(text));
    // 全文が見える（折り返して、欄の中でスクロールしない）。
    ok(await url.evaluate(element => element.scrollHeight <= element.clientHeight + 1), "URL が欄に収まっていない");
    await dialog.getByRole("button", { name: "コピー", exact: true }).click();
    await dialog.getByText("共有 URL をコピーしました。").waitFor();
    strictEqual(await page.evaluate(() => navigator.clipboard.readText()), text);
    // 共有の一覧と、危険の見た目の「共有を停止」。
    const stop = dialog.getByRole("button", { name: /有効の共有を停止/ }).first();
    ok((await stop.getAttribute("class")).includes("button--danger"));
    // Esc で閉じ、フォーカスが共有アイコンに戻る。
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    strictEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "「朝の散歩」を共有");
    // #sharing は記事を書く画面（記事一覧）に転送される。
    await page.goto(page.url().replace(/#.*$/, "") + "#sharing");
    await page.getByRole("heading", { name: "記事一覧" }).waitFor();
    strictEqual(await page.evaluate(() => location.hash), "#documents");
    await context.clearPermissions();
  } finally { await close(); }
});

test("共有のダイアログ（390px）：開いたら見出しにフォーカスがあり、下までスクロールしても右上の閉じるボタンで閉じられる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 390, height: 844 } });
  try {
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "「朝の散歩」を共有" }).click();
    const dialog = page.getByRole("dialog", { name: "「朝の散歩」の共有" });
    await dialog.waitFor();
    await dialog.getByText("共有 URL は作成時のみ表示されます。", { exact: true }).waitFor();
    // 最初のフォーカスは閉じるボタンではなく、ダイアログの見出し（読み上げでダイアログの名前が分かり、Tab で操作へ進める）。
    strictEqual(await page.evaluate(() => document.activeElement?.tagName + ":" + document.activeElement?.textContent), "H2:「朝の散歩」の共有");
    // 見出しの行は、スクロールしていないときに下の説明に重ならない（上に残す仕組みでずれない）。
    const gap = await dialog.evaluate(element => element.querySelector(".share-dialog__head + p").getBoundingClientRect().top - element.querySelector(".share-dialog__head").getBoundingClientRect().bottom);
    ok(gap >= 0, `見出しの行が説明に ${-gap}px 重なる`);
    await dialog.getByRole("button", { name: "共有リンクを作成" }).click();
    await dialog.getByLabel("共有 URL（この画面で控えてください）").waitFor();
    await dialog.getByText(/共有リンクを作成しました/).waitFor();
    // ダイアログの中を一番下までスクロールしても、閉じるボタンは画面の中に見えていて押せる（Esc のない端末でも閉じられる）。
    ok(await dialog.evaluate(element => { element.scrollTop = element.scrollHeight; return element.scrollTop > 0; }), "ダイアログの中がスクロールしない");
    const closeButton = dialog.getByRole("button", { name: "閉じる", exact: true });
    const box = await closeButton.boundingBox();
    ok(box.y >= 0 && box.y + box.height <= 844 && box.width >= 44 && box.height >= 44, `閉じるボタンが見えない: ${JSON.stringify(box)}`);
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    strictEqual(hit, "閉じる", "閉じるボタンが前面にない");
    await closeButton.click();
    await dialog.waitFor({ state: "detached" });
    strictEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "「朝の散歩」を共有");
    // 横スクロールは出ない。
    strictEqual(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  } finally { await close(); }
});

test("アカウント設定の並びは ユーザー名 → プロフィール設定 → 保存とデータについて → ログアウト → 危険な操作で、表示名は 50 文字まで", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    // 画面上でログインしてユーザー名を表示する。
    await open("account");
    await page.locator('input[autocomplete="username"]').fill("alice");
    await page.locator("[data-auth] form").getByLabel("パスワード").fill(SAMPLE.password);
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    await page.getByRole("heading", { name: "アカウント設定", exact: true }).waitFor();
    await page.getByRole("heading", { name: "プロフィール設定" }).waitFor();
    const order = await page.evaluate(() => {
      const panel = document.querySelector('[data-view="account"]');
      const find = text => Array.from(panel.querySelectorAll("*")).find(element => element.children.length === 0 && element.textContent.trim().startsWith(text) && element.offsetParent !== null);
      const names = ["ログイン中のユーザー名：alice", "プロフィール設定", "保存とデータについて", "ログアウト", "危険な操作"];
      return names.map(name => { const element = find(name); return element ? element.getBoundingClientRect().top + scrollY : null; });
    });
    ok(order.every(value => value !== null), `見つからない項目: ${order}`);
    deepStrictEqual([...order].sort((a, b) => a - b), order, `並び順が違う: ${order}`);
    strictEqual(await page.getByLabel("表示名").getAttribute("maxlength"), "50");
    // 外部リンクの色は tenote の配色（#245d48）で、訪問済みも同じ。
    const link = page.getByRole("link", { name: "Neon セキュリティ情報" });
    strictEqual(await link.evaluate(element => getComputedStyle(element).color), "rgb(36, 93, 72)");
    // 再読み込みしても、サーバーが返す本人のユーザー名を出す。
    await page.reload();
    await page.getByText("ログイン中のユーザー名：alice", { exact: true }).waitFor();
    // サーバーがユーザー名を返さないとき（古いサーバー）は、「ログイン中です」とだけ出す。
    await page.evaluate(() => sessionStorage.setItem("tenote-fake-api-failures", "session-username"));
    await page.reload();
    await page.getByText("ログイン中です", { exact: true }).waitFor();
    // 「ログイン中です」は状態文とユーザー名の行で重ねて出さない。
    strictEqual(await page.getByText("ログイン中です", { exact: false }).count(), 1);
  } finally { await close(); }
});

test("画面の文言に「文書」「トピック」がなく、共有リンクが見つからないときの文に「公開」がない", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    const scan = async label => {
      const found = await page.evaluate(() => {
        const texts = [document.body.textContent];
        for (const element of document.querySelectorAll("[aria-label], [title], [placeholder]")) texts.push(element.getAttribute("aria-label"), element.getAttribute("title"), element.getAttribute("placeholder"));
        return texts.filter(Boolean).join("\n");
      });
      ok(!found.includes("文書"), `${label}: 「文書」がある`);
      ok(!found.includes("トピック"), `${label}: 「トピック」がある`);
    };
    for (const hash of ["feed", `article=${SAMPLE.walk}`, "account", "documents", "recovery"]) {
      for (const user of [null, "alice"]) {
        await open(hash, { user });
        await page.locator(".app-header").waitFor();
        await page.waitForTimeout(300);
        await scan(`${hash} ${user}`);
      }
    }
    // 編集画面と共有のダイアログ。
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "新規作成" }).click();
    await page.getByLabel("本文", { exact: true }).waitFor();
    await scan("編集画面");
    await page.getByRole("button", { name: "公開設定" }).click();
    await scan("公開設定");
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "「朝の散歩」を共有" }).click();
    await page.getByRole("dialog").waitFor();
    await scan("共有のダイアログ");
    // 共有ページ（有効・見つからない）。
    await open(`share=${SAMPLE.shareToken}`);
    await page.getByText("共有された執筆の記録です。", { exact: false }).waitFor();
    await scan("共有ページ");
    await open(`share=${"Z".repeat(43)}`);
    const missing = page.getByText("共有リンクが見つからないか、共有が停止されています。", { exact: true });
    await missing.waitFor();
    ok(!(await missing.textContent()).includes("公開"));
    await scan("共有ページ（見つからない）");
  } finally { await close(); }
});

test("記事ページ：戻るリンク、大きなタイトル、下の著者と日付、押せるタグ", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1280, height: 900 } });
  try {
    await open(`article=${SAMPLE.walk}`);
    const title = page.locator("h2.article-title", { hasText: "朝の散歩" });
    await title.waitFor();
    const back = page.getByRole("link", { name: "← フィードへ戻る" });
    strictEqual(await back.getAttribute("href"), "#feed");
    // 大きなタイトル（2rem 以上）で、著者と日付はタイトルの下にある。
    ok(parseFloat(await title.evaluate(element => getComputedStyle(element).fontSize)) >= 28);
    const byline = page.locator(".article-byline");
    const titleBox = await title.boundingBox();
    const bylineBox = await byline.boundingBox();
    ok(bylineBox.y >= titleBox.y + titleBox.height - 1, "著者と日付がタイトルの下にない");
    ok((await byline.textContent()).includes("あさの みどり"));
    ok(await byline.locator("time").getAttribute("datetime"));
    // タグを押すと、そのタグで絞り込んだフィードになる（選択中の印も同じ）。
    await page.locator(".article-tags").getByRole("button", { name: "#散歩" }).click();
    await page.getByRole("heading", { name: "#散歩 の記事" }).waitFor();
    strictEqual(await page.locator("[data-feed-tags]").getByRole("button", { name: "#散歩" }).getAttribute("aria-pressed"), "true");
    strictEqual(await page.locator("[data-feed-cards] .article-card").count(), 1);
    // 絞り込んだ状態で同じ記事を開くと、記事ページのタグも選択中になり、戻るリンクでフィードへ戻れる。
    await page.locator("[data-feed-cards]").getByRole("link", { name: "朝の散歩" }).click();
    strictEqual(await page.locator(".article-tags").getByRole("button", { name: "#散歩" }).getAttribute("aria-pressed"), "true");
    strictEqual(await page.locator(".article-tags").getByRole("button", { name: "#日記" }).getAttribute("aria-pressed"), "false");
    // 選択中の印「✓」はフィードのタグと同じで、読み上げの名前には入らない。
    const pressedTag = page.locator(".article-tags").getByRole("button", { name: "#散歩", exact: true });
    strictEqual(await pressedTag.count(), 1);
    ok((await pressedTag.evaluate(element => getComputedStyle(element, "::before").content)).includes("✓"), "選択中のタグに印がない");
    strictEqual(await page.locator(".article-tags").getByRole("button", { name: "#日記", exact: true }).evaluate(element => getComputedStyle(element, "::before").content), "none");
    await page.getByRole("link", { name: "← フィードへ戻る" }).click();
    await page.getByRole("heading", { name: /記事$/ }).first().waitFor();
    strictEqual(await page.evaluate(() => location.hash), "#feed");
    // 共有ページも同じタイトルの見た目で、戻るリンクとタグはない。
    await open(`share=${SAMPLE.shareToken}`);
    // 本文の Markdown にも同じ名前の見出しがあるので、タイトルはクラスで指す。
    const shared = page.locator("h2.article-title", { hasText: "朝の散歩" });
    await shared.waitFor();
    strictEqual(await shared.getAttribute("class"), "article-title");
    strictEqual(await page.getByRole("link", { name: "← フィードへ戻る" }).count(), 0);
  } finally { await close(); }
});

test("画面ごとの document.title と、記事を開いたときのタイトルへのフォーカス", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    const title = () => page.title();
    await open("feed");
    await page.locator("[data-feed-cards] .article-card").first().waitFor();
    strictEqual(await title(), "フィード – tenote");
    // 検索・タグで絞り込むと題名にも出る。
    // 検索欄が畳まれている幅（720px 未満）では、虫めがねのボタンで開く。
    if (!await page.getByLabel("記事検索").isVisible()) await page.locator("[data-search-toggle]").click();
    await page.getByLabel("記事検索").fill("散歩");
    await page.getByLabel("記事検索").press("Enter");
    await page.waitForFunction(() => document.title === "「散歩」の検索結果 – tenote");
    await page.locator("[data-feed-tags]").getByRole("button", { name: "#読書" }).click();
    await page.waitForFunction(() => document.title === "#読書 – tenote");
    // 記事：題名は記事のタイトルで、読み込めたらタイトルの見出し（tabindex=-1）にフォーカスが移る。
    await open(`article=${SAMPLE.walk}`);
    await page.waitForFunction(() => document.title === "朝の散歩 – tenote");
    const heading = page.locator("h2.article-title", { hasText: "朝の散歩" });
    strictEqual(await heading.getAttribute("tabindex"), "-1");
    strictEqual(await heading.evaluate(element => element === document.activeElement), true);
    // フィードの一覧から開いたときも同じ。
    await page.getByRole("link", { name: "← フィードへ戻る" }).click();
    await page.locator("[data-feed-cards]").getByRole("link", { name: "読書メモ：海辺の町" }).click();
    await page.waitForFunction(() => document.title === "読書メモ：海辺の町 – tenote");
    strictEqual(await page.evaluate(() => document.activeElement?.textContent), "読書メモ：海辺の町");
    // 読み込みの間に検索欄へ移って入力していたら、読み込めてもフォーカスを奪わない（入力が途中で途切れない）。
    await page.getByRole("link", { name: "← フィードへ戻る" }).click();
    await page.evaluate(() => sessionStorage.setItem("tenote-fake-api-article-delay", "1000"));
    await page.locator("[data-feed-cards]").getByRole("link", { name: "朝の散歩" }).click();
    const search = page.getByLabel("記事検索");
    await search.click();
    await page.keyboard.type("umi");
    await page.waitForFunction(() => document.title === "朝の散歩 – tenote");
    await page.locator("h2.article-title", { hasText: "朝の散歩" }).waitFor();
    strictEqual(await search.evaluate(element => element === document.activeElement), true, "読み込み後も検索欄にフォーカスがある");
    strictEqual(await search.inputValue(), "umi");
    await page.evaluate(() => sessionStorage.removeItem("tenote-fake-api-article-delay"));
    // 公開が停止されたか存在しない記事。
    await open("article=missing-article");
    await page.waitForFunction(() => document.title === "記事が見つかりません – tenote");
    // 未ログインのアカウントはログイン。
    await open("account");
    await page.waitForFunction(() => document.title === "ログイン – tenote");
    // ログイン中：アカウント設定・記事を書く・編集中・削除した記事。
    await open("account", { user: "alice" });
    await page.waitForFunction(() => document.title === "アカウント設定 – tenote");
    await page.locator('[data-view-button="documents"]').click();
    await page.waitForFunction(() => document.title === "記事を書く – tenote");
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    await page.waitForFunction(() => document.title === "朝の散歩 を編集 – tenote");
    // タイトルを書き換えると題名も追随し、空にすると「無題の記事」になる。
    await page.getByLabel("タイトル", { exact: true }).fill("");
    await page.waitForFunction(() => document.title === "無題の記事 を編集 – tenote");
    await page.getByLabel("タイトル", { exact: true }).fill("夜の散歩");
    await page.waitForFunction(() => document.title === "夜の散歩 を編集 – tenote");
    await page.getByRole("button", { name: "フィード", exact: true }).click();
    await page.waitForFunction(() => document.title === "フィード – tenote");
    await menu(page, "recovery");
    await page.waitForFunction(() => document.title === "削除した記事 – tenote");
    // 共有ページは共有された記事のタイトル。
    await open(`share=${SAMPLE.shareToken}`);
    await page.waitForFunction(() => document.title === "朝の散歩 – tenote");
  } finally { await close(); }
});

test("確認はブラウザー標準の confirm ではなく、アプリ内のダイアログで行う（破棄・ログアウト・公開・タグの更新・公開の取り消し・共有の停止・アカウントの削除）", { timeout: 120000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    // ブラウザー標準のダイアログ（confirm・alert）が出たら失敗にする。
    const native = [];
    page.on("dialog", dialog => { native.push(dialog.message()); void dialog.dismiss(); });
    const focusedName = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim());
    const dialogOf = confirmDialogOf(page);

    // 未保存のまま別の記事を開こうとする：ダイアログが出て、キャンセルで編集が残り、フォーカスは押したボタンへ戻る。
    await open("documents", { user: "alice" });
    const write = page.getByRole("button", { name: "記事を書く", exact: true });
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    const field = page.getByLabel("本文", { exact: true });
    await field.fill("書き換えた本文");
    await write.click();
    await dialogOf.waitFor();
    strictEqual(await dialogOf.evaluate(element => element.open), true);
    strictEqual(await focusedName(), "キャンセル", "元に戻せない操作はキャンセルから始める");
    // Esc でもキャンセルになり、押したボタンへフォーカスが戻る。
    await page.keyboard.press("Escape");
    await dialogOf.waitFor({ state: "detached" });
    strictEqual(await field.inputValue(), "書き換えた本文");
    strictEqual(await focusedName(), "記事を書く");
    await write.click();
    await answerConfirm(page, "cancel", DISCARD);
    strictEqual(await field.inputValue(), "書き換えた本文");
    // ツールバーの「← 記事一覧」も同じ確認で、承認すると一覧へ戻り、編集は破棄される。
    await page.getByRole("button", { name: "記事一覧へ戻る" }).click();
    await answerConfirm(page, "ok", DISCARD);
    await page.getByRole("button", { name: "新規作成" }).waitFor();
    strictEqual(await field.count(), 0);
    // 別の記事を開く操作（一覧の行）も、未保存なら確認する。
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    await field.fill("もう一度書き換え");
    await write.click();
    await answerConfirm(page, "ok", DISCARD);

    // 公開・タグの更新・公開の取り消し（保存済みの記事の公開設定のパネル）。
    await page.locator("[data-documents]").getByText("週末の計画", { exact: true }).first().click();
    await page.getByRole("button", { name: "公開設定", exact: true }).click();
    const panel = page.locator(".publication-controls");
    await panel.getByRole("button", { name: "記事を公開", exact: true }).click();
    await answerConfirm(page, "cancel", PUBLISH);
    strictEqual(await panel.getByText("公開しました。").count(), 0);
    await panel.getByRole("button", { name: "記事を公開", exact: true }).click();
    await answerConfirm(page, "ok", PUBLISH);
    await panel.getByText("公開しました。", { exact: true }).waitFor();
    await page.getByLabel("タグ（カンマ区切り・最大10個）").fill("週末");
    await panel.getByRole("button", { name: "タグを更新", exact: true }).click();
    await answerConfirm(page, "cancel", UPDATE_TAGS);
    await panel.getByRole("button", { name: "タグを更新", exact: true }).click();
    await answerConfirm(page, "ok", UPDATE_TAGS);
    await panel.getByText("公開しました。", { exact: true }).waitFor();
    await panel.getByRole("button", { name: "公開を取り消す" }).click();
    await answerConfirm(page, "cancel", UNPUBLISH);
    strictEqual(await page.locator('[data-publication-badge="published"]').count(), 1);
    await panel.getByRole("button", { name: "公開を取り消す" }).click();
    await answerConfirm(page, "ok", UNPUBLISH);
    await page.locator('[data-publication-badge="draft"]').waitFor();

    // 共有の停止：ダイアログの中から開く確認も、閉じたら共有ダイアログのボタンへ戻る。
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "「朝の散歩」を共有" }).click();
    await page.getByRole("button", { name: /有効の共有を停止/ }).click();
    await answerConfirm(page, "cancel", { title: "この共有リンクを停止しますか？", confirmLabel: "共有を停止", danger: true });
    strictEqual(await page.getByRole("dialog", { name: "「朝の散歩」の共有" }).isVisible(), true);
    strictEqual((await focusedName()).includes("共有を停止"), true);
    await page.getByRole("button", { name: /有効の共有を停止/ }).click();
    await answerConfirm(page, "ok", { title: "この共有リンクを停止しますか？" });
    await page.getByText("共有を停止しました。", { exact: true }).waitFor();

    // ログアウトの確認（未保存の編集があるとき）とアカウントの削除。
    await page.getByRole("button", { name: "閉じる", exact: true }).click();
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    await field.fill("ログアウト前の変更");
    await menu(page, "logout");
    await answerConfirm(page, "cancel", SIGN_OUT);
    strictEqual(await field.inputValue(), "ログアウト前の変更");
    strictEqual(await focusedName(), "アカウント");
    await menu(page, "account");
    await page.getByRole("button", { name: "アカウント削除へ進む" }).click();
    // サーバーから本人のユーザー名が分かるときは、削除フォームにユーザー名の欄を出さない。
    strictEqual(await page.getByLabel("本人確認のためユーザー名も入力").isVisible(), false);
    await page.getByLabel("本人確認のため現在のパスワードを入力").fill(SAMPLE.password);
    // 未保存の編集が残っているので、確認は1回だけ。ログアウトの確認は出さず、削除の確認の文に未保存の変更が失われると書く。
    await page.getByRole("button", { name: "アカウントと保存データを削除" }).click();
    await dialogOf.waitFor();
    ok((await dialogOf.locator("p").textContent()).startsWith("保存していない変更も失われます。"));
    await answerConfirm(page, "cancel", DELETE_ACCOUNT);
    strictEqual(await page.getByText("アカウントと保存データを削除しました。").count(), 0);
    deepStrictEqual(native, [], "ブラウザー標準のダイアログ（confirm・alert）は出さない");
    // 未保存の編集を残したままの再読み込みでは、ブラウザー標準の警告（beforeunload）は残す。ここから先は受け入れて進む。
    page.removeAllListeners("dialog");
    page.on("dialog", dialog => { strictEqual(dialog.type(), "beforeunload"); void dialog.accept(); });
    // ユーザー名が分からない状態（ユーザー名を返さないサーバー）でも、ユーザー名を入力して削除できる。
    await open("account", { user: "alice" });
    await page.evaluate(() => sessionStorage.setItem("tenote-fake-api-failures", "session-username"));
    await page.reload();
    await page.getByRole("button", { name: "アカウント削除へ進む" }).click();
    await page.getByLabel("本人確認のためユーザー名も入力").fill("alice");
    await page.getByLabel("本人確認のため現在のパスワードを入力").fill(SAMPLE.password);
    await page.getByRole("button", { name: "アカウントと保存データを削除" }).click();
    await answerConfirm(page, "ok", DELETE_ACCOUNT);
    await page.getByText("アカウントと保存データを削除しました。", { exact: true }).waitFor();
  } finally { await close(); }
});

test("favicon：t. のロゴの SVG を link で示し、/favicon.svg を取得でき、ビルドの dist に入る", { timeout: 60000 }, async t => {
  const { page, open, origin, close } = await openHttpApp(t);
  try {
    await open("feed");
    const link = page.locator('link[rel="icon"]');
    strictEqual(await link.getAttribute("type"), "image/svg+xml");
    strictEqual(await link.getAttribute("href"), "/favicon.svg");
    const response = await page.request.get(`${origin}/favicon.svg`);
    strictEqual(response.status(), 200);
    ok((response.headers()["content-type"] ?? "").includes("svg"));
    const svg = await response.text();
    ok(svg.includes("<svg") && svg.includes("#245d48") && svg.includes("#bd714f"), "濃い緑の t とテラコッタの . がある");
    // 本番の index.html にも同じ link があり、Vite のビルドが public/ をそのまま dist に出す。
    const index = await readFile(new URL("../../index.html", import.meta.url), "utf8");
    ok(index.includes('rel="icon"') && index.includes('href="/favicon.svg"'));
    ok(await readFile(new URL("../../public/favicon.svg", import.meta.url), "utf8") === svg);
  } finally { await close(); }
});

test("ブラウザーの戻るで画面が変わったら、開いたままの確認ダイアログと共有のダイアログは閉じ、編集は破棄されない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed", { user: "alice" });
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    const field = page.getByLabel("本文", { exact: true });
    await field.fill("戻るで残る本文");
    await page.getByRole("button", { name: /記事一覧へ戻る/ }).click();
    await confirmDialogOf(page).waitFor();
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => document.querySelectorAll("dialog[data-confirm-dialog]").length === 0);
    // 画面はフィードになり、「記事を書く」で戻ると、未保存の編集がそのまま残っている（破棄されていない）。
    await page.waitForFunction(() => location.hash === "#feed");
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    strictEqual(await field.inputValue(), "戻るで残る本文");
    // 共有のダイアログも、戻るで記事一覧の画面を離れたら閉じる（フィードの上に残さない）。
    await open("feed", { user: "alice" });
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "「朝の散歩」を共有" }).click();
    await page.getByRole("dialog", { name: "「朝の散歩」の共有" }).waitFor();
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => location.hash === "#feed");
    await page.locator("[data-share-dialog]").waitFor({ state: "detached" });
  } finally { await close(); }
});
