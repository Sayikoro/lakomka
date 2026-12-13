/* Task 164 e2e: вкладка «Безопасность» в Настройках (стенд :8101).
 * A) Логин сид-админа (без 2FA) → Настройки → вкладка «Безопасность»:
 *    4 суб-вкладки (2ФА / Входы / Журнал действий / Щит).
 * B) 2FA через UI: «Включить» → QR (Task 165) + секрет группами по 4 →
 *    код (RFC 6238 считаем в тесте) → «включена»; таблица пользователей
 *    показывает статус.
 * C) Вход с 2FA через UI: логаут → пароль → поле login-totp → код → дашборд.
 * D) Супер-админ сбрасывает 2FA из «Безопасности» → «выключена»,
 *    журнал действий содержит метку сброса.
 * E) Переносы: на «Пользователях» нет вкладки «Входы», в «Обслуживании»
 *    нет rate-limit, журнал входов и щит открываются из «Безопасности»;
 *    карточка 2FA на «Обзоре» на месте.
 * Запуск: node scripts/task164-e2e.cjs http://127.0.0.1:8101
 */
const { chromium } = require("playwright");
const crypto = require("crypto");
const BASE = process.argv[2] || "http://127.0.0.1:8101";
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

/* ── TOTP (RFC 6238) в JS — тот же алгоритм, что в backend/src/Totp.php ── */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32decode(s) {
  let bits = 0, val = 0, out = Buffer.alloc(Math.floor((s.length * 5) / 8));
  let pos = 0;
  for (const ch of s.toUpperCase()) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) { bits -= 8; out[pos++] = (val >> bits) & 0xff; }
  }
  return out.subarray(0, pos);
}
function totpAt(secret, stepOffset = 0) {
  const key = b32decode(secret);
  const counter = Math.floor(Date.now() / 30000) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0x0f;
  const v = ((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3];
  return String(v % 1000000).padStart(6, "0");
}

async function apiLogin(BASE, body) {
  const r = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  /* ── A. Логин без 2FA и открытие «Безопасности» ── */
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, userAgent: HUMAN_UA, locale: "ru-RU" });
  await ctx.addInitScript(STEALTH);
  const ap = await ctx.newPage();
  const errors = [];
  ap.on("pageerror", (e) => errors.push(String(e)));

  const smoke = await apiLogin(BASE, { email: ADMIN.email, password: ADMIN.password });
  smoke.status === 200 && smoke.json?.data?.token
    ? ok("API: логин сид-админа без 2FA (сброс до теста сработал)")
    : bad(`API: логин ${smoke.status} (ожидали 200 без кода)`);
  await ctx.addCookies([{ name: "admin_token", value: smoke.json.data.token, url: BASE }]);

  await ap.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await ap.locator('[data-testid="tab-security"]').click();
  const sec = ap.locator('[data-testid="security-tab"]');
  await sec.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await sec.count()) > 0 ? ok("настройки: вкладка «Безопасность» открылась") : bad("настройки: security-tab нет");
  for (const t of ["sec-sub-2fa", "sec-sub-logins", "sec-sub-log", "sec-sub-shield"]) {
    (await ap.locator(`[data-testid="${t}"]`).count()) > 0
      ? ok(`безопасность: суб-вкладка ${t}`)
      : bad(`безопасность: нет ${t}`);
  }

  /* ── B. Включаем 2FA через UI ── */
  await ap.locator('[data-testid="sec-sub-2fa"]').click();
  const accSec = ap.locator('[data-testid="account-security"]');
  await accSec.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await accSec.count()) > 0 ? ok("безопасность: карточка «Аккаунт и безопасность»") : bad("карточки 2FA нет");
  const usersTable = ap.locator('[data-testid="totp-users-table"]');
  await usersTable.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await usersTable.count()) > 0 ? ok("безопасность: таблица 2FA пользователей") : bad("таблицы 2FA нет");
  const adminRow = usersTable.locator("tr", { has: ap.locator('[data-testid="totp-user-email"]', { hasText: ADMIN.email }) });
  (await adminRow.count()) > 0 ? ok("таблица: строка сид-админа") : bad("таблица: нет строки админа");

  await ap.locator('[data-testid="totp-start"]').click();
  await ap.locator('[data-testid="totp-qr"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await ap.locator('[data-testid="totp-qr"]').count()) > 0
    ? ok("настройка: QR-код для сканирования показан (Task 165)")
    : bad("настройка: QR-кода нет — привязать приложение нечем");
  await ap.locator('[data-testid="totp-copy"]').waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  (await ap.locator('[data-testid="totp-copy"]').count()) > 0
    ? ok("настройка: кнопка копирования секрета")
    : bad("настройка: нет кнопки копирования секрета");
  const secretRaw = (await ap.locator('[data-testid="totp-secret"]').textContent().catch(() => "")).trim();
  /^[A-Z2-7]{4}( [A-Z2-7]{4})*$/.test(secretRaw)
    ? ok(`настройка: секрет показан группами по 4 (${secretRaw.length} симв. с пробелами)`)
    : bad(`секрет не группирован: «${secretRaw.slice(0, 40)}»`);
  const secret = secretRaw.replace(/\s+/g, "");
  /^[A-Z2-7]{32}$/.test(secret) ? ok("настройка: секрет без пробелов — 32 симв. Base32") : bad(`секрет: «${secret}»`);
  const code1 = totpAt(secret);
  await ap.locator('[data-testid="totp-code"]').fill(code1);
  await ap.getByRole("button", { name: "Включить", exact: true }).click();
  await ap.locator('[data-testid="totp-enabled"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await ap.locator('[data-testid="totp-enabled"]').count()) > 0
    ? ok("2FA включена через UI (зелёный статус)")
    : bad("после подтверждения статус «включена» не показан");
  await ap.waitForTimeout(800);
  const rowTxt = (await adminRow.textContent().catch(() => "")) || "";
  rowTxt.includes("включена") ? ok("таблица: у админа «включена»") : bad(`таблица: статус не обновился («${rowTxt.slice(0, 80)}»)`);

  /* ── C. Вход с 2FA через UI ── */
  await ap.goto(BASE + "/api/auth/logout", { waitUntil: "load" }).catch(() => {});
  await ctx.clearCookies();
  const lp = await ctx.newPage();
  await lp.goto(BASE + "/admin/login", { waitUntil: "load", timeout: 30000 });
  await lp.fill("#login-email", ADMIN.email);
  await lp.fill("#login-password", ADMIN.password);
  await lp.getByRole("button", { name: "Войти" }).click();
  await lp.locator('[data-testid="login-totp"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await lp.locator('[data-testid="login-totp"]').count()) > 0
    ? ok("вход: после пароля появилось поле кода 2FA")
    : bad("вход: поле кода не показано");
  await lp.locator('[data-testid="login-totp"]').fill(totpAt(secret));
  await lp.getByRole("button", { name: "Войти" }).click();
  await lp.waitForURL(/\/admin(?!\/login)/, { timeout: 20000 }).catch(() => {});
  lp.url().includes("/admin") && !lp.url().includes("login")
    ? ok("вход: код принят → админка открылась")
    : bad(`вход с кодом: ${lp.url()}`);

  /* ── D. Сброс 2FA супер-админом из «Безопасности» ── */
  await lp.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await lp.locator('[data-testid="tab-security"]').click();
  await lp.locator('[data-testid="totp-users-table"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  const usersTable2 = lp.locator('[data-testid="totp-users-table"]');
  const row2 = usersTable2.locator("tr", { has: lp.locator('[data-testid="totp-user-email"]', { hasText: ADMIN.email }) });
  await row2.locator('[data-testid="totp-reset"]').click();
  await lp.locator('[data-testid="admin-confirm"]').waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  (await lp.locator('[data-testid="admin-confirm"]').count()) > 0
    ? ok("сброс: диалог подтверждения открылся")
    : bad("сброс: диалога нет");
  await lp.locator('[data-testid="admin-confirm-yes"]').click();
  await lp.waitForTimeout(1500);
  const rowTxt2 = (await row2.textContent().catch(() => "")) || "";
  rowTxt2.includes("выключена") ? ok("сброс: у админа «выключена»") : bad(`сброс: статус не обновился («${rowTxt2.slice(0, 80)}»)`);

  /* Журнал действий: метки 2FA-событий */
  await lp.locator('[data-testid="sec-sub-log"]').click();
  await lp.waitForTimeout(1500);
  const logText = await lp.textContent("body").catch(() => "");
  logText.includes("2FA включена") && logText.includes("2FA сброшена")
    ? ok("журнал действий: записи включения и сброса 2FA")
    : bad("журнал действий: меток 2FA нет");

  /* ── E. Переносы ── */
  /* Входы — в «Безопасности», с записями об успешном входе */
  await lp.locator('[data-testid="sec-sub-logins"]').click();
  await lp.locator('[data-testid="login-ok"]').first().waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await lp.locator('[data-testid="login-ok"]').count()) > 0
    ? ok("журнал входов: записи об успешном входе в «Безопасности»")
    : bad("журнал входов: успешных записей нет");
  /* Щит */
  await lp.locator('[data-testid="sec-sub-shield"]').click();
  await lp.locator('[data-testid="rl-table"], [data-testid="rl-empty"]').first().waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await lp.locator('[data-testid="auto-block-row"]').count()) > 0 &&
  (await lp.locator('[data-testid="rl-clear"]').count()) > 0
    ? ok("щит: авто-блок и сброс лимитов на месте")
    : bad("щит: элементы не найдены");
  /* Пользователи: вкладки «Входы» больше нет */
  await lp.goto(BASE + "/admin/users", { waitUntil: "load", timeout: 30000 });
  await lp.waitForTimeout(1200);
  (await lp.locator('[data-testid="users-tab-logins"]').count()) === 0
    ? ok("пользователи: вкладки «Входы» нет (перенесена)")
    : bad("пользователи: вкладка «Входы» осталась");
  /* Обслуживание: rate-limit нет, бэкапы есть */
  await lp.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await lp.locator('[data-testid="tab-maintenance"]').click();
  await lp.waitForTimeout(1200);
  const maintText = (await lp.textContent("body").catch(() => "")) || "";
  maintText.includes("Резервные копии") && !maintText.includes("Rate-limit")
    ? ok("обслуживание: бэкапы есть, rate-limit переехал")
    : bad("обслуживание: компоновка сломалась");
  /* Обзор: карточка 2FA на месте */
  await lp.goto(BASE + "/admin", { waitUntil: "load", timeout: 30000 });
  await lp.waitForTimeout(1200);
  (await lp.locator('[data-testid="account-security"]').count()) > 0
    ? ok("обзор: карточка «Аккаунт и безопасность» на месте")
    : bad("обзор: карточки 2FA нет");

  const realErrors = errors.filter((e) => !e.includes("401"));
  realErrors.length === 0 ? ok("консоль без JS-ошибок") : bad(`JS-ошибки: ${realErrors[0]}`);

  await browser.close();
  console.log(`\nИТОГО: PASS/FAIL — ошибок: ${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
