/* Task 175 E2E: вкладка «Витрина» в Настройках — все визуальные эффекты и
 * прочее «для фронта» в отдельной категории.
 *
 * Стенд :8097 (.deploy-package, собран MODE=both). Сценарии:
 * A) /admin/settings: по умолчанию вкладка «Основные» — контакты/SMTP/
 *    аналитика; витринных секций («Снегопад», «Появление попапов») НЕТ.
 * B) Клик по вкладке «Витрина»: hero, «Появление попапов» (12 радио),
 *    «Снегопад», «PDF по подаркам»; полей почты/SMTP на вкладке нет.
 * C) Частичное сохранение витрины: выбрать «Желе» → «Сохранить витрину» →
 *    API: popup_effect=jelly, при этом smtp_host/admin_email НЕ изменились;
 *    после переключения вкладок радио остаётся «jelly» (lifted-стейт).
 *    Вернуть «Жвачку» через UI и проверить /api/settings/public.
 * D) Частичное сохранение «Основных»: снять/поставить дубль заказов на email →
 *    API: notify_admin_email сменился, витринные keys не тронуты.
 * E) Deep-link: ?tab=shop открывает «Витрину» сразу; ?tab=log → «Безопасность».
 * F) Консоль браузера без ошибок.
 *
 * Запуск: node scripts/task175-e2e.cjs http://127.0.0.1:8097
 */
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:8097";
const ADMIN_LOGIN = process.env.ADMIN_LOGIN || "admin@lakomka.local";
const ADMIN_PASS = process.env.ADMIN_PASS || "Lakomka2026!";
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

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
      /* медиа песочницы нет (uploads вне пакета), штатный 401 анонимной
         проверки auth, сторонняя аналитика из продовых настроек — шум среды */
      if (/\/uploads\//.test(url)) return;
      /* Link-prefetch статического экспорта Next 16: браузер запрашивает
         <route>.txt?_rsc=… для страниц в зоне видимости; на стенде .txt не
         запечён (dev-router отдаёт HTML), 404 — шум среды, не поведение
         приложения (фича Task 175 ссылок не добавляла) */
      if (/\.txt\?_rsc=/.test(url)) return;
      if (/\/api\/auth\//.test(url) && /401|Unauthorized/.test(m.text())) return;
      if (/mc\.yandex|yastatic|metrika/i.test(url)) return;
      if (/ERR_CERT_AUTHORITY_INVALID/.test(m.text())) return;
      consoleErrors.push(m.text() + " @ " + url);
    }
  });
  page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));

  const api = async (path, opts) =>
    page.evaluate(async ({ path, opts }) => {
      const r = await fetch(path, { cache: "no-store", ...opts });
      let j = null;
      try { j = await r.json(); } catch { /* пусто */ }
      return { status: r.status, json: j };
    }, { path, opts });

  const bodyHas = (text) =>
    page.evaluate((t) => document.body.innerText.includes(t), text);

  /* ── Логин ── */
  console.log("── 0. Логин в админку ──");
  /* fetch с относительным URL не работает из about:blank (origin null) —
     сначала открываем любую страницу стенда */
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_LOGIN, password: ADMIN_PASS }),
  });
  login.status === 200 ? ok("логин админа на стенде") : bad(`логин не удался (${login.status})`);

  /* ── A. Вкладка «Основные» по умолчанию ── */
  console.log("── A. /admin/settings: вкладка «Основные» ──");
  await page.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1200);
  (await bodyHas("Контакты и почта")) ? ok("«Основные»: контакты и почта") : bad("нет «Контакты и почта»");
  (await bodyHas("Аналитика и уведомления")) ? ok("«Основные»: аналитика и уведомления") : bad("нет аналитики");
  const noSnow = !(await bodyHas("Падающий снег в Hero-блоке"));
  noSnow ? ok("витринного «Снегопада» на «Основных» нет") : bad("«Снегопад» остался на «Основных»");
  const noFx = !(await bodyHas("Появление попапов"));
  noFx ? ok("«Появление попапов» на «Основных» нет") : bad("эффекты попапов остались на «Основных»");

  /* ── B. Вкладка «Витрина» ── */
  console.log("── B. Вкладка «Витрина»: всё для фронта ──");
  await page.click('[data-testid="tab-shop"]');
  await page.waitForTimeout(400);
  for (const t of [
    "Главная картинка (фон hero)",
    "Появление попапов",
    "Падающий снег в Hero-блоке",
    "PDF по подаркам",
    "Карточка товара в каталоге",
  ]) {
    (await bodyHas(t)) ? ok(`на «Витрине» есть: ${t}`) : bad(`на «Витрине» нет: ${t}`);
  }
  const noMail = !(await bodyHas("Контакты и почта"));
  noMail ? ok("почты/SMTP на «Витрине» нет (категории разделены)") : bad("SMTP попал на «Витрину»");
  const radios = await page.locator('[data-testid="popup-effect-section"] input[type="radio"]').count();
  radios === 12 ? ok("радио эффектов: ровно 12 (один включён)") : bad(`радио ${radios} вместо 12`);

  /* ── C. Частичное сохранение витрины ── */
  console.log("── C. «Сохранить витрину» меняет только витринные ключи ──");
  const before = await api("/api/admin/settings");
  const oldSmtp = before.json?.data?.smtp_host ?? "";
  const oldEmail = before.json?.data?.admin_email ?? "";
  await page.click('[data-testid="popup-effect-jelly"]');
  await page.click('[data-testid="save-shop"]');
  await page.waitForTimeout(900);
  const after = await api("/api/admin/settings");
  after.json?.data?.popup_effect === "jelly"
    ? ok("popup_effect=jelly сохранён вкладкой «Витрина»")
    : bad("popup_effect не jelly: " + JSON.stringify(after.json?.data?.popup_effect));
  (after.json?.data?.smtp_host ?? "") === oldSmtp && (after.json?.data?.admin_email ?? "") === oldEmail
    ? ok("почта/SMTP не тронуты витринным сохранением")
    : bad("витринное сохранение задело «Основные»!");
  /* lifted-стейт: переключение вкладок не сбрасывает выбор */
  await page.locator('button', { hasText: "Основные" }).first().click();
  await page.waitForTimeout(250);
  await page.click('[data-testid="tab-shop"]');
  await page.waitForTimeout(300);
  const stillJelly = await page.evaluate(
    () => document.querySelector('[data-testid="popup-effect-section"] input[type="radio"]:checked')?.value ?? null
  );
  stillJelly === "jelly"
    ? ok("после переключения вкладок выбор остался «jelly» (свежий стейт)")
    : bad("переключение вкладок потеряло сохранённый выбор: " + stillJelly);
  /* вернуть «Жвачку» через UI */
  await page.click('[data-testid="popup-effect-gum"]');
  await page.click('[data-testid="save-shop"]');
  await page.waitForTimeout(900);
  const pub = await api("/api/settings/public");
  pub.json?.data?.popup_effect === "gum"
    ? ok("витрина видит gum после возврата через UI")
    : bad("публичный эффект не gum: " + JSON.stringify(pub.json?.data?.popup_effect));

  /* ── D. Частичное сохранение «Основных» ── */
  console.log("── D. «Сохранить» на «Основных» меняет только основные ключи ──");
  const before2 = await api("/api/admin/settings");
  const oldNotify = before2.json?.data?.notify_admin_email ?? "1";
  const oldFx = before2.json?.data?.popup_effect ?? "gum";
  const oldHero = before2.json?.data?.hero_image ?? "";
  await page.locator('button', { hasText: "Основные" }).first().click();
  await page.waitForTimeout(300);
  await page.click('[data-testid="notify-admin-toggle"]'); // снять галочку (или вернуть)
  await page.click('[data-testid="save-main"]');
  await page.waitForTimeout(900);
  const after2 = await api("/api/admin/settings");
  after2.json?.data?.notify_admin_email !== oldNotify
    ? ok("notify_admin_email переключён «Основными»")
    : bad("галочка дублей не переключилась");
  (after2.json?.data?.popup_effect ?? "") === oldFx && (after2.json?.data?.hero_image ?? "") === oldHero
    ? ok("витринные ключи (popup_effect/hero_image) не задеты основным сохранением")
    : bad("основное сохранение задело витрину!");
  /* вернуть как было */
  await page.click('[data-testid="notify-admin-toggle"]');
  await page.click('[data-testid="save-main"]');
  await page.waitForTimeout(900);
  const fin = await api("/api/admin/settings");
  fin.json?.data?.notify_admin_email === oldNotify
    ? ok("исходное состояние дублей восстановлено")
    : bad("откат дублей не удался");

  /* ── E. Deep-link вкладок ── */
  console.log("── E. Deep-link ?tab=shop / ?tab=log ──");
  await page.goto(BASE + "/admin/settings?tab=shop", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(900);
  (await bodyHas("Появление попапов"))
    ? ok("?tab=shop сразу открывает «Витрину»")
    : bad("?tab=shop не открыл «Витрину»");
  await page.goto(BASE + "/admin/settings?tab=log", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(900);
  (await bodyHas("Журнал действий"))
    ? ok("легаси ?tab=log по-прежнему ведёт в «Безопасность»")
    : bad("?tab=log сломался");

  /* ── F. Консоль ── */
  console.log("── F. Консоль браузера ──");
  consoleErrors.length === 0
    ? ok("консоль без ошибок")
    : bad("ошибки консоли: " + consoleErrors.slice(0, 4).join(" | "));

  await browser.close();
  console.log("");
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})().catch((e) => {
  console.error("FATAL: " + e.message);
  process.exit(1);
});
