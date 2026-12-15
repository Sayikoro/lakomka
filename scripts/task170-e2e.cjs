/* Task 170 e2e: заказы отдельной графой + фильтр «Заказы», серверная
 * пагинация таблиц аналитики (сессии/боты/постоянные, 20/50/100 строк),
 * догрузка длинных визитов («Показать ещё» вместо обрезки на 300).
 *
 * A) Сид через API: покупатель (vid + заказ с кукой lk_vid), зритель,
 *    22 сессии-наполнителя, длинный визит 130 кликов, 22 бот-хита.
 * B) «Посетители»: 20 строк из 25, пагинация (стр. 2), выбор 50/100,
 *    фильтр «Заказы» — только строка покупателя с бейджем в своей графе.
 * C) «Постоянные посетители»: фильтр «Заказы», селектор размера страницы.
 * D) Таймлайн: первые 100 событий + «Показать ещё» → все 130.
 * E) Боты: пагинация 20 → стр. 2, выбор 50.
 * Запуск: node scripts/task170-e2e.cjs http://127.0.0.1:8106
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8106";
const ADMIN = { email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" };
const HUMAN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const STEALTH = () => {
  Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  if (typeof window !== "undefined" && window.chrome === undefined) {
    window.chrome = { runtime: {} };
  }
};

let fails = 0;
/* сид не чистит аналитику между прогонами — sid/vid уникальны на прогон */
const RUN = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(2, 14);
const ok = (m) => console.log(`  OK  ${m}`);
const bad = (m) => { fails++; console.log(`  FAIL ${m}`); };

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, userAgent: HUMAN_UA, locale: "ru-RU" });
  await ctx.addInitScript(STEALTH);

  const login = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
  }).then((r) => r.json().catch(() => ({})));
  const token = login?.data?.token;
  if (!token) { bad("логин сид-админа не удался"); console.log("FAIL_TOTAL"); process.exit(1); }
  ok("API: логин сид-админа");
  await ctx.addCookies([{ name: "admin_token", value: token, url: BASE }]);

  /* ── A. Сид аналитики через API ── */
  console.log("── A. Сид (покупатель + 22 сессии + длинный визит + боты) ──");
  const collect = (body, ua = HUMAN_UA, xff = null, extraCookie = null) => {
    const headers = { "Content-Type": "application/json", "User-Agent": ua };
    if (xff) headers["X-Forwarded-For"] = xff;
    if (extraCookie) headers.Cookie = extraCookie;
    return fetch(BASE + "/api/analytics/collect", {
      method: "POST", headers, body: JSON.stringify(body),
    }).then((r) => r.status);
  };
  const ENV = { wd: 0, chrome: 1, plugins: 5, langs: 2, tz: "Asia/Vladivostok", touch: 0 };
  const SIG = { mm: 120, ts: 0, kd: 14 };

  // покупатель: визит до чекаута
  const c1 = await collect({
    sid: `t170e-buyer-${RUN}`, vid: `t170ebuyer${RUN}`, screen: "1920x1080",
    ref: "https://yandex.ru/search/", land: "/", env: ENV, sig: SIG,
    events: [
      { t: "pageview", path: "/" },
      { t: "pageview", path: "/catalog" },
      { t: "gift_view", path: "/product/1", gs: "p1", gn: "Подарок 1" },
      { t: "cart_add", path: "/product/1", gs: "p1", gn: "Подарок 1" },
      { t: "pageview", path: "/checkout" },
    ],
  });
  if (c1 === 200) ok("сид: визит покупателя"); else bad(`сид покупателя: ${c1}`);

  // заказ с кукой lk_vid (связка orders.visitor_vid)
  const prods = await fetch(BASE + "/api/products?page=1&per_page=5")
    .then((r) => r.json()).catch(() => null);
  /* ответ /api/products: {data:[...]} — массив прямо в data (легаси-формат) */
  const pid = prods?.data?.items?.[0]?.id ?? prods?.data?.[0]?.id;
  if (!pid) { bad("сид: товар из task153 не найден"); }
  else {
    const ord = await fetch(BASE + "/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `lk_vid=t170ebuyer${RUN}` },
      body: JSON.stringify({
        customer_name: "Тест Покупатель", customer_phone: "+7 900 111-22-33",
        delivery_method: "city", address: "Хабаровск, ул. Э2е 1",
        items: [{ product_id: pid, qty: 1 }], company_site: "",
      }),
    }).then((r) => r.status);
    if (ord === 201 || ord === 200) ok("сид: заказ с кукой lk_vid"); else bad(`сид заказа: ${ord}`);
  }

  // зритель без заказа
  await collect({ sid: `t170e-looker-${RUN}`, vid: `t170elooker${RUN}`, env: ENV, sig: SIG, events: [{ t: "pageview", path: "/" }, { t: "pageview", path: "/catalog" }] });
  ok("сид: зритель без заказа");

  // 22 сессии-наполнителя (страница 2 пагинации)
  for (let i = 1; i <= 22; i++) {
    await collect({ sid: `t170ef${RUN}${String(i).padStart(2, "0")}`, env: ENV, sig: SIG, events: [{ t: "pageview", path: `/fill/${i}` }] }, HUMAN_UA, `198.51.100.${i % 250}.7`);
  }
  ok("сид: 22 сессии-наполнителя");

  // длинный визит: 130 кликов одним батчем (лимит батча 200)
  const longEvents = [];
  for (let i = 1; i <= 130; i++) {
    longEvents.push({ t: "click", path: "/long-visit", m: { tag: "a", text: `клик-${i}` } });
  }
  const cl = await collect({ sid: `t170e-long-${RUN}`, vid: `t170elong${RUN}`, env: ENV, sig: SIG, events: longEvents });
  if (cl === 200) ok("сид: длинный визит 130 кликов"); else bad(`сид длинного визита: ${cl}`);

  // 22 бот-хита на публичном API (страница 2 у ботов)
  for (let i = 1; i <= 22; i++) {
    await fetch(BASE + "/api/products?page=1&per_page=5", {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SemrushBot/7~bl)", "X-Forwarded-For": `203.0.113.${i}` },
    });
  }
  ok("сид: 22 бот-хита");

  /* ── B. Посетители: пагинация + графа «Заказы» ── */
  console.log("── B. Посетители: пагинация, графы, фильтр Заказы ──");
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401")) consoleErrors.push(msg.text());
  });
  await page.goto(BASE + "/admin/analytics", { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="analytics-sessions"]', { timeout: 30000 });
  await page.waitForTimeout(1500);

  const rowCount = () => page.locator('[data-testid="analytics-session-row"]').count();
  const rows1 = await rowCount();
  if (rows1 === 20) ok(`посетители: ровно 20 строк на странице`); else bad(`строк на странице 1: ${rows1}, ожидалось 20`);

  /* сид не чистит прошлые прогоны — total читаем из пагинации */
  const pagerText = await page
    .locator('[data-testid="analytics-sessions-pager"] > span')
    .first()
    .textContent().catch(() => "");
  const total = parseInt((pagerText.match(/из (\d+)/) || [])[1] || "0", 10);
  if (pagerText.includes("1–20") && total > 20) ok(`пагинация: «Показано 1–20 из ${total}»`); else bad(`текст пагинации: ${pagerText}`);

  await page.locator('[data-testid="analytics-sessions-next"]').click();
  await page.waitForTimeout(1200);
  const rows2 = await rowCount();
  const expRows2 = Math.min(20, total - 20);
  if (rows2 === expRows2) ok(`пагинация: страница 2 — ${rows2} строк(и)`); else bad(`страница 2: ${rows2}, ожидалось ${expRows2}`);
  const pager2 = await page
    .locator('[data-testid="analytics-sessions-pager"] > span')
    .first()
    .textContent().catch(() => "");
  if (pager2.includes("21–")) ok(`пагинация: «Показано 21–… из ${total}»`); else bad(`текст стр. 2: ${pager2}`);

  // выбор 100 строк
  await page.locator('[data-testid="analytics-session-page-size"]').selectOption("100");
  await page.waitForTimeout(1200);
  const rows100 = await rowCount();
  const expRows100 = Math.min(100, total);
  if (rows100 === expRows100) ok(`размер страницы 100: ${expRows100} строк`); else bad(`при 100 строках: ${rows100}, ожидалось ${expRows100}`);

  // фильтр «Заказы»
  await page.locator('[data-testid="analytics-session-filter"] button', { hasText: "Заказы" }).click();
  await page.waitForTimeout(1200);
  const orderRows = await rowCount();
  if (orderRows === 1) ok("фильтр «Заказы»: одна строка покупателя"); else bad(`фильтр Заказы: ${orderRows} строк`);
  const badge = await page.locator('[data-testid="analytics-order-badge"]').count();
  if (badge === 1) ok("графа «Заказы»: бейдж ✓ Заказ у покупателя"); else bad(`бейджей заказа: ${badge}`);
  const orderTh = await page.locator('[data-testid="analytics-sessions"] th', { hasText: "Заказы" }).count();
  if (orderTh === 1) ok("графа «Заказы»: отдельный столбец таблицы"); else bad(`столбцов Заказазы: ${orderTh}`);
  const greenRow = await page.locator('[data-testid="analytics-session-row"][class*="order-soft"]').count();
  if (greenRow === 1) ok("зелёная подсветка строки покупателя"); else bad(`зелёных строк: ${greenRow}`);

  /* ── C. Постоянные посетители ── */
  console.log("── C. Постоянные посетители: фильтр Заказы + размер страницы ──");
  await page.locator('[data-testid="analytics-visitor-filter"] button', { hasText: "Заказы" }).click();
  await page.waitForTimeout(1200);
  const vRows = await page.locator('[data-testid="analytics-visitors-row"]').count();
  if (vRows === 1) ok("постоянные: фильтр «Заказы» — покупатель"); else bad(`постоянные Заказы: ${vRows}`);
  const vBadge = await page.locator('[data-testid="analytics-visitor-orders-badge"]').count();
  if (vBadge === 1) ok("постоянные: бейдж «Заказ: N» на месте"); else bad(`бейдж постоянного: ${vBadge}`);
  await page.locator('[data-testid="analytics-visitor-filter"] button', { hasText: "Все" }).first().click();
  await page.waitForTimeout(1000);
  await page.locator('[data-testid="analytics-visitor-page-size"]').selectOption("50");
  await page.waitForTimeout(1200);
  const vAll = await page.locator('[data-testid="analytics-visitors-row"]').count();
  if (vAll >= 3) ok(`постоянные: размер страницы 50 — видно ${vAll} посетителей`); else bad(`постоянные при 50: ${vAll}`);

  /* ── D. Таймлайн: «Показать ещё» ── */
  console.log("── D. Таймлайн длинного визита: догрузка ──");
  // Сбрасываем фильтр на Все и возвращаемся к пагинации — длинный визит
  // свежий (последний по last_seen), значит на странице 1 первая строка.
  await page.locator('[data-testid="analytics-session-filter"] button', { hasText: "Все" }).click();
  await page.waitForTimeout(1200);
  await page.locator('[data-testid="analytics-sessions"] tbody tr').first().locator('button', { hasText: "Визит" }).click();
  await page.waitForSelector('[data-testid="analytics-timeline"]', { timeout: 15000 });
  await page.waitForTimeout(800);
  const firstCount = await page.locator('[data-testid="analytics-timeline"] li').count();
  if (firstCount === 100) ok("таймлайн: первые 100 событий"); else bad(`таймлайн сразу: ${firstCount}`);
  const moreBtn = page.locator('[data-testid="analytics-load-more"]');
  const moreText = await moreBtn.textContent().catch(() => "");
  if (moreText.includes("30")) ok("кнопка «Показать ещё (30)» с остатком"); else bad(`текст кнопки: ${moreText}`);
  await moreBtn.click();
  await page.waitForTimeout(1200);
  const fullCount = await page.locator('[data-testid="analytics-timeline"] li').count();
  if (fullCount === 130) ok("таймлайн: после догрузки все 130 событий"); else bad(`после догрузки: ${fullCount}`);
  const moreGone = (await moreBtn.count()) === 0;
  if (moreGone) ok("кнопка «Показать ещё» скрылась — всё загружено"); else bad("кнопка догрузки осталась");
  /* Task 171: Esc теперь реально закрывает карточку визита — костыль
     «клик по углу (10,10)» убран: с закрытой карточкой он попадает в
     навигацию админки и уводит со страницы (поймано регрессом). */
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="analytics-timeline"]', { state: "detached", timeout: 5000 });

  /* ── E. Боты: пагинация ── */
  console.log("── E. Боты: пагинация 20/50 ──");
  const botRows1 = await page.locator('[data-testid="analytics-bots"] tbody tr').count();
  if (botRows1 === 20) ok("боты: 20 строк на странице"); else bad(`боты стр.1: ${botRows1}`);
  const botsPager = await page
    .locator('[data-testid="analytics-bots-pager"] > span')
    .first()
    .textContent().catch(() => "");
  const botsTotal = parseInt((botsPager.match(/из (\d+)/) || [])[1] || "0", 10);
  await page.locator('[data-testid="analytics-bots-next"]').click();
  await page.waitForTimeout(1200);
  const botRows2 = await page.locator('[data-testid="analytics-bots"] tbody tr').count();
  const expBots2 = Math.min(20, Math.max(0, botsTotal - 20));
  if (botRows2 === expBots2) ok(`боты: страница 2 — ${botRows2} строк(и)`); else bad(`боты стр.2: ${botRows2}, ожидалось ${expBots2}`);
  await page.locator('[data-testid="analytics-bot-page-size"]').selectOption("50");
  await page.waitForTimeout(1200);
  const botRows50 = await page.locator('[data-testid="analytics-bots"] tbody tr').count();
  const expBots50 = Math.min(50, botsTotal);
  if (botRows50 === expBots50) ok(`боты: размер 50 — видно ${botRows50}`); else bad(`боты при 50: ${botRows50}, ожидалось ${expBots50}`);

  if (consoleErrors.length > 0) bad(`консоль: ${consoleErrors.slice(0, 3).join(" | ")}`); else ok("консоль чиста (без 401-зондов)");

  await browser.close();
  console.log(fails === 0 ? "E2E_OK" : `FAIL_TOTAL=${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => { console.log("FAIL crash:", e.message); process.exit(1); });
