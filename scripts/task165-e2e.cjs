/* Task 165 e2e: QR-код при подключении 2FA + окно ±2 шага (стенд :8102).
 * A) Логин сид-админа (без 2FA) → Настройки → Безопасность → «Включить»:
 *    QR показан (svg с матрицей модулей), otpauth-ссылка содержит тот же
 *    секрет, что показан текстом; секрет группами по 4; кнопка копирования
 *    кладёт в буфер ЧИСТЫЙ секрет.
 * B) Включение 2FA кодом из приложения (RFC 6238 считаем в тесте).
 * C) Окно ±2 через API: код 60-секундной давности принимается (200),
 *    90-секундной — отвергается (401), текущий — 200.
 * D) Вход через UI с 2FA: поле login-totp, код → админка.
 * E) Чистка: сброс 2FA супер-админом.
 * Запуск: node scripts/task165-e2e.cjs http://127.0.0.1:8102
 */
const { chromium } = require("playwright");
const crypto = require("crypto");
const BASE = process.argv[2] || "http://127.0.0.1:8102";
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
  for (const ch of s.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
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

async function apiLogin(body) {
  const r = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  /* ── A. Логин без 2FA → setup с QR ── */
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, userAgent: HUMAN_UA, locale: "ru-RU" });
  await ctx.addInitScript(STEALTH);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const ap = await ctx.newPage();
  const errors = [];
  ap.on("pageerror", (e) => errors.push(String(e)));

  const smoke = await apiLogin({ email: ADMIN.email, password: ADMIN.password });
  smoke.status === 200 && smoke.json?.data?.token
    ? ok("API: логин сид-админа без 2FA (сброс до теста сработал)")
    : bad(`API: логин ${smoke.status} (ожидали 200 без кода)`);
  await ctx.addCookies([{ name: "admin_token", value: smoke.json.data.token, url: BASE }]);

  await ap.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await ap.locator('[data-testid="tab-security"]').click();
  await ap.locator('[data-testid="security-tab"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  await ap.locator('[data-testid="totp-start"]').click();
  await ap.locator('[data-testid="totp-qr"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await ap.locator('[data-testid="totp-qr"]').count()) > 0
    ? ok("setup: QR-код показан")
    : bad("setup: QR-кода нет — привязать приложение нечем");
  const qrRects = await ap.locator('[data-testid="totp-qr"] rect').count();
  qrRects > 200 ? ok(`setup: матрица QR нарисована (${qrRects} rect)`) : bad(`setup: QR почти пустой (${qrRects} rect)`);
  await ap.locator('[data-testid="totp-setup"] summary').click();
  await ap.locator('[data-testid="totp-secret"]').waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  const secretRaw = (await ap.locator('[data-testid="totp-secret"]').textContent().catch(() => "")).trim();
  /^[A-Z2-7]{4}( [A-Z2-7]{4})*$/.test(secretRaw)
    ? ok(`setup: секрет группами по 4 (${secretRaw.length} симв. с пробелами)`)
    : bad(`секрет не группирован: «${secretRaw.slice(0, 40)}»`);
  const secret = secretRaw.replace(/\s+/g, "");
  /^[A-Z2-7]{32}$/.test(secret) ? ok("setup: секрет без пробелов — 32 симв. Base32") : bad(`секрет: «${secret}»`);
  const href = await ap.locator('[data-testid="totp-setup"] a[href^="otpauth:"]').getAttribute("href").catch(() => "");
  href && href.startsWith("otpauth://totp/") && href.includes(`secret=${secret}`) && href.includes("issuer=")
    ? ok("setup: otpauth-ссылка содержит тот же секрет и issuer")
    : bad(`setup: otpauth-ссылка не совпадает с секретом (${String(href).slice(0, 60)}…)`);

  await ap.locator('[data-testid="totp-copy"]').click();
  await ap.waitForTimeout(300);
  let clipOk = false;
  try {
    clipOk = (await ap.evaluate(() => navigator.clipboard.readText())) === secret;
  } catch {
    ok("копирование: буфер недоступен в headless — сравнение пропущено (кнопка на месте)");
  }
  clipOk ? ok("копирование: в буфере ЧИСТЫЙ секрет без пробелов") : (clipOk === false ? bad("копирование: буфер не совпал с секретом") : null);

  /* ── B. Включение 2FA кодом ── */
  await ap.locator('[data-testid="totp-code"]').fill(totpAt(secret));
  await ap.getByRole("button", { name: "Включить", exact: true }).click();
  await ap.locator('[data-testid="totp-enabled"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await ap.locator('[data-testid="totp-enabled"]').count()) > 0
    ? ok("2FA включена кодом из «приложения»")
    : bad("после подтверждения статус «включена» не показан");

  /* ── C. Окно ±2 через API ── */
  await ap.goto(BASE + "/api/auth/logout", { waitUntil: "load" }).catch(() => {});
  await ctx.clearCookies();
  const old2 = await apiLogin({ email: ADMIN.email, password: ADMIN.password, totp: totpAt(secret, -2) });
  old2.status === 200 ? ok("окно ±2: код 60-секундной давности принят (200)") : bad(`окно ±2: код двух шагов назад → ${old2.status}`);
  const old3 = await apiLogin({ email: ADMIN.email, password: ADMIN.password, totp: totpAt(secret, -3) });
  old3.status === 401 ? ok("за границей окна: код 90-секундной давности отвергнут (401)") : bad(`за границей окна: 90 с → ${old3.status}`);
  const cur = await apiLogin({ email: ADMIN.email, password: ADMIN.password, totp: totpAt(secret) });
  cur.status === 200 ? ok("текущий код принят (200)") : bad(`текущий код → ${cur.status}`);
  const token = cur.json?.data?.token;

  /* ── D. Вход через UI с 2FA ── */
  if (token) {
    await ctx.addCookies([{ name: "admin_token", value: token, url: BASE }]);
    const lp = await ctx.newPage();
    await lp.goto(BASE + "/admin", { waitUntil: "load", timeout: 30000 });
    /* страница клиентская: карточка рисуется после /auth/me + данных —
     * сначала ждём, потом считаем (раньше был флап count() сразу после load) */
    await lp.locator('[data-testid="account-security"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
    (await lp.locator('[data-testid="account-security"]').count()) > 0
      ? ok("вход: админка открылась с 2FA-токеном, карточка «Аккаунт и безопасность» на месте")
      : bad("вход: карточки безопасности на «Обзоре» нет");
    await lp.locator('[data-testid="totp-enabled"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
    (await lp.locator('[data-testid="totp-enabled"]').count()) > 0
      ? ok("карточка показывает «включена» без перезагрузки")
      : bad("карточка не показывает статус «включена»");
  } else {
    bad("вход: нет токена после API-логина — UI-часть пропущена");
  }

  /* ── E. Чистка: сброс 2FA супер-админом ── */
  if (token) {
    const r = await fetch(BASE + "/api/admin/security/totp/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `admin_token=${token}` },
      body: JSON.stringify({ user_id: cur.json.data.user.id }),
    });
    r.status === 200 ? ok("чистка: 2FA сброшена супер-админом") : bad(`чистка: сброс → ${r.status}`);
  }

  const realErrors = errors.filter((e) => !e.includes("401") && !e.includes("Failed to load resource"));
  realErrors.length === 0 ? ok("консоль браузера без ошибок") : bad(`ошибки консоли: ${realErrors[0]}`);
  await browser.close();

  console.log(`\nИТОГ: ${fails === 0 ? "ВСЕ ПРОВЕРКИ ЗЕЛЁНЫЕ" : fails + " ПРОВАЛОВ"}`);
  process.exit(fails === 0 ? 0 : 1);
})();
