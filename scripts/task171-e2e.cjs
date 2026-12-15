/* Task 171 e2e: понятная карточка визита — шапка с честными счётчиками
 * за весь визит (stats), ход визита ШАГАМИ по страницам, клики
 * по-человечески («Клик по кнопке „Каталог подарков“»), зелёная корзина,
 * длительности шагов, время с секундами. Инвариант task170 жив:
 * «li» в модалке = числу загруженных событий (шаги — вложенные списки).
 *
 * A) Сид через API: визит-поток (Главная → клик → Каталог → подарок →
 *    корзина → клик «Оформить заказ» → контакт) + зритель + длинный визит
 *    130 кликов одним батчем (без pageview — блок «Начало визита»).
 * B) Карточка визита покупателя: шаги «Главная/Каталог/Подарок/Корзина»,
 *    клики по-человечески, «в корзину: 1» в шапке, зелёная строка корзины,
 *    дюрации («38 с», «1 мин 15 с»), ЧЧ:ММ:СС, отпечаток на месте,
 *    сырого дампа meta нет.
 * C) Длинный визит: 100 «li» → «Показать ещё» → 130, «li» по событиям.
 * Запуск: node scripts/task171-e2e.cjs http://127.0.0.1:8107
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8107";
const ADMIN = { email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" };
const HUMAN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const STEALTH = () => {
  Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  if (typeof window !== "undefined" && window.chrome === undefined) {
    window.chrome = { runtime: {} };
  }
};

let fails = 0;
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
  console.log("── A. Сид: визит-поток + зритель + 130 кликов ──");
  const collect = (body, ua = HUMAN_UA, xff = null) => {
    const headers = { "Content-Type": "application/json", "User-Agent": ua, "Accept-Language": "ru-RU,ru;q=0.9" };
    if (xff) headers["X-Forwarded-For"] = xff;
    return fetch(BASE + "/api/analytics/collect", {
      method: "POST", headers, body: JSON.stringify(body),
    }).then((r) => r.status);
  };
  const ENV = { wd: 0, chrome: 1, plugins: 5, langs: 2, tz: "Asia/Vladivostok", touch: 0 };
  const SIG = { mm: 120, ts: 0, kd: 14 };

  // покупатель: полный поток до корзины и контакта
  const GN = "Сладкий набор Лакомка";
  const c1 = await collect({
    sid: `t171e-flow-${RUN}`, vid: `t171ebuyer${RUN}`, screen: "1920x1080",
    ref: "https://yandex.ru/search/", land: "/", env: ENV, sig: SIG,
    events: [
      { t: "pageview", path: "/" },
      { t: "click", path: "/", m: { tag: "button", text: "Каталог подарков" } },
      { t: "pageview", path: "/catalog" },
      { t: "scroll", path: "/catalog", m: { pct: 45 } },
      { t: "leave", path: "/catalog", m: { sec: 38 } },
      { t: "pageview", path: "/product/t171-gift" },
      { t: "gift_view", path: "/product/t171-gift", gs: "t171-gift", gn: GN },
      { t: "click", path: "/product/t171-gift", m: { tag: "button", text: "В корзину" } },
      { t: "cart_add", path: "/product/t171-gift", gs: "t171-gift", gn: GN },
      { t: "leave", path: "/product/t171-gift", m: { sec: 75 } },
      { t: "pageview", path: "/cart" },
      { t: "click", path: "/cart", m: { tag: "button", text: "Оформить заказ" } },
      { t: "contact_click", path: "/cart", m: { kind: "whatsapp" } },
    ],
  }, HUMAN_UA, "203.0.113.10");
  if (c1 === 200) ok("сид: визит-поток покупателя (13 событий)"); else bad(`сид потока: ${c1}`);

  const c2 = await collect({
    sid: `t171e-looker-${RUN}`, vid: `t171elooker${RUN}`, env: ENV, sig: SIG,
    events: [
      { t: "pageview", path: "/" },
      { t: "click", path: "/", m: { tag: "a", text: "Каталог", href: "/catalog" } },
      { t: "pageview", path: "/catalog" },
    ],
  }, HUMAN_UA, "192.0.2.55");
  if (c2 === 200) ok("сид: зритель"); else bad(`сид зрителя: ${c2}`);

  // длинный визит: 130 кликов одним батчем, без pageview
  const longClicks = [];
  for (let i = 0; i < 130; i++) {
    longClicks.push({ t: "click", path: "/catalog", m: { tag: "button", text: `Подарок ${i + 1}` } });
  }
  const c3 = await collect({
    sid: `t171e-long-${RUN}`, screen: "1366x768", env: ENV, sig: SIG,
    events: longClicks,
  }, HUMAN_UA, "198.51.100.77");
  if (c3 === 200) ok("сид: длинный визит (130 кликов одним батчем)"); else bad(`сид длинного: ${c3}`);

  /* ── B. Карточка визита покупателя ── */
  console.log("── B. Карточка визита: шаги, клики, корзина, цифры ──");
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401")) consoleErrors.push(msg.text());
  });
  await page.goto(BASE + "/admin/analytics", { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="analytics-sessions"] tbody tr', { timeout: 20000 });
  await page.waitForTimeout(800);

  // покупатель ищется по маске IP 203.0.xxx.xxx (XFF в сиде)
  const buyerRow = page.locator('[data-testid="analytics-sessions"] tbody tr', { hasText: "203.0." }).first();
  if ((await buyerRow.count()) === 0) bad("строка покупателя (203.0.xxx.xxx) не найдена");
  await buyerRow.locator("button", { hasText: "Визит" }).click();
  await page.waitForSelector('[data-testid="analytics-timeline"]', { timeout: 15000 });
  await page.waitForSelector('[data-testid="analytics-timeline-stats"]', { timeout: 15000 });
  await page.waitForTimeout(600);

  const cardText = await page.locator('[data-testid="analytics-timeline"]').innerText();

  // шапка: честные счётчики за ВЕСЬ визит
  if (/кликов:\s*3/.test(cardText)) ok("шапка: «кликов: 3»"); else bad("шапка: нет «кликов: 3»");
  if (/в корзину:\s*1/.test(cardText)) ok("шапка: «в корзину: 1»"); else bad("шапка: нет «в корзину: 1»");
  if (/подарков смотрел:\s*1/.test(cardText)) ok("шапка: «подарков смотрел: 1»"); else bad("шапка: нет подарков");
  if (/контакты:\s*1/.test(cardText)) ok("шапка: «контакты: 1»"); else bad("шапка: нет контактов");
  if (cardText.includes("постоянный посетитель")) ok("шапка: бейдж «постоянный посетитель» (vid)"); else bad("нет бейджа постоянного");
  if (/событий:\s*13/.test(cardText)) ok("шапка: «событий: 13»"); else bad("шапка: нет «событий: 13»");
  if (cardText.includes("Отпечаток:")) ok("шапка: отпечаток на месте (task134)"); else bad("нет отпечатка");
  if (cardText.includes("Ход визита")) ok("заголовок «Ход визита»"); else bad("нет «Ход визита»");
  if (cardText.includes("Прямой заход") === false && cardText.includes("yandex.ru")) ok("источник: yandex.ru"); else bad("источник не показан");
  if (cardText.includes("Chrome 126") && cardText.includes("Windows")) ok("устройство: «Chrome 126 · Windows»"); else bad("устройство не распознано: " + (cardText.match(/Устройство[\s\S]{0,60}/)?.[0] ?? ""));

  // шаги по страницам
  if (cardText.includes("Главная")) ok("шаг: «Главная»"); else bad("нет шага «Главная»");
  if (cardText.includes("Каталог подарков")) ok("шаг: клик «Каталог подарков» виден"); else bad("нет клика «Каталог подарков»");
  if (/Подарок:\s*Сладкий набор Лакомка/.test(cardText)) ok("шаг: «Подарок: Сладкий набор Лакомка» (имя из gift_view)"); else bad("нет шага подарка по имени");
  if (cardText.includes("Корзина")) ok("шаг: «Корзина»"); else bad("нет шага «Корзина»");

  // клики по-человечески
  if (cardText.includes("Клик по кнопке «Каталог подарков»")) ok("клик: «Клик по кнопке «Каталог подарков»»"); else bad("клик каталога не по-человечески");
  if (cardText.includes("Клик по кнопке «В корзину»")) ok("клик: «Клик по кнопке «В корзину»»"); else bad("клик корзины не по-человечески");
  if (cardText.includes("Клик по кнопке «Оформить заказ»")) ok("клик: «Клик по кнопке «Оформить заказ»»"); else bad("клик заказа не по-человечески");
  if (cardText.includes("Клик по контакту: WhatsApp")) ok("контакт: «Клик по контакту: WhatsApp»"); else bad("нет описания контакта");

  // корзина зелёным, скролл, дюрации, секунды
  // (область ul li — только строки событий, шаг-«li» это родительский ol > li)
  const cartLi = page
    .locator('[data-testid="analytics-timeline"] ul li', { hasText: "В корзину: «Сладкий набор Лакомка»" })
    .first();
  if ((await cartLi.count()) > 0) ok("строка корзины: «В корзину: «Сладкий набор Лакомка»»");
  else bad("нет строки корзины с именем подарка");
  const cartClass = (await cartLi.count()) > 0 ? await cartLi.getAttribute("class") : "";
  if (cartClass && cartClass.includes("order-soft")) ok("строка корзины зелёная (order-soft)"); else bad("корзина без зелёной подсветки");
  if (cardText.includes("Доскроллил до 45%")) ok("скролл: «Доскроллил до 45%»"); else bad("нет описания скролла");
  if (cardText.includes("38 с")) ok("дюрация шага «Каталог»: 38 с (leave.sec)"); else bad("нет дюрации 38 с");
  if (cardText.includes("1 мин 15 с")) ok("дюрация шага подарка: «1 мин 15 с» (75 с)"); else bad("нет дюрации 1 мин 15 с");
  if (/\d{2}:\d{2}:\d{2}/.test(cardText)) ok("время шагов/событий с секундами (Хабаровск)"); else bad("нет ЧЧ:ММ:СС");
  if (cardText.includes("Ушёл со страницы")) ok("строка «Ушёл со страницы»"); else bad("нет строки ухода");

  // сырого дампа meta больше нет
  if (/tag:\s*button/.test(cardText)) bad("сырой дамп meta («tag: button») всё ещё виден");
  else ok("анти-маркер: сырого дампа meta нет");

  // инвариант «li» = событиям (13 событий потока)
  const flowLi = await page.locator('[data-testid="analytics-timeline"] li').count();
  if (flowLi === 13) ok("инвариант: 13 «li» на 13 событий потока"); else bad(`li потока: ${flowLi}, ожидалось 13`);

  // Esc закрывает карточку (Task 171)
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="analytics-timeline"]', { state: "detached", timeout: 5000 });
  ok("Esc закрывает карточку визита");
  await page.waitForTimeout(300);

  /* ── C. Длинный визит: шаги не ломают «Показать ещё» ── */
  console.log("── C. Длинный визит: 100 → 130, блок «Начало визита» ──");
  const longRow = page.locator('[data-testid="analytics-sessions"] tbody tr', { hasText: "198.51." }).first();
  if ((await longRow.count()) === 0) bad("строка длинного визита (198.51.xxx.xxx) не найдена");
  await longRow.locator("button", { hasText: "Визит" }).click();
  await page.waitForSelector('[data-testid="analytics-timeline"]', { timeout: 15000 });
  await page.waitForTimeout(800);
  const longText = await page.locator('[data-testid="analytics-timeline"]').innerText();
  if (longText.includes("Начало визита")) ok("визит без pageview: блок «Начало визита»"); else bad("нет блока «Начало визита»");
  if (longText.includes("Клик по кнопке «Подарок 1»")) ok("клики длинного визита описаны по-человечески"); else bad("клики длинного не описаны");
  const firstCount = await page.locator('[data-testid="analytics-timeline"] li').count();
  if (firstCount === 100) ok("инвариант: первые 100 «li»"); else bad(`сразу li: ${firstCount}`);
  const moreBtn = page.locator('[data-testid="analytics-load-more"]');
  const moreText = await moreBtn.textContent().catch(() => "");
  if (moreText.includes("30")) ok("кнопка «Показать ещё (30)»"); else bad(`текст кнопки: ${moreText}`);
  await moreBtn.click();
  await page.waitForTimeout(1200);
  const fullCount = await page.locator('[data-testid="analytics-timeline"] li').count();
  if (fullCount === 130) ok("после догрузки: 130 «li»"); else bad(`после догрузки: ${fullCount}`);
  if ((await moreBtn.count()) === 0) ok("кнопка «Показать ещё» скрылась"); else bad("кнопка осталась");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="analytics-timeline"]', { state: "detached", timeout: 5000 });

  if (consoleErrors.length > 0) bad(`консоль: ${consoleErrors.slice(0, 3).join(" | ")}`); else ok("консоль чиста (без 401-зондов)");

  await browser.close();
  console.log(fails === 0 ? "E2E_OK" : `FAIL_TOTAL=${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => { console.log("FAIL crash:", e.message); process.exit(1); });
