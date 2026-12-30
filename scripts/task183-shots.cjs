/* Task 183 скриншоты/e2e: «Продажи подарков завершены».
 * Через админ-API на стенде включается sales_disabled=1, затем проверяется:
 * круглые кнопки «В корзину» каталога видны, но гаснут (grayscale, opacity,
 * aria-disabled); клик НЕ добавляет товар в корзину — из кнопки всплывает
 * блоб «продажи закончились» (текст из реестра текстов) и тает; то же на
 * странице товара (AddToCart) и в модалке быстрого просмотра; мобильный
 * каталог. Затем флаг возвращается, витрина оживает: гашения нет, клик
 * снова кладёт товар в корзину. Кадры: каталог погасший, каталог с блобом,
 * страница товара с блобом, быстрый просмотр с блобом, мобильный, админка
 * с галочкой, каталог после возврата.
 * Запуск: node scripts/task183-shots.cjs [BASE] [директория]
 *   BASE по умолчанию http://127.0.0.1:3210 (next dev + PHP API :8000).
 *   Админ: ADMIN_LOGIN/ADMIN_PASS (по умолчанию admin@lakomka.local). */
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.argv[2] || "http://127.0.0.1:3210";
const OUT = process.argv[3] || "/tmp/t183-shots";
const ADMIN_LOGIN = process.env.ADMIN_LOGIN || "admin@lakomka.local";
const ADMIN_PASS = process.env.ADMIN_PASS || "Lakomka2026!";
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

const cartLines = (page) =>
  page.evaluate(() => {
    try {
      const raw = JSON.parse(localStorage.getItem("lakomka-cart") || "{}");
      return (raw.state && raw.state.lines ? raw.state.lines : []).length;
    } catch {
      return -1;
    }
  });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  const api = async (path, opts = {}) =>
    ctx.request.fetch(BASE + path, {
      ...opts,
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    });
  /* Playwright request.fetch принимает data (не body) — иначе POST уходит
     пустым и логин/сохранение отвечают 422 «Invalid JSON». */
  const apiPost = (path, data) =>
    api(path, { method: "POST", data: JSON.stringify(data) });

  /* ── 0. Подготовка: админ-логин, исходные значения, флаг ON ── */
  const login = await apiPost("/api/auth/login", {
    email: ADMIN_LOGIN,
    password: ADMIN_PASS,
  });
  login.status() === 200 ? ok("админ-логин на стенде") : bad(`админ-логин: HTTP ${login.status()}`);

  const cur = await api("/api/admin/settings");
  const curData = (await cur.json()).data ?? {};
  const origSales = curData.sales_disabled ?? "0";
  const origQuick = curData.quick_view_enabled ?? "1";
  ok(`исходные значения: sales_disabled=${origSales}, quick_view_enabled=${origQuick}`);

  const pub = await api("/api/settings/public");
  const blobText =
    ((await pub.json()).data?.texts ?? {}).sales_closed_blob ||
    "Продажи подарков закончились";

  let on = false;
  for (let i = 0; i < 5 && !on; i++) {
    const postRes = await apiPost("/api/admin/settings", {
      sales_disabled: "1",
      quick_view_enabled: "1",
    });
    if (postRes.status() !== 200) {
      bad(`POST sales_disabled=1: HTTP ${postRes.status()} (повтор)`);
      await new Promise((r) => setTimeout(r, 800));
      continue;
    }
    const pub2 = await api("/api/settings/public");
    on = ((await pub2.json()).data ?? {}).sales_disabled === true;
    if (!on) await new Promise((r) => setTimeout(r, 600));
  }
  on ? ok("флаг включён: /api/settings/public отдаёт sales_disabled=true") : bad("бэкенд не отдал sales_disabled=true");

  /* ── 1. Каталог: кнопки гаснут ── */
  await page.goto(BASE + "/catalog/", { waitUntil: "load", timeout: 90000 });
  let dim = 0;
  try {
    await page.waitForSelector("button.sales-off-btn", { timeout: 20000 });
    dim = await page.locator("button.sales-off-btn").count();
  } catch {}
  dim >= 3 ? ok(`кнопки «В корзину» погасли (${dim} шт.)`) : bad(`погасших кнопок мало: ${dim}`);
  /* transition-all 150ms: computed-стили пробуем после окончания перехода */
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => {
    const b = document.querySelector("button.sales-off-btn");
    if (!b) return {};
    const cs = getComputedStyle(b);
    return { filter: cs.filter, opacity: cs.opacity, cursor: cs.cursor, aria: b.getAttribute("aria-disabled") };
  });
  st.filter === "grayscale(1)" ? ok("computed filter: grayscale(1)") : bad(`filter=${st.filter}`);
  st.opacity === "0.55" ? ok("computed opacity: 0.55 (видна, но приглушена)") : bad(`opacity=${st.opacity}`);
  st.cursor === "not-allowed" ? ok("cursor: not-allowed") : bad(`cursor=${st.cursor}`);
  st.aria === "true" ? ok("aria-disabled=true для скринридеров") : bad(`aria-disabled=${st.aria}`);
  await page.screenshot({ path: OUT + "/1-catalog-dimmed.png" });

  /* ── 2. Клик: блоб вместо добавления ── */
  const before = await cartLines(page);
  /* aria-disabled=true: Playwright считает такой элемент неактивным и
     требует force — настоящий браузер клик пропускает (блоб на клике). */
  await page.locator("button.sales-off-btn").first().click({ force: true });
  let blobVisible = false;
  try {
    await page.waitForSelector('[data-testid="sales-blob"]', { timeout: 3000 });
    blobVisible = true;
  } catch {}
  blobVisible ? ok("клик по погасшей кнопке: блоб всплыл") : bad("блоб не появился");
  const blobSt = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="sales-blob"]');
    if (!b) return {};
    const cs = getComputedStyle(b);
    return { text: b.textContent.trim(), pe: cs.pointerEvents, pos: cs.position, op: cs.opacity };
  });
  blobSt.text === blobText
    ? ok(`текст блоба из реестра: «${blobSt.text}»`)
    : bad(`текст блоба: «${blobSt.text}» (ожидалось «${blobText}»)`);
  blobSt.pe === "none" ? ok("блоб не перехватывает клики") : bad(`pointer-events=${blobSt.pe}`);
  blobSt.pos === "absolute" ? ok("блоб привязан к кнопке") : bad(`position=${blobSt.pos}`);
  /* Анимация стартует с opacity 0 (кадр 0%) — даём ей раздуться (14% → 1) */
  await page.waitForTimeout(350);
  const blobOp = await page.evaluate(() =>
    Number(getComputedStyle(document.querySelector('[data-testid="sales-blob"]') ?? document.body).opacity || 0),
  );
  blobOp > 0.5 ? ok(`блоб надулся (анимация идёт, opacity=${blobOp.toFixed(2)})`) : bad(`opacity блоба ${blobOp}`);
  (await cartLines(page)) === before
    ? ok("товар в корзину НЕ добавлен (сезон закрыт)")
    : bad("клик добавил товар при закрытом сезоне");
  await page.screenshot({ path: OUT + "/2-catalog-blob.png" });

  /* ── 3. Повторный клик: анимация перезапускается; блоб тает ── */
  await page.locator("button.sales-off-btn").first().click({ force: true });
  await page.waitForTimeout(400);
  const still = await page.locator('[data-testid="sales-blob"]').count();
  still === 1 ? ok("повторный клик перезапускает блоб") : bad(`блобов на экране: ${still}`);
  let melted = false;
  try {
    await page.waitForSelector('[data-testid="sales-blob"]', { state: "detached", timeout: 5000 });
    melted = true;
  } catch {}
  melted ? ok("блоб растаял и снят с DOM") : bad("блоб не тает");

  /* ── 4. Страница товара: AddToCart гаснет, блоб ── */
  const href = await page.evaluate(() =>
    [...document.querySelectorAll("a[href^='/product/']")][0]?.getAttribute("href") || ""
  );
  href ? ok(`первый товар: ${href}`) : bad("не нашли ссылку на товар в каталоге");
  if (href) {
    await page.goto(BASE + href, { waitUntil: "load", timeout: 90000 });
    let pDim = false;
    try {
      await page.waitForSelector("button.sales-off-btn", { timeout: 20000 });
      pDim = true;
    } catch {}
    pDim ? ok("страница товара: кнопка «В корзину» погасла") : bad("страница товара: кнопка не погасла");
    const qtyNotDim = await page.evaluate(
      () => ![...document.querySelectorAll("button")].some((b) => b.className.includes("sales-off-btn") && (b.textContent.trim() === "−" || b.textContent.trim() === "+")),
    );
    qtyNotDim ? ok("кнопки количества остаются активными") : bad("кнопки количества погасли — слишком широко");
    const pBefore = await cartLines(page);
    await page.locator("button.sales-off-btn").first().click({ force: true });
    let pBlob = false;
    try {
      await page.waitForSelector('[data-testid="sales-blob"]', { timeout: 3000 });
      pBlob = true;
    } catch {}
    pBlob ? ok("страница товара: клик всплывает блобом") : bad("страница товара: блоба нет");
    (await cartLines(page)) === pBefore
      ? ok("страница товара: корзина не изменилась")
      : bad("страница товара: товар добавился");
    await page.screenshot({ path: OUT + "/3-product-blob.png" });

    /* ── 5. Быстрый просмотр из каталога: модалка ── */
    await page.goto(BASE + "/catalog/", { waitUntil: "load", timeout: 90000 });
    try {
      await page.waitForSelector('[data-testid="quick-view-btn"]', { timeout: 15000 });
      await page.locator('[data-testid="quick-view-btn"]').first().click();
      await page.waitForSelector('[data-testid="quick-view-dialog"]', { timeout: 8000 });
      const qDim = await page.locator('[data-testid="quick-view-dialog"] button.sales-off-btn').count();
      qDim >= 1 ? ok("быстрый просмотр: кнопка «В корзину» погасла") : bad("в модалке кнопка не погасла");
      await page.locator('[data-testid="quick-view-dialog"] button.sales-off-btn').first().click({ force: true });
      let qBlob = false;
      try {
        await page.waitForSelector('[data-testid="sales-blob"]', { timeout: 3000 });
        qBlob = true;
      } catch {}
      qBlob ? ok("быстрый просмотр: блоб всплыл в модалке") : bad("в модалке блоба нет");
      await page.screenshot({ path: OUT + "/4-quickview-blob.png" });
      await page.keyboard.press("Escape");
    } catch (e) {
      bad("быстрый просмотр не открылся: " + String(e).slice(0, 80));
    }
  }

  /* ── 6. Мобильный каталог ── */
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const mpage = await mctx.newPage();
  mpage.on("pageerror", (e) => errors.push(String(e)));
  await mpage.goto(BASE + "/catalog/", { waitUntil: "load", timeout: 90000 });
  let mDim = 0;
  try {
    await mpage.waitForSelector("button.sales-off-btn", { timeout: 20000 });
    mDim = await mpage.locator("button.sales-off-btn").count();
  } catch {}
  mDim >= 1 ? ok(`мобильный: кнопки погасли (${mDim} шт.)`) : bad("мобильный: гашения нет");
  await mpage.locator("button.sales-off-btn").first().click({ force: true });
  let mBlob = false;
  try {
    await mpage.waitForSelector('[data-testid="sales-blob"]', { timeout: 3000 });
    mBlob = true;
  } catch {}
  mBlob ? ok("мобильный: блоб всплыл") : bad("мобильный: блоба нет");
  /* кадр после «надувания»: анимация стартует с scale 0.3 */
  await mpage.waitForTimeout(400);
  const mIn = await mpage.evaluate(() => {
    const b = document.querySelector('[data-testid="sales-blob"]');
    if (!b) return {};
    const r = b.getBoundingClientRect();
    return { left: r.left, right: r.right, w: window.innerWidth };
  });
  mIn.left >= 0 && mIn.right <= mIn.w
    ? ok(`мобильный: блоб в пределах экрана (${Math.round(mIn.left)}…${Math.round(mIn.right)} из ${mIn.w})`)
    : bad(`мобильный: блоб вылез за экран (${JSON.stringify(mIn)})`);
  await mpage.screenshot({ path: OUT + "/5-mobile-blob.png" });
  await mctx.close();

  /* ── 7. Админка: галочка на вкладке «Витрина» ── */
  await page.goto(BASE + "/admin/settings?tab=shop", { waitUntil: "load", timeout: 90000 });
  let adm = false;
  try {
    await page.waitForSelector('[data-testid="toggle-sales-closed"]', { timeout: 20000 });
    adm = true;
  } catch {}
  adm ? ok("админка: блок «Продажи подарков завершены» на вкладке Витрина") : bad("админка: блока toggle-sales-closed нет");
  const admChecked = adm
    ? await page.evaluate(
        () =>
          !!document
            .querySelector('[data-testid="toggle-sales-closed"]')
            ?.querySelector("input:checked, [aria-checked='true'], [data-state='checked']"),
      )
    : false;
  admChecked ? ok("галочка отражает включённый флаг") : bad("галочка не включена при sales_disabled=1");
  await page.screenshot({ path: OUT + "/6-admin-toggle.png" });

  /* ── 8. Возврат: витрина оживает (флаг «0» — продажи работают) ── */
  let off = false;
  for (let i = 0; i < 5 && !off; i++) {
    const postOff = await apiPost("/api/admin/settings", { sales_disabled: "0" });
    if (postOff.status() !== 200) {
      bad(`POST sales_disabled=0: HTTP ${postOff.status()} (повтор)`);
      await new Promise((r) => setTimeout(r, 800));
      continue;
    }
    const pub3 = await api("/api/settings/public");
    off = ((await pub3.json()).data ?? {}).sales_disabled === false;
    if (!off) await new Promise((r) => setTimeout(r, 600));
  }
  off ? ok("флаг возвращён: sales_disabled=false") : bad("после возврата флаг не false");

  const ctx4 = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page4 = await ctx4.newPage();
  await page4.goto(BASE + "/catalog/", { waitUntil: "load", timeout: 90000 });
  await page4.waitForTimeout(2500); // живой флаг прилетает после монтирования
  const alive = await page4.locator("button.sales-off-btn").count();
  const buttons = await page4.locator("button[aria-label*='в корзину']").count();
  alive === 0 && buttons >= 3
    ? ok(`возврат: все ${buttons} кнопок «В корзину» снова активны`)
    : bad(`возврат: гасших осталось ${alive} из ${buttons} кнопок`);
  await page4.locator("button[aria-label*='в корзину']").first().click();
  await page4.waitForTimeout(800);
  const lines = await cartLines(page4);
  lines === 1
    ? ok("возврат: клик снова добавляет товар в корзину")
    : bad(`возврат: в корзине ${lines} позиций после клика`);
  const noBlob = (await page4.locator('[data-testid="sales-blob"]').count()) === 0;
  noBlob ? ok("возврат: блоб не показывается") : bad("возврат: блоб остался");
  await page4.screenshot({ path: OUT + "/7-catalog-restored.png" });
  await ctx4.close();

  /* Восстановление исходных значений стенда (были до запуска скрипта) */
  await apiPost("/api/admin/settings", {
    sales_disabled: origSales,
    quick_view_enabled: origQuick,
  });
  ok(`стенд восстановлен: sales_disabled=${origSales}, quick_view_enabled=${origQuick}`);

  await browser.close();
  if (errors.length) bad("pageerror: " + errors[0].slice(0, 120));
  else ok("консоль/страница без ошибок");
  console.log("скриншоты:", fs.readdirSync(OUT).join(", "));
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})();
