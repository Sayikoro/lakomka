/* Task 167 e2e: группа А+Б — скелетоны, empty-states, баннер связи,
 * настройки колонок, shift-выбор, sticky-шапка, плотность (стенд :8103).
 *
 * A) Товары: скелетон первого запроса (задержка ответа), sticky-шапка,
 *    плотность строк (persist в localStorage), скрытие колонок (persist),
 *    Shift-выбор диапазона, empty-state с кнопками («Сбросить фильтры»).
 * B) Заказы: скелетон, sticky-шапка, empty-state по пустому фильтру
 *    с кнопкой сброса.
 * C) Пользователи: скелетон.
 * D) Баннер связи: setOffline → «Нет связи с сервером», онлайн →
 *    «Связь восстановлена» → плашка исчезает.
 * E) Консоль чиста (кроме сетевых сообщений во время offline-фазы).
 * Запуск: node scripts/task167-e2e.cjs http://127.0.0.1:8103
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8103";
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

  /* Логин через API (как в task165) — кука admin_token */
  const login = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
  }).then((r) => r.json().catch(() => ({})));
  const token = login?.data?.token;
  if (!token) { bad("логин сид-админа не удался"); console.log("FAIL_TOTAL"); process.exit(1); }
  ok("API: логин сид-админа");
  await ctx.addCookies([{ name: "admin_token", value: token, url: BASE }]);

  /* Задержка ПЕРВОГО ответа списка товаров — скелетон успевает показаться */
  let delayProducts = true;
  await ctx.route("**/api/admin/products?*", async (route) => {
    if (delayProducts) { delayProducts = false; await new Promise((r) => setTimeout(r, 1500)); }
    await route.continue();
  });
  let delayOrders = true;
  await ctx.route("**/api/admin/orders?*", async (route) => {
    if (delayOrders) { delayOrders = false; await new Promise((r) => setTimeout(r, 1500)); }
    await route.continue();
  });
  let delayUsers = true;
  await ctx.route("**/api/admin/users*", async (route) => {
    if (delayUsers) { delayUsers = false; await new Promise((r) => setTimeout(r, 1200)); }
    await route.continue();
  });

  /* ── A. Товары ── */
  console.log("── A. Товары: скелетон/sticky/плотность/колонки/shift/empty ──");
  const ap = await ctx.newPage();
  ap.on("pageerror", (e) => errors.push("products: " + String(e)));

  await ap.goto(BASE + "/admin/products", { waitUntil: "load", timeout: 30000 });
  await ap.locator('[data-testid="products-skeleton"]').waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
  (await ap.locator('[data-testid="products-skeleton"]').count()) > 0
    ? ok("п.3: скелетон показан, пока идёт первый запрос")
    : bad("п.3: скелетона при загрузке не видно");
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  ok("товары загрузились после скелетона");

  const stickyPos = await ap.locator("thead th").first().evaluate((el) => getComputedStyle(el).position);
  stickyPos === "sticky" ? ok("п.13: заголовок таблицы sticky") : bad(`п.13: position=${stickyPos}, ожидали sticky`);

  /* плотность: комфортно → компактно → persist → обратно */
  const tdCls = () => ap.locator("tbody tr").first().locator("td").first().getAttribute("class");
  const before = await tdCls();
  await ap.locator('[data-testid="density-toggle"]').click({ force: true });
  const after = await tdCls();
  before.includes("py-3") && after.includes("py-1.5")
    ? ok("п.15: плотность компактная после переключателя")
    : bad(`п.15: классы ${before} → ${after}`);
  await ap.reload({ waitUntil: "load" });
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  const persisted = await tdCls();
  persisted.includes("py-1.5")
    ? ok("п.15: плотность сохранилась после перезагрузки (localStorage)")
    : bad(`п.15: после перезагрузки классы ${persisted}`);
  await ap.locator('[data-testid="density-toggle"]').click({ force: true });
  (await tdCls()).includes("py-3") ? ok("п.15: возврат к обычной плотности") : bad("п.15: обратное переключение не сработало");

  /* колонки: скрыть «Тип» → persist → вернуть все.
   * Task 178: force — стеклянная группа непрерывно анимируется (движок
   * стекла), Playwright не дождётся «стабильности» бокса; force-клик
   * идёт в центр пункта, как клик живого пользователя */
  await ap.locator('[data-testid="cols-toggle"]').click({ force: true });
  await ap.locator('[data-testid="cols-menu"]').waitFor({ state: "visible", timeout: 5000 });
  ok("п.9: меню колонок открылось");
  /* Task 178: клик по строке-метке, не по input — в «Стекле» стеклянный
   * чекбокс рисуется на canvas, а его нативный input скрыт SDK
   * (pointer-events:none); клик по label активирует контрол в обоих
   * оформлениях (label -> labelable-потомок). */
  await ap.locator('[data-testid="cols-menu"] label:has-text("Тип")').click({ force: true });
  (await ap.locator('thead th:has-text("Тип")').count()) === 0
    ? ok("п.9: колонка «Тип» скрыта сразу")
    : bad("п.9: «Тип» осталась в шапке");
  await ap.reload({ waitUntil: "load" });
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  (await ap.locator('thead th:has-text("Тип")').count()) === 0
    ? ok("п.9: скрытие колонки сохранилось после перезагрузки")
    : bad("п.9: после перезагрузки «Тип» вернулась (localStorage не сработал)");
  await ap.locator('[data-testid="cols-toggle"]').click({ force: true });
  await ap.locator('[data-testid="cols-reset"]').click({ force: true });
  (await ap.locator('thead th:has-text("Тип")').count()) === 1
    ? ok("п.9: «Показать все колонки» вернула «Тип»")
    : bad("п.9: сброс колонок не сработал");

  /* shift-выбор диапазона */
  const rows = ap.locator("tbody tr");
  const rowCheckbox = (i) =>
    rows.nth(i).locator("td").first().locator('input[type="checkbox"]');
  const rowCount = await rows.count();
  if (rowCount >= 3) {
    await rowCheckbox(0).check();
    await rowCheckbox(2).click({ modifiers: ["Shift"] });
    await ap.locator('[data-testid="bulk-bar"]').waitFor({ state: "visible", timeout: 5000 });
    const sel = await ap.locator('[data-testid="bulk-bar"]').textContent();
    (sel || "").includes("Выбрано: 3")
      ? ok("п.11: Shift-клик выделил диапазон 3 строки (1-я отмечена + 2 и 3)")
      : bad(`п.11: в панели «${(sel || "").slice(0, 60)}»`);
    await ap.getByText("Снять выделение").click();
  } else {
    bad(`п.11: в таблице всего ${rowCount} строк — shift-диапазон не проверить`);
  }

  /* empty-state по бессмысленному поиску (placeholder — на странице есть
   * ещё глобальный поиск в шапке, type=search совпадает дважды) */
  await ap.locator('input[placeholder="Поиск по названию или SKU"]').fill("неттакогоподаркаzzz167");
  await ap.locator('[data-testid="products-empty"]').waitFor({ state: "visible", timeout: 20000 });
  ok("п.7: empty-state товаров при пустом результате");
  (await ap.locator('[data-testid="empty-reset-filters"]').count()) > 0
    ? ok("п.7: кнопка «Сбросить фильтры» в empty-state")
    : bad("п.7: кнопки сброса фильтров нет");
  (await ap.locator('[data-testid="empty-add-product"]').count()) > 0
    ? ok("п.7: кнопка «+ Добавить товар» в empty-state")
    : bad("п.7: кнопки добавления нет");
  await ap.locator('[data-testid="empty-reset-filters"]').click();
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  ok("п.7: после сброса фильтров список вернулся");

  /* ── B. Заказы ── */
  console.log("── B. Заказы: скелетон/sticky/empty-state ──");
  const bo = await ctx.newPage();
  bo.on("pageerror", (e) => errors.push("orders: " + String(e)));
  await bo.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await bo.locator('[data-testid="orders-skeleton"]').waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
  (await bo.locator('[data-testid="orders-skeleton"]').count()) > 0
    ? ok("п.3: скелетон заказов показан")
    : bad("п.3: скелетона заказов не видно");
  await bo.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  ok("заказы загрузились после скелетона");
  const oSticky = await bo.locator("thead th").first().evaluate((el) => getComputedStyle(el).position);
  oSticky === "sticky" ? ok("п.13: шапка заказов sticky") : bad(`п.13: заказы position=${oSticky}`);
  await bo.locator('[placeholder="ЛК-2026…"]').fill("T167-NOPE");
  await bo.locator('[data-testid="orders-empty"]').waitFor({ state: "visible", timeout: 20000 });
  ok("п.7: empty-state заказов при пустом фильтре");
  await bo.locator('[data-testid="orders-empty-reset"]').click();
  await bo.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  ok("п.7: сброс фильтров заказов вернул список");

  /* ── C. Пользователи ── */
  console.log("── C. Пользователи: скелетон ──");
  const bu = await ctx.newPage();
  bu.on("pageerror", (e) => errors.push("users: " + String(e)));
  await bu.goto(BASE + "/admin/users", { waitUntil: "load", timeout: 30000 });
  await bu.locator('[data-testid="users-skeleton"]').waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
  (await bu.locator('[data-testid="users-skeleton"]').count()) > 0
    ? ok("п.3: скелетон пользователей показан")
    : bad("п.3: скелетона пользователей не видно");
  await bu.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  ok("пользователи загрузились после скелетона");

  /* ── D. Баннер связи (п.8) ── */
  console.log("── D. Баннер «нет связи» + автопереподключение ──");
  const bd = await ctx.newPage();
  bd.on("pageerror", (e) => errors.push("banner: " + String(e)));
  await bd.goto(BASE + "/admin", { waitUntil: "load", timeout: 30000 });
  await bd.locator("h1, [data-testid='admin-sidebar']").first().waitFor({ state: "visible", timeout: 15000 });
  await ctx.setOffline(true);
  await bd.locator('[data-testid="api-banner-down"]').waitFor({ state: "visible", timeout: 10000 });
  ok("п.8: при обрыве связи показан баннер «Нет связи с сервером»");
  await ctx.setOffline(false);
  await bd.locator('[data-testid="api-banner-recovered"]').waitFor({ state: "visible", timeout: 10000 });
  ok("п.8: после возврата сети — «Связь восстановлена»");
  await bd.locator('[data-testid="api-banner-recovered"]').waitFor({ state: "hidden", timeout: 10000 });
  ok("п.8: плашка восстановления исчезла (автоскрытие)");

  /* ── E. Консоль ── */
  const realErrors = errors.filter((e) => !e.includes("net::ERR") && !e.includes("Failed to fetch"));
  realErrors.length === 0
    ? ok("E: ошибок JavaScript в консоли нет")
    : bad("E: ошибки консоли: " + realErrors.slice(0, 3).join(" | "));

  await browser.close();
  console.log(fails === 0 ? "ALL_GREEN task167-e2e" : `FAILS: ${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => { console.log("FATAL", e); process.exit(1); });
