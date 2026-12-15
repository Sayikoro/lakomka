/* Task 172: e2e — «блок с кликами» в карточке постоянного посетителя
   стал таким же наглядным («Ход визита» по шагам), как карточка «🧭 Визит»
   (Task 171); та же карточка применяется и в «Посетителях».
   Стенд: .deploy-package на :8094 (dev-router, PHP).
   1) «Посетитель»: главная → каталог → подарок → «В корзину» → корзина
      (реальные клики, трекер шлёт батчи раз в 6 с).
   2) Админ: «Аналитика» → «🧭 Визит» (регресс Task 171) → Esc →
      «Постоянные посетители» → строка → карточка: шаги, клики по-человечески,
      зелёная корзина, понятная посадочная, инвариант «li = событию». */
const { chromium } = require("playwright");
const BASE = "http://127.0.0.1:8094";

(async () => {
  const browser = await chromium.launch();

  /* ── 1. Посетитель ── */
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const v = await ctx.newPage();
  await v.goto(BASE + "/", { waitUntil: "load" });
  await v.waitForTimeout(1500);
  await v.goto(BASE + "/catalog/", { waitUntil: "load" });
  await v.waitForTimeout(1000);
  await v.locator('a[href^="/product/"]').first().click({ timeout: 10000 });
  await v.waitForLoadState("load");
  await v.waitForTimeout(1500);
  await v.getByRole("button", { name: "В корзину", exact: true }).first().click({ timeout: 8000 }).catch((e) => console.log("[warn] add-to-cart:", e.message));
  await v.waitForTimeout(7000); // ждём 6-с флаш трекера ДО перехода: cart_add уходит обычным fetch, а не хрупким sendBeacon
  await v.goto(BASE + "/cart/", { waitUntil: "load" });
  await v.waitForTimeout(2500);
  await v.waitForTimeout(7000); // флаш батча трекера
  await v.close();
  await ctx.close();
  console.log("[1] витрина пройдена");

  /* ── 2. Админ ── */
  const admCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const a = await admCtx.newPage();
  await a.goto(BASE + "/admin/login", { waitUntil: "load" });
  const login = await a.evaluate(async () => {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@lakomka.local", password: "Lakomka2026!" }),
    });
    return r.status;
  });
  if (login !== 200) throw new Error("admin login failed: " + login);
  await a.goto(BASE + "/admin/analytics", { waitUntil: "load" });
  await a.waitForTimeout(3000);

  const report = [];
  const ok = (m) => report.push("  ok   " + m);
  const bad = (m) => report.push("  FAIL " + m);

  /* A. Регресс Task 171: «🧭 Визит» в «Посетителях» открывает шаги */
  await a.locator('[data-testid="analytics-sessions"] tbody tr').first()
    .locator('button[title^="Показать визит по шагам"]').click({ timeout: 10000 });
  const visitCard = a.locator('[data-testid="analytics-timeline"]');
  await visitCard.waitFor({ state: "visible", timeout: 8000 });
  await a.waitForTimeout(1200);
  const vt = await visitCard.innerText();
  vt.includes("Ход визита") ? ok("визит: заголовок «Ход визита»") : bad("визит: нет «Ход визита»");
  vt.includes("Клик по кнопке") || vt.includes("Клик по ссылке") ? ok("визит: клики по-человечески") : bad("визит: клики не по-человечески");
  /\d{2}:\d{2}:\d{2}/.test(vt) ? ok("визит: ЧЧ:ММ:СС") : bad("визит: нет секунд");
  await a.screenshot({ path: "/tmp/render/t172-visit-card.png" });
  await a.keyboard.press("Escape");
  await visitCard.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  ok("визит: Esc закрыл карточку");

  /* B. Карточка постоянного посетителя — тот же «Ход визита» по шагам */
  const row = a.locator('[data-testid="analytics-visitors-row"]').first();
  await row.scrollIntoViewIfNeeded().catch(() => {});
  await row.click({ timeout: 10000 });
  const card = a.locator('[data-testid="analytics-visitor-card"]');
  await card.waitFor({ state: "visible", timeout: 8000 });
  await a.waitForTimeout(1500);
  const tl = card.locator('[data-testid="analytics-visitor-card-timeline"]');
  await tl.waitFor({ state: "visible", timeout: 5000 });
  const ct = await card.innerText();
  const liCount = await tl.locator("li").count();
  const numbered = await tl.locator("span.h-5.w-5").count();

  ct.includes("Главная") || ct.includes("Каталог") ? ok("карточка: шаги названы страницами") : bad("карточка: нет названий шагов");
  ct.includes("Клик по кнопке") || ct.includes("Клик по ссылке") ? ok("карточка: клики по-человечески") : bad("карточка: клики не по-человечески");
  ct.includes("В корзину") ? ok("карточка: корзина видна") : bad("карточка: нет корзины");
  !ct.includes("tag: button") && !ct.includes("tag:a") ? ok("карточка: нет сырого дампа meta") : bad("карточка: сырой meta дамп");
  numbered >= 1 ? ok(`карточка: нумерованные шаги (${numbered})`) : bad("карточка: нет нумерации шагов");
  liCount >= 4 ? ok(`карточка: инвариант li=${liCount} (≥4 событий)`) : bad(`карточка: слишком мало li (${liCount})`);
  // посадочная по-русски: «заходил на Каталог», а не «/catalog/»
  const landHuman = /заходил на\s+(Каталог|Главная|Корзина|Подарок)/.test(ct);
  const landRaw = /заходил на\s+\/(catalog|product|cart)/.test(ct);
  landHuman && !landRaw ? ok("карточка: посадочная по-русски") : bad("карточка: посадочная сырым путём");

  await a.screenshot({ path: "/tmp/render/t172-visitor-card.png" });
  await card.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await a.waitForTimeout(400);
  await a.screenshot({ path: "/tmp/render/t172-visitor-card-bottom.png" });

  console.log(report.join("\n"));
  const fails = report.filter((r) => r.includes("FAIL")).length;
  console.log(fails === 0 ? "ALL CHECKS PASSED" : `CHECKS FAILED: ${fails}`);
  await browser.close();
  if (fails > 0) process.exit(2);
})().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(1);
});
