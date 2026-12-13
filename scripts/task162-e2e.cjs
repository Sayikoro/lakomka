/* Task 162 e2e: детальная аналитика на стенде :8099.
 * A) Человек (UA Chrome, webdriver замаскирован, кука lk_vid предзадана
 *    t162e-human-01): заход с ?utm_source=e2e162 → батч collect с vid+UTM,
 *    кука живёт.
 * B) Возврат: lk_sid_ts устарел на 31 мин → новая сессия → тот же vid,
 *    второй визит без UTM (в адресе его нет) — visits=2 у посетителя.
 * C) Бот (UA YandexBot, кука t162e-bot-01): сессия is_bot=1 сразу.
 * D) Админка /admin/analytics: карточки «Посетители (куки)»/«Вернулись снова»,
 *    таблица «Постоянные посетители» с человеком (visits=2, utm e2e162)
 *    и ботом, фильтр «Боты», UTM-блок с e2e162.
 * E) КАРТОЧКА ПОСЕТИТЕЛЯ: клик по строке «Постоянные посетители» →
 *    модалка с vid, статусом, UTM, техникой и таймлайном обоих визитов.
 * Запуск: node scripts/task162-e2e.cjs http://127.0.0.1:8099
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8099";
const ADMIN = { email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" };
const HUMAN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const BOT_UA = "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)";
const STEALTH = () => {
  /* Playwright headless: webdriver и отсутствие window.chrome — два самых
     дорогих флага botScore (70+35). Маскируем оба, чтобы e2e-визиты
     считались людьми, как и реальные браузеры. */
  Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  if (typeof window !== "undefined" && window.chrome === undefined) {
    window.chrome = { runtime: {} };
  }
};

let fails = 0;
const ok = (m) => console.log(`  OK  ${m}`);
const bad = (m) => { fails++; console.log(`  FAIL ${m}`); };

const COOKIE = (vid) => `
document.cookie = "lk_vid=${vid}; Max-Age=34560000; Path=/; SameSite=Lax";
`;

async function waitCollect(page) {
  const req = await page.waitForRequest(
    (r) => r.url().includes("/api/analytics/collect") && r.method() === "POST",
    { timeout: 20000 },
  );
  return JSON.parse(req.postData() || "{}");
}

(async () => {
  const browser = await chromium.launch();

  /* ── A. Человек с UTM ── */
  const hctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: HUMAN_UA,
    locale: "ru-RU",
  });
  await hctx.addInitScript(STEALTH);
  /* Кука ДО старта приложения — document.cookie видит её в первом флеше */
  await hctx.addInitScript(COOKIE("t162e-human-01"));
  const hp = await hctx.newPage();
  await hp.goto(BASE + "/?utm_source=e2e162&utm_medium=test&utm_campaign=task162", { waitUntil: "load", timeout: 30000 });
  /* движения мыши — человеческий ввод для sig.mm (no-input не штрафуется) */
  await hp.mouse.move(200, 300);
  await hp.mouse.move(400, 380);
  const p1 = await waitCollect(hp);
  (p1.vid === "t162e-human-01" && p1.events?.some((e) => e.t === "pageview"))
    ? ok("человек: батч collect с vid=t162e-human-01 и pageview")
    : bad(`человек: батч без vid/pageview: ${JSON.stringify(p1).slice(0, 160)}`);
  (p1.utm && p1.utm.source === "e2e162" && p1.utm.campaign === "task162")
    ? ok("человек: UTM из адреса ушёл на сервер (source=e2e162, campaign=task162)")
    : bad(`человек: UTM потерялся: ${JSON.stringify(p1.utm)}`);
  const ck = (await hctx.cookies()).find((c) => c.name === "lk_vid");
  ck && ck.value === "t162e-human-01"
    ? ok("кука lk_vid выставлена и не перезаписана")
    : bad(`кука lk_vid: ${JSON.stringify(ck)}`);

  /* ── B. Возврат через 31 минуту — новая сессия, тот же vid ── */
  await hp.evaluate(() => localStorage.setItem("lk_sid_ts", String(Date.now() - 31 * 60 * 1000)));
  await hp.goto(BASE + "/catalog/", { waitUntil: "load", timeout: 30000 });
  await hp.mouse.move(150, 220);
  await hp.mouse.move(320, 310);
  const p2 = await waitCollect(hp);
  p2.vid === "t162e-human-01" && p2.sid && p2.sid !== p1.sid
    ? ok("возврат: тот же vid, НОВАЯ сессия (lk_sid_ts устарел)")
    : bad(`возврат: vid=${p2.vid}, sid совпадает со старым? ${p2.sid === p1.sid}`);
  !p2.utm
    ? ok("возврат: без UTM в адресе — utm не присылается (source сохранился на сервере)")
    : bad(`возврат: неожиданный utm ${JSON.stringify(p2.utm)}`);

  /* ── C. Бот по UA ── */
  const bctx = await browser.newContext({
    viewport: { width: 800, height: 600 },
    userAgent: BOT_UA,
  });
  await bctx.addInitScript(COOKIE("t162e-bot-01"));
  const bp = await bctx.newPage();
  await bp.goto(BASE + "/", { waitUntil: "load", timeout: 30000 });
  const pb = await waitCollect(bp);
  pb.vid === "t162e-bot-01"
    ? ok("бот: батч collect с vid=t162e-bot-01 (UA YandexBot)")
    : bad(`бот: vid=${pb.vid}`);

  /* ── D. Админка: сводка, постоянные посетители, UTM, фильтры ── */
  await hp.goto(BASE + "/admin/login/", { waitUntil: "load", timeout: 30000 });
  const logged = await hp.evaluate(async (creds) => {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(creds),
    });
    return r.ok;
  }, ADMIN);
  logged ? ok("логин супер-админом") : bad("логин не прошёл");

  await hp.goto(BASE + "/admin/analytics/", { waitUntil: "load", timeout: 30000 });
  await hp.waitForSelector('[data-testid="analytics-visitors"]', { timeout: 20000 })
    .then(() => ok("раздел «Постоянные посетители» отрисован (таблица)"))
    .catch(() => bad("таблица «Постоянные посетители» не отрисовалась"));

  const api = await hp.evaluate(async () => {
    const r = await fetch("/api/admin/analytics/visitors?days=1&per_page=50", {
      credentials: "include", cache: "no-store",
    });
    return (await r.json())?.data ?? null;
  });
  const hu = api?.items?.find((v) => v.vid === "t162e-human-01");
  const bo = api?.items?.find((v) => v.vid === "t162e-bot-01");
  hu && hu.visits === 2 && hu.bot_visits === 0
    ? ok("API: человек t162e-human-01 — visits=2, ботов 0")
    : bad(`API человек: ${JSON.stringify(hu)}`);
  hu && hu.utm_source === "e2e162"
    ? ok("API: у человека сохранён utm_source=e2e162")
    : bad(`API utm: ${JSON.stringify(hu?.utm_source)}`);
  (hu && hu.pageviews >= 2) ? ok("API: pageviews человека >= 2") : bad(`API pageviews: ${JSON.stringify(hu?.pageviews)}`);
  bo && bo.bot_visits >= 1
    ? ok("API: бот t162e-bot-01 — bot_visits >= 1")
    : bad(`API бот: ${JSON.stringify(bo)}`);

  (await hp.locator('[data-testid="analytics-visitors"] tr', { hasText: "t162e-hu" }).count()) > 0
    ? ok("таблица: строка человека видна")
    : bad("таблица: строки человека нет");

  await hp.click('[data-testid="analytics-visitor-filter"] button:has-text("Боты")');
  await hp.waitForTimeout(1200);
  (await hp.locator('[data-testid="analytics-visitors"] tr', { hasText: "t162e-bo" }).count()) > 0
    ? ok("фильтр «Боты»: строка бота видна")
    : bad("фильтр «Боты»: строки бота нет");
  (await hp.locator('[data-testid="analytics-visitors"] tr', { hasText: "t162e-hu" }).count()) === 0
    ? ok("фильтр «Боты»: человек скрыт")
    : bad("фильтр «Боты»: человек не скрыт");
  await hp.click('[data-testid="analytics-visitor-filter"] button:has-text("Люди")');
  await hp.waitForTimeout(1200);
  (await hp.locator('[data-testid="analytics-visitors"] tr', { hasText: "t162e-hu" }).count()) > 0
    ? ok("фильтр «Люди»: человек вернулся")
    : bad("фильтр «Люди»: человек не вернулся");

  (await hp.locator('[data-testid="analytics-utm-sources"]', { hasText: "e2e162" }).count()) > 0
    ? ok("UTM-блок «Откуда приходят»: e2e162 виден")
    : bad("UTM-блок: e2e162 не найден");
  (await hp.getByText("Посетители (куки)", { exact: false }).count()) > 0
    ? ok("сводка: карточка «Посетители (куки)» на месте")
    : bad("сводка: карточки «Посетители (куки)» нет");
  (await hp.getByText("Вернулись снова", { exact: false }).count()) > 0
    ? ok("сводка: карточка «Вернулись снова» на месте")
    : bad("сводка: карточки «Вернулись снова» нет");

  /* ── E. Карточка посетителя: клик по строке → модалка со всем поведением ── */
  await hp.click('[data-testid="analytics-visitors"] [data-testid="analytics-visitors-row"]:has-text("t162e-hu")');
  await hp
    .waitForSelector('[data-testid="analytics-visitor-card"]', { timeout: 10000 })
    .then(() => ok("карточка: клик по строке посетителя открыл модалку"))
    .catch(() => bad("карточка: модалка по клику не открылась"));

  const vidShown = await hp.textContent('[data-testid="analytics-visitor-card-vid"]').catch(() => "");
  vidShown && vidShown.includes("t162e-human-01")
    ? ok("карточка: vid посетителя показан целиком")
    : bad(`карточка: vid не тот (${vidShown})`);

  await hp
    .waitForSelector('[data-testid="analytics-visitor-card-timeline"]', { timeout: 10000 })
    .then(() => ok("карточка: таймлайн всех визитов отрисован"))
    .catch(() => bad("карточка: таймлайна нет"));

  const cardText = await hp.textContent('[data-testid="analytics-visitor-card"]').catch(() => "");
  cardText.includes("Визит 1 из 2")
    ? ok("карточка: два визита человека сгруппированы («Визит 1 из 2»)")
    : bad("карточка: визиты не сгруппированы по 2");
  cardText.includes("Визит 2 из 2")
    ? ok("карточка: показан и второй визит")
    : bad("карточка: второго визита нет");
  cardText.includes("e2e162")
    ? ok("карточка: UTM-метка e2e162 видна в источниках")
    : bad("карточка: UTM e2e162 потерялся");
  cardText.includes("Человек")
    ? ok("карточка: статус «Человек» показан")
    : bad("карточка: нет статуса человека");
  cardText.includes("Техника и отпечаток")
    ? ok("карточка: блок «Техника и отпечаток» на месте")
    : bad("карточка: нет блока техники");
  (await hp.locator('[data-testid="analytics-visitor-card-timeline"] li').count()) >= 2
    ? ok("карточка: события таймлайна (страницы) видны по визитам")
    : bad("карточка: событий в таймлайне < 2");

  /* Закрытие карточки */
  await hp.click('[data-testid="analytics-visitor-card"] [aria-label="Закрыть карточку"]');
  (await hp.locator('[data-testid="analytics-visitor-card"]').count()) === 0
    ? ok("карточка: закрывается крестиком")
    : bad("карточка: не закрылась");

  await browser.close();
  console.log(fails === 0 ? "ALL_GREEN" : `FAILED:${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => {
  console.error("E2E CRASH:", e);
  process.exit(1);
});
