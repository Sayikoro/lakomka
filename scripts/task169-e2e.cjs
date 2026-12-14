/* Task 169 e2e: хабаровское время в админке, зелёная подсветка посетителей,
 * дошедших до заказа, живые таблицы аналитики.
 *
 * A) Миграция 016 (API): legacy-строки конвертированы в 'T'+10:00.
 * B) Связка заказ↔посетитель (API): orders в сессии/посетителе по lk_vid.
 * C) Аналитика UI: бейджи «Заказ: N», зелёная строка, хабаровское время
 *    в ячейках, карточка посетителя с блоком заказов, кнопка «Обновить»
 *    подхватывает новые визиты.
 * D) Заказы UI: fmtKhab вместо сырых UTC-строк (список + карточка).
 * E) Регресс: сводка/периоды живы, консоль чиста.
 * Запуск: node scripts/task169-e2e.cjs http://127.0.0.1:8105
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8105";
const ADMIN = { email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" };
const HUMAN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const STEALTH = () => {
  Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  if (typeof window !== "undefined" && window.chrome === undefined) {
    window.chrome = { runtime: {} };
  }
};

let fails = 0;
const ok = (m) => console.log(`  OK  ${m}`);
const bad = (m) => { fails++; console.log(`  FAIL ${m}`); };

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, userAgent: HUMAN_UA, locale: "ru-RU" });
  await ctx.addInitScript(STEALTH);
  const errors = [];

  const login = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
  }).then((r) => r.json().catch(() => ({})));
  const token = login?.data?.token;
  if (!token) { bad("логин сид-админа не удался"); console.log("FAIL_TOTAL"); process.exit(1); }
  ok("API: логин сид-админа");
  await ctx.addCookies([{ name: "admin_token", value: token, url: BASE }]);

  /* ── A. Миграция 016: legacy-форматы → 'T' + '+10:00' ── */
  console.log("── A. Миграция 016 (хабаровский формат) ──");
  const sesApi = await fetch(BASE + "/api/admin/analytics/sessions?days=30&limit=200", {
    headers: { Cookie: `admin_token=${token}` },
  }).then((r) => r.json()).catch(() => null);
  const legacySess = sesApi?.data?.items?.find((s) => s.sid === "t169legacy01");
  if (legacySess && legacySess.first_seen === "2026-12-13T09:30:00+10:00") {
    ok("visit_sessions: 02:30+03:00 → 09:30+10:00");
  } else {
    bad(`visit_sessions не сконвертирована: ${JSON.stringify(legacySess?.first_seen)}`);
  }
  if (legacySess && Number(legacySess.orders) === 1) {
    ok("API сессий: legacy-визит показывает orders=1 (vid связан с заказом)");
  } else {
    bad(`orders в сессии: ${JSON.stringify(legacySess?.orders)}`);
  }

  const ordApi = await fetch(BASE + "/api/admin/orders?per_page=200", {
    headers: { Cookie: `admin_token=${token}` },
  }).then((r) => r.json()).catch(() => null);
  /* ответ: {data: [...], total, ...} — массив лежит прямо в data */
  const legacyOrder = (ordApi?.data ?? []).find?.((o) => o.order_number === "ЛК-T169LEG");
  if (legacyOrder && legacyOrder.created_at === "2026-12-13T15:00:00+10:00") {
    ok("orders: наивный UTC 05:00 → 15:00+10:00");
  } else {
    bad(`orders.created_at не сконвертирован: ${JSON.stringify(legacyOrder?.created_at)}`);
  }

  const visApi = await fetch(BASE + "/api/admin/analytics/visitors?days=30&per_page=100", {
    headers: { Cookie: `admin_token=${token}` },
  }).then((r) => r.json()).catch(() => null);
  const legacyVis = visApi?.data?.items?.find((v) => v.vid === "t169legacyvid");
  if (legacyVis && legacyVis.first_seen === "2026-12-13T09:30:00+10:00") {
    ok("visitors: first_seen в хабаровском формате");
  } else {
    bad(`visitors.first_seen: ${JSON.stringify(legacyVis?.first_seen)}`);
  }
  if (legacyVis && Number(legacyVis.orders) === 1) {
    ok("API посетителей: orders=1 у vid с заказом");
  } else {
    bad(`orders у посетителя: ${JSON.stringify(legacyVis?.orders)}`);
  }

  /* ── B. Новый визит + заказ с кукой lk_vid ── */
  console.log("── B. Визит → заказ (связка lk_vid) ──");
  await fetch(BASE + "/api/analytics/collect", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": HUMAN_UA },
    body: JSON.stringify({ sid: "t169sessord", vid: "t169vidord", events: [{ t: "pageview", path: "/" }] }),
  });
  /* публичный каталог: {data: [...]} */
  const prodsApi = await fetch(BASE + "/api/products", { headers: { "User-Agent": HUMAN_UA } })
    .then((r) => r.json()).catch(() => null);
  const anyProduct = (prodsApi?.data ?? []).find?.((p) => (p.stock_qty ?? 0) > 0) ?? (prodsApi?.data ?? [])[0];
  const orderRes = await fetch(BASE + "/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": HUMAN_UA, Cookie: "lk_vid=t169vidord" },
    body: JSON.stringify({
      customer_name: "Т169 Покупатель",
      customer_phone: "+7 914 300-16-99",
      customer_email: "",
      delivery_method: "pickup",
      address: "",
      comment: "",
      items: [{ product_id: anyProduct?.id, qty: 1 }],
    }),
  }).then((r) => r.json()).catch(() => null);
  const newOrderId = orderRes?.data?.order_id;
  const newOrderNumber = orderRes?.data?.order_number;
  newOrderNumber
    ? ok(`заказ оформлен с кукой lk_vid: ${newOrderNumber}`)
    : bad(`заказ не оформился: ${JSON.stringify(orderRes)}`);

  if (newOrderNumber) {
    const ses2 = await fetch(BASE + "/api/admin/analytics/sessions?days=30&limit=200", {
      headers: { Cookie: `admin_token=${token}` },
    }).then((r) => r.json()).catch(() => null);
    const s = ses2?.data?.items?.find((x) => x.sid === "t169sessord");
    Number(s?.orders) >= 1
      ? ok("новая сессия vid→orders: счётчик заказов в сессии")
      : bad(`у новой сессии orders=${JSON.stringify(s?.orders)}`);
    const det = await fetch(BASE + "/api/admin/analytics/visitors/t169vidord", {
      headers: { Cookie: `admin_token=${token}` },
    }).then((r) => r.json()).catch(() => null);
    (det?.data?.orders?.length ?? 0) >= 1
      ? ok("карточка посетителя (API): список заказов не пуст")
      : bad("в карточке посетителя нет заказов");
  }

  /* ── C. Аналитика UI ── */
  console.log("── C. Аналитика UI ──");
  const ap = await ctx.newPage();
  ap.on("pageerror", (e) => errors.push("analytics: " + String(e)));
  await ap.goto(BASE + "/admin/analytics", { waitUntil: "load", timeout: 30000 });
  await ap.locator('[data-testid="analytics-sessions"]').waitFor({ state: "visible", timeout: 20000 });
  /* Task 170: таблица сессий теперь пагинирована (20 строк/стр) —
     раскрываем 100, чтобы legacy-строки были видны, как раньше при limit=200 */

  await ap.locator('[data-testid="analytics-session-page-size"]').selectOption("100").catch(() => {});
  await ap.waitForTimeout(1200);

  /* Хабаровское время: legacy-визит 02:31+03:00 → показывается как «13.12, 09:31»
     (таблица показывает last_seen; 09:30 — first_seen, проверен в секции A) */
  const khabCell = ap.locator('[data-testid="analytics-sessions"] td', { hasText: "13.12, 09:31" });
  (await khabCell.count()) >= 1
    ? ok("хабаровское время в таблице визитов (13.12, 09:31 = 02:31+03:00)")
    : bad("ячейка с хабаровским временем не найдена");

  /* Бейдж «Заказ: N» и зелёная строка у дошедшего до заказа */
  const badge = ap.locator('[data-testid="analytics-order-badge"]').first();
  (await badge.count()) >= 1
    ? ok("бейдж «Заказ: N» в таблице визитов")
    : bad("бейджа заказа в визитах нет");
  if ((await badge.count()) >= 1) {
    const row = ap.locator('[data-testid="analytics-session-row"]', { has: badge }).first();
    const bg = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
    bg === "rgb(236, 253, 245)"
      ? ok("строка дошедшего до заказа зелёная (green-50)")
      : bad(`фон строки не зелёный: ${bg}`);
    /* Хабаровское время в этой же строке: визит создан «сейчас» → показывается
       текущее хабаровское время, проверяем формат */
    const rowText = await row.innerText();
    /\d{2}\.\d{2}, \d{2}:\d{2}/.test(rowText)
      ? ok("в строке визита время в формате ДД.ММ, ЧЧ:ММ (Хабаровск)")
      : bad("в строке визита нет времени хабаровского формата");
  }

  /* Таблица «Постоянные посетители»: бейдж заказа */
  await ap.locator('[data-testid="analytics-visitors"]').waitFor({ state: "visible", timeout: 15000 });
  const vBadge = ap.locator('[data-testid="analytics-visitor-orders-badge"]').first();
  (await vBadge.count()) >= 1
    ? ok("бейдж заказа в таблице «Постоянные посетители»")
    : bad("бейджа заказа у посетителей нет");
  if ((await vBadge.count()) >= 1) {
    const vRow = ap.locator('[data-testid="analytics-visitors-row"]', { has: vBadge }).first();
    const bg = await vRow.evaluate((el) => getComputedStyle(el).backgroundColor);
    bg === "rgb(236, 253, 245)"
      ? ok("строка посетителя с заказом зелёная")
      : bad(`фон строки посетителя не зелёный: ${bg}`);
    await vRow.click();
    await ap.locator('[data-testid="visitor-orders"]').waitFor({ state: "visible", timeout: 10000 });
    const cardText = await ap.locator('[data-testid="visitor-orders"]').innerText();
    cardText.includes("ЛК-T169") || (newOrderNumber && cardText.includes(newOrderNumber))
      ? ok("карточка посетителя: блок «Заказы этого посетителя» с номером заказа")
      : bad(`в блоке заказов нет номера: ${cardText.slice(0, 80)}`);
    (await ap.locator('[data-testid="visitor-card-orders-badge"]').count()) >= 1
      ? ok("в шапке карточки бейдж «заказов: N»")
      : bad("в шапке карточки нет бейджа заказов");
    await ap.locator('button[aria-label="Закрыть карточку"]').click();
  }

  /* Кнопка «Обновить» подхватывает новый визит */
  await fetch(BASE + "/api/analytics/collect", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "T169RefreshBot/1.0" },
    body: JSON.stringify({ sid: "t169fresh02", events: [] }),
  });
  /* Task 170: страница пагинирована и может быть полна — новый визит
     виден появлением строки на первой странице, не ростом счётчика */
  await ap.locator('[data-testid="analytics-refresh"]').click();
  await ap.locator('[data-testid="analytics-session-row"]', { hasText: "T169RefreshBot" })
    .first()
    .waitFor({ state: "visible", timeout: 15000 })
    .then(() => ok("кнопка «Обновить» подтянула новый визит (строка появилась)"))
    .catch(() => bad("«Обновить» не добавил новый визит в таблицу"));

  /* Периоды живы: переключение 30 дн. не ломает сводку */
  await ap.locator('[data-testid="analytics-period"] button', { hasText: "30 дн." }).click();
  await ap.waitForTimeout(1200);
  (await ap.locator('[data-testid="analytics-card"]').count()) > 0
    ? ok("регресс: сводка жива после смены периода")
    : bad("сводка пропала после смены периода");
  await ap.close();

  /* ── D. Заказы UI: хабаровское время ── */
  console.log("── D. Заказы UI ──");
  const op = await ctx.newPage();
  op.on("pageerror", (e) => errors.push("orders: " + String(e)));
  await op.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await op.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  const dateRe = /\d{2}\.\d{2}\.\d{2}, \d{2}:\d{2}/;
  const listHasKhab = await op.locator("tbody td", { hasText: dateRe }).count();
  listHasKhab >= 1
    ? ok("список заказов: «ДД.ММ.ГГ, ЧЧ:ММ» вместо сырой UTC-строки")
    : bad("в списке заказов нет хабаровского времени");

  if (newOrderId) {
    await op.goto(`${BASE}/admin/orders/view/?id=${newOrderId}`, { waitUntil: "load", timeout: 30000 });
    const createdLine = op.locator("p", { hasText: "Создан:" }).first();
    await createdLine.waitFor({ state: "visible", timeout: 20000 });
    const createdText = await createdLine.innerText();
    dateRe.test(createdText)
      ? ok(`карточка заказа: «Создан:» в хабаровском формате (${createdText.trim()})`)
      : bad(`в карточке заказа нет форматированного времени: ${createdText.trim()}`);
  }
  await op.close();

  /* ── E. Консоль ── */
  console.log("── E. Консоль ──");
  errors.length === 0 ? ok("pageerror нет") : bad(`ошибки страницы: ${errors.join(" | ").slice(0, 300)}`);

  await browser.close();
  console.log(fails === 0 ? "ALL_GREEN" : `FAIL_TOTAL fails=${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})();
