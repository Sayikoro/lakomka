/* Task 179 E2E: приветствие «С новым годом» за волной цвета (Sweep).
 *
 * Стенд: .deploy-package :8097 (после MODE=both) или dev-сервер Next
 * (аргумент BASE). Сценарии:
 * A) Декабрь (вне праздничного окна): главная — карточки НЕТ, как бы
 *    ни перезагружали: «показываться он будет… только после окончания
 *    таймера». (Если стенд запущен 1–14 января, сценарий честно
 *    скипается — в окне эффект разрешён.)
 * B) Дебаг /?ny_sweep=preview (декабрь): карточка появляется без
 *    календарного окна, текст «С новым 2027 годом» (год, к которому
 *    ведёт таймер), sessionStorage-флаг НЕ записан, клик закрывает.
 * C) «Январь» через page.clock (2027-01-02): первая загрузка главной
 *    показывает карточку (волна или fallback — без WebGL2/VT), флаг
 *    сессии ставится; перезагрузка той же вкладки — карточки больше
 *    нет (один раз на сессию).
 * D) Админка: Настройки → Витрина — кнопка ny-sweep-preview есть и
 *    открывает новую вкладку с /?ny_sweep=preview.
 * E) Консоль браузера без ошибок.
 *
 * Запуск: node scripts/task179-e2e.cjs http://127.0.0.1:8097
 */
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:8097";
const ADMIN_LOGIN = process.env.ADMIN_LOGIN || "admin@lakomka.local";
const ADMIN_PASS = process.env.ADMIN_PASS || "Lakomka2026!";
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

/* Праздничное окно по часам запуска теста (совпадает с newyear.ts) */
const NY_WINDOW_END_DAY = 14;
const inNyWindow = () => {
  const now = new Date();
  return now.getMonth() === 0 && now.getDate() <= NY_WINDOW_END_DAY;
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") {
      const url = (m.location() && m.location().url) || "";
      if (/\/uploads\//.test(url)) return;
      /* dev-сервер: отсутствующие вторые фото товаров через /_next/image
         (404 данных, не поведение фичи; на статике images unoptimized) */
      if (/_next\/image\?url=/.test(url) && /uploads/.test(url)) return;
      /* blob-ресурс плеера (видео товара) в песочнице не резолвится */
      if (/^blob:/.test(url)) return;
      /* 429 любых /api/*: e2e перезагружает главную ~10 раз за прогон,
         анонимный лимитер честно отвечает «слишком часто» — нагрузка
         теста, не поведение фичи (в проде лимит работает как защита от
         спама, Task 179 его не трогал) */
      if (/status of 429/.test(m.text()) && /\/api\//.test(url)) return;
      if (/\bAPI 429\b/.test(m.text())) return;
      if (/\.txt\?_rsc=/.test(url)) return;
      if (/\/api\/auth\//.test(url) && /401|Unauthorized/.test(m.text())) return;
      if (/mc\.yandex|yastatic|metrika/i.test(url)) return;
      if (/ERR_CERT_AUTHORITY_INVALID/.test(m.text())) return;
      consoleErrors.push(m.text() + " @ " + url);
    }
  });
  page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));

  /* ── A. Декабрь: обычная загрузка — эффекта нет ── */
  console.log("── A. Вне праздничного окна карточки нет ──");
  if (inNyWindow()) {
    ok("стенд запущен в праздничном окне (1–14 января) — сценарий «декабря» скипается");
  } else {
    await page.goto(BASE + "/", { waitUntil: "load", timeout: 60000 });
    await page.waitForTimeout(3000);
    const none = (await page.locator('[data-testid="ny-sweep-greeting"]').count()) === 0;
    none ? ok("до Нового года приветствие не показывается (таймер не досчитал)")
         : bad("карточка показалась ДО окончания таймера");
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(2000);
    const none2 = (await page.locator('[data-testid="ny-sweep-greeting"]').count()) === 0;
    none2 ? ok("перезагрузка в декабре — по-прежнему ничего") : bad("перезагрузка показала карточку");
  }

  /* ── B. Дебаг: ?ny_sweep=preview ── */
  console.log("── B. Дебаг-режим ?ny_sweep=preview ──");
  await page.goto(BASE + "/?ny_sweep=preview", { waitUntil: "load", timeout: 60000 });
  let appeared = true;
  try {
    await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 9000 });
  } catch { appeared = false; }
  appeared ? ok("preview показывает карточку без календарного окна")
           : bad("preview не показал карточку");
  if (appeared) {
    const text = await page.locator(".ny-sweep-title").innerText();
    /С новым 2027 годом/.test(text) ? ok(`надпись: «${text}»`)
      : bad(`надпись не «С новым 2027 годом»: «${text}»`);
    const brand = await page.locator(".ny-sweep-brand").innerText();
    /Лакомка/i.test(brand) ? ok("подпись бренда на карточке") : bad("нет подписи бренда");
    const flag = await page.evaluate(() => {
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith("ny_greeting_shown_")) return sessionStorage.getItem(k);
      }
      return null;
    });
    flag === null ? ok("preview НЕ пишет sessionStorage-флаг") : bad(`preview записал флаг: ${flag}`);
    /* Клик по оверлею закрывает карточку раньше hold-таймера */
    await page.locator('[data-testid="ny-sweep-greeting"]').click();
    try {
      await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { state: "detached", timeout: 2500 });
      ok("клик по оверлею закрывает карточку");
    } catch { bad("клик не закрыл карточку"); }
  }

  /* ── C. «Январь»: первая загрузка праздника ── */
  console.log("── C. Январь 2027 (page.clock): первая загрузка → один раз на сессию ──");
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page2 = await ctx2.newPage();
  await page2.clock.install({ time: new Date("2027-01-02T10:00:00") });
  await page2.goto(BASE + "/", { waitUntil: "load", timeout: 60000 });
  let appeared2 = true;
  try {
    await page2.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 12000 });
  } catch { appeared2 = false; }
  appeared2 ? ok("после окончания таймера (2 января 2027) первая загрузка показывает карточку")
            : bad("в празднике первая загрузка не показала карточку");
  if (appeared2) {
    const flag2 = await page2.evaluate(() => sessionStorage.getItem("ny_greeting_shown_2027"));
    flag2 === "1" ? ok("флаг сессии ny_greeting_shown_2027 записан") : bad("флаг сессии не записан");
    const text2 = await page2.locator(".ny-sweep-title").innerText();
    /С новым 2027 годом/.test(text2) ? ok(`в январе надпись: «${text2}»`) : bad(`в январе надпись: «${text2}»`);
    /* Перезагрузка той же вкладки: один раз за сессию */
    await page2.reload({ waitUntil: "load" });
    await page2.waitForTimeout(3000);
    const none3 = (await page2.locator('[data-testid="ny-sweep-greeting"]').count()) === 0;
    none3 ? ok("перезагрузка в той же сессии — карточка не повторяется")
          : bad("карточка повторилась в той же сессии");
  }
  await ctx2.close();

  /* ── D. Админка: кнопка проверки эффекта ── */
  console.log("── D. Админка: кнопка проверки эффекта ──");
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  const api = async (path, opts) =>
    page.evaluate(async ({ path, opts }) => {
      const r = await fetch(path, { cache: "no-store", ...opts });
      let j = null;
      try { j = await r.json(); } catch { /* пусто */ }
      return { status: r.status, json: j };
    }, { path, opts });
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_LOGIN, password: ADMIN_PASS }),
  });
  login.status === 200 ? ok("логин админа на стенде") : bad(`логин не удался (${login.status})`);
  await page.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.click('[data-testid="tab-shop"]');
  await page.waitForTimeout(500);
  const btn = page.locator('[data-testid="ny-sweep-preview"]');
  (await btn.count()) === 1 ? ok("кнопка «Проверить эффект „С новым годом“» на вкладке «Витрина»")
                            : bad("кнопки ny-sweep-preview нет");
  const [popup] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 8000 }),
    btn.click(),
  ]);
  const popupUrl = popup ? popup.url() : "";
  /ny_sweep=preview/.test(popupUrl) ? ok(`кнопка открыла: ${popupUrl}`)
    : bad(`кнопка открыла не preview: ${popupUrl}`);
  if (popup) {
    try {
      await popup.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 12000 });
      ok("открытая кнопкой вкладка показывает эффект");
    } catch { bad("вкладка кнопки не показала карточку"); }
    await popup.close();
  }

  /* ── E. Консоль ── */
  console.log("── E. Консоль браузера ──");
  consoleErrors.length === 0
    ? ok("консоль без ошибок")
    : bad(`ошибки консоли:\n    ${consoleErrors.slice(0, 5).join("\n    ")}`);

  await browser.close();
  console.log("");
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})();
