import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";
import { answerConfirm, DISCARD, SIGN_OUT } from "./confirm-helpers.mjs";

test("キーボードだけで記事の作成・編集・保存・削除と表示の確認・書き出し・ログアウトを行える", { timeout: 60000 }, async (t) => {
  const { page, mount, focused, close } = await openApp(t);
  try {
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const field = page.getByLabel("本文");
    const tab = async (name, times = 1) => {
      for (let index = 0; index < times; index++) await page.keyboard.press("Tab");
      strictEqual(await focused(), name);
    };
    const back = async (name, times = 1) => {
      for (let index = 0; index < times; index++) await page.keyboard.press("Shift+Tab");
      strictEqual(await focused(), name);
    };

    await mount();
    strictEqual(await focused(), "body");

    // Tab で「新規作成」へ移動し、Enter で作る。作成直後に本文へフォーカスが移り、そのまま入力できる。
    await page.locator(".app-header h1 a").focus();
    strictEqual(await focused(), "tenote");
    await tab("フィード");
    await tab("記事を書く");
    await tab("アカウント");
    await tab("記事検索");
    await tab("検索");
    await tab("新規作成");
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "本文");
    await page.keyboard.type("abc");
    strictEqual(await field.inputValue(), "abc");
    // 元に戻す・やり直しは本文へのショートカットで行える。
    await page.keyboard.press(`${modifier}+z`);
    strictEqual(await field.inputValue(), "ab");
    await page.keyboard.press(`${modifier}+Shift+z`);
    strictEqual(await field.inputValue(), "abc");

    // 別の画面へ移って戻っても、編集中の本文は残る（キーボードだけで切り替える）。
    await page.locator('[data-view-button="feed"]').focus();
    await page.keyboard.press("Enter");
    strictEqual(await field.isVisible(), false);
    await page.locator('[data-view-button="documents"]').focus();
    await page.keyboard.press("Enter");
    strictEqual(await field.inputValue(), "abc");
    await field.focus();

    // ツールバーの「…」を Enter で開くと、フォーカスが「テキストを書き出す」へ移る。Enter で書き出すとメニューが閉じ、フォーカスは「…」へ戻る。
    // Esc でも閉じて、フォーカスは「…」へ戻る。
    const moreButton = page.getByRole("button", { name: "その他", exact: true });
    await moreButton.focus();
    strictEqual(await moreButton.getAttribute("aria-expanded"), "false");
    await page.keyboard.press("Enter");
    strictEqual(await moreButton.getAttribute("aria-expanded"), "true");
    strictEqual(await focused(), "テキストを書き出す");
    await page.keyboard.press("Escape");
    strictEqual(await moreButton.getAttribute("aria-expanded"), "false");
    strictEqual(await focused(), "その他");
    await page.keyboard.press("Enter");
    const download = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    strictEqual(await (await download).suggestedFilename(), "無題.txt");
    strictEqual(await moreButton.getAttribute("aria-expanded"), "false");
    strictEqual(await focused(), "その他");

    // 本文欄の右上の「詳しく」と「入力の色」にも Tab で移れる。
    // 切り替えは Space と Enter で操作でき、本文は変えない。「詳しく」は Enter で開閉する。
    await field.focus();
    await back("入力の色");
    await back("詳しく（入力の色）");
    const more = page.getByRole("button", { name: "詳しく（入力の色）", exact: true });
    await page.keyboard.press("Enter");
    strictEqual(await more.getAttribute("aria-expanded"), "true");
    // 表示の確認は文字で行える。見出しから限界・凡例・範囲へ移動でき、各範囲の前に区分が書かれている。
    const details = page.locator('[data-attribute-toggle="editor"] [data-attribute-details]');
    deepStrictEqual(await details.getByRole("heading").allTextContents(), ["表示の限界", "凡例", "範囲ごとの表示"]);
    const shown = await details.locator("[data-attribute-ranges] > li").evaluateAll(items => items.map(item => ({
      label: item.firstElementChild.textContent, text: item.lastElementChild.textContent,
    })));
    strictEqual(shown.map(item => item.text).join(""), "abc");
    strictEqual(shown[0].label, "直接入力・速度：不明：");
    for (const item of shown.slice(1)) strictEqual(/^直接入力・速度：(速い|普通|遅い|不明)：$/.test(item.label), true);
    strictEqual(await details.getByText("表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。", { exact: true }).count(), 1);
    await page.keyboard.press("Enter");
    strictEqual(await more.getAttribute("aria-expanded"), "false");
    await tab("入力の色");
    const colors = page.getByRole("switch", { name: "入力の色", exact: true });
    strictEqual(await colors.getAttribute("aria-checked"), "true");
    await page.keyboard.press("Space");
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    // 単色にすると「詳しく」は隠れ、Tab の移動先にも入らない。
    await tab("本文");
    await back("入力の色");
    await back("タイトル");
    await tab("入力の色");
    await page.keyboard.press("Enter");
    strictEqual(await colors.getAttribute("aria-checked"), "true");
    strictEqual(await focused(), "入力の色");
    strictEqual(await field.inputValue(), "abc");

    // タイトルを入力し、ツールバーの「保存」へ Shift+Tab で戻って Enter で保存する（ツールバーは編集画面の先頭にある）。
    await back("詳しく（入力の色）");
    await back("タイトル");
    await page.keyboard.type("鍵盤の記事");
    await page.getByText("未保存の変更があります。", { exact: true }).waitFor();
    await back("その他");
    await back("保存");
    await page.keyboard.press("Enter");
    await page.getByText("保存しました。", { exact: true }).waitFor();
    strictEqual(await focused(), "保存");

    // 一覧の最後の行の「新規作成」へ戻り、Enter で別の記事を作る。本文でショートカットを押しても保存できる。
    await back("プレビュー");
    await back("新規作成");
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "本文");
    strictEqual(await field.inputValue(), "");
    await page.keyboard.type("second");
    await page.keyboard.press(`${modifier}+s`);
    await page.getByText("保存しました。", { exact: true }).waitFor();
    strictEqual(await focused(), "本文");

    // 一覧の「削除」を Enter で押すと確認になり、取り消せる。元に戻せない操作なので、フォーカスは「キャンセル」へ移る。
    await back("タイトル", 3);
    await back("その他");
    await back("保存");
    await back("プレビュー");
    await back("新規作成");
    await back("「鍵盤の記事」を削除");
    await page.keyboard.press("Enter");
    await page.getByText("「鍵盤の記事」を削除しますか？ 削除後は復元できません。", { exact: true }).waitFor();
    strictEqual(await focused(), "キャンセル");
    await page.keyboard.press("Enter");
    strictEqual(await page.getByRole("button", { name: "鍵盤の記事", exact: true }).count(), 1);
    strictEqual(await focused(), "「鍵盤の記事」を削除");
    // もう一度押すと確認になり、Esc で取り消せる。
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "キャンセル");
    await page.keyboard.press("Escape");
    strictEqual(await page.getByText("「鍵盤の記事」を削除しますか？ 削除後は復元できません。", { exact: true }).count(), 0);
    strictEqual(await focused(), "「鍵盤の記事」を削除");
    // もう一度押し、Shift+Tab で「削除する」へ戻って確定すると一覧から消え、フォーカスは「新規作成」へ移る。
    await page.keyboard.press("Enter");
    await page.keyboard.press("Shift+Tab");
    strictEqual(await focused(), "削除する");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "鍵盤の記事", exact: true }).waitFor({ state: "detached" });
    strictEqual(await focused(), "新規作成");

    // 開いている記事に保存していない変更があるまま別の記事を作るときは確認を求められる。
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "本文");
    await page.keyboard.type("x");
    await back("タイトル", 3);
    await back("その他");
    await back("保存");
    await back("プレビュー");
    await back("新規作成");
    await page.keyboard.press("Enter");
    await answerConfirm(page, "cancel", DISCARD);
    // 閉じたら、押した「新規作成」へフォーカスが戻る。
    strictEqual(await focused(), "新規作成");
    strictEqual(await field.inputValue(), "x");
    await page.keyboard.press("Enter");
    await answerConfirm(page, "ok", DISCARD);
    strictEqual(await focused(), "本文");
    strictEqual(await field.inputValue(), "");

    // Shift+Tab で「ログアウト」へ戻り、Enter でログアウトする。確認をキャンセルすると編集は保たれる。
    await page.keyboard.type("next");
    await back("タイトル", 3);
    await back("その他");
    await back("保存");
    await back("プレビュー");
    await back("新規作成");
    // 無題の記事は、本文の冒頭が名前になる。
    await back("「無題の記事：second」を削除");
    await back("無題の記事：second");
    await back("検索");
    await back("記事検索");
    await back("アカウント");
    // Enter でアカウントのメニューを開き、Tab で項目へ進み、Enter で「ログアウト」を選ぶ。
    const account = page.locator('[data-view-button="account"]');
    strictEqual(await account.getAttribute("aria-expanded"), "false");
    await page.keyboard.press("Enter");
    strictEqual(await account.getAttribute("aria-expanded"), "true");
    await tab("アカウント設定");
    await tab("ログアウト");
    await page.keyboard.press("Enter");
    await answerConfirm(page, "cancel", SIGN_OUT);
    // 項目を選ぶとメニューが閉じ、フォーカスはアカウントのボタンへ戻る。確認をキャンセルすると編集は保たれる。
    strictEqual(await focused(), "アカウント");
    strictEqual(await account.getAttribute("aria-expanded"), "false");
    strictEqual(await field.inputValue(), "next");
    // Esc で閉じてもフォーカスはボタンに戻る。
    await page.keyboard.press("Enter");
    await tab("アカウント設定");
    await page.keyboard.press("Escape");
    strictEqual(await focused(), "アカウント");
    strictEqual(await account.getAttribute("aria-expanded"), "false");
    // 確認すると編集欄が閉じ、ログイン欄の最初の入力欄へフォーカスが移る。
    await page.keyboard.press("Enter");
    await tab("アカウント設定");
    await tab("ログアウト");
    await page.keyboard.press("Enter");
    await answerConfirm(page, "ok", SIGN_OUT);
    await page.getByLabel("メールアドレス").waitFor();
    strictEqual(await field.count(), 0);
    strictEqual(await focused(), "メールアドレス");

    // ログインすると、一覧が揃った後に「新規作成」へフォーカスが移る。
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByLabel("メールアドレス").focus();
    await page.keyboard.type("test@example.invalid");
    await tab("パスワード");
    await page.keyboard.type("test-password");
    await tab("ログイン");
    await page.keyboard.press("Enter");
    await page.getByText(/test@example.invalid でログイン中/).waitFor({ state: "attached" });
    await page.getByRole("button", { name: "無題の記事：second", exact: true }).waitFor();
    strictEqual(await focused(), "新規作成");
    await back("「無題の記事：second」を削除");
    await back("無題の記事：second");
    await page.keyboard.press("Enter");
    // 保存先から読み込んだ後に編集画面が開き、本文へフォーカスが移る。
    await field.waitFor();
    strictEqual(await focused(), "本文");
    strictEqual(await field.inputValue(), "second");
  } finally {
    await close();
  }
});
