/* Task 166 E2E: фикс гонки admin-guard — вход одним вводом пароля.
 *
 * Баг: на /admin/login layout проверял /auth/me (401 → checked=true, user=null).
 * После успешного входа router.push менял pathname, redirect-эффект
 * срабатывал в том же флэше со СТАРЫМИ checked=true + user=null и отбрасывал
 * на /admin/login?next=… раньше, чем приходил свежий /auth/me — пользователь
 * с верным паролем возвращался на форму (второй ввод «срабатывал»).
 *
 * Стенд :8096 (.deploy-package, собран из HEAD). Сценарии:
 *   A) Свежая страница входа → ОДИН ввод пароля → /admin/orders, без
 *      появления login?next (раньше — детерминированный отбой).
 *   B) Клиентская навигация по разделам → отбоев нет.
 *   C) Аноним на /admin/settings → guard по-прежнему уводит на
 *      login?next=%2Fadmin%2Fsettings (защита жива).
 *   D) Вход с 2FA через UI: 428 totp_required → поле кода → дашборд,
 *      тоже без отбоя; после — 2FA отключена (уборка).
 *
 * Запуск: node scripts/task166-e2e.cjs http://127.0.0.1:8096
 */
const { chromium } = require("playwright");
const crypto = require("crypto");

const BASE = process.argv[2] || "http://127.0.0.1:8096";
const ADMIN = { email: "admin@lakomka.local", password: "Lakomka2026!" };
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

/* ── TOTP в Node (имитация аутентификатора; RFC 6238, SHA-1, 30 c, 6 цифр) ── */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32decode(s) {
  s = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, val = 0;
  const out = [];
  for (const ch of s) {
    val = (val << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((val >> bits) & 0xff); }
  }
  return Buffer.from(out);
}
function totp(secret, stepOffset = 0) {
  const key = b32decode(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const h = crypto.createHmac("sha1", key).update(buf).digest();
  const off = h[19] & 0xf;
  const v = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(v % 1e6).padStart(6, "0");
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  /* счётчик отбоев: URL стал login?next=… после того, как уже был вход */
  let bounced = 0;
  let bouncedAfterLogin = false;
  page.on("framenavigated", (f) => {
    if (f !== page.mainFrame()) return;
    if (f.url().includes("login?next=")) bounced++;
  });

  const uiLoginOnce = async () => {
    await page.goto(BASE + "/admin/login/", { waitUntil: "networkidle", timeout: 45000 });
    await page.waitForTimeout(1000); // гидратация
    const b0 = bounced;
    await page.fill("#login-email", ADMIN.email);
    await page.fill("#login-password", ADMIN.password);
    await page.click('button[type="submit"]');
    try {
      await page.waitForURL("**/admin/orders/**", { timeout: 10000 });
    } catch { /* пусть проверки ниже скажут сами */ }
    await page.waitForTimeout(1500);
    bouncedAfterLogin = bounced > b0;
  };

  /* ── A. Вход одним вводом пароля (без 2FA) ── */
  console.log("── A. Свежая страница входа → ОДИН ввод пароля ──");
  await uiLoginOnce();
  const onOrders = page.url().includes("/admin/orders") && !page.url().includes("login?next=");
  onOrders ? ok("вход одним вводом → " + page.url().replace(BASE, ""))
           : bad("после входа URL: " + page.url());
  bouncedAfterLogin ? bad("отбой на login?next=… воспроизвёлся") : ok("отбоя на login?next=… нет");
  const h1 = (await page.textContent("h1").catch(() => "")) || "";
  /заказы/i.test(h1) ? ok("страница заказов реально отрисована («" + h1.trim().slice(0, 30) + "»)")
                     : bad("H1 после входа: " + h1.trim().slice(0, 40));

  /* ── B. Клиентская навигация по разделам ── */
  console.log("── B. Навигация по разделам без отбоя ──");
  const b0 = bounced;
  await page.goto(BASE + "/admin/products/", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.goto(BASE + "/admin/settings/", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1500);
  const navOk = page.url().includes("/admin/settings") && !page.url().includes("login?next=");
  navOk && bounced === b0 ? ok("переходы Товары→Настройки без отбоя (кука жива, guard не мешает)")
                          : bad("навигация: " + page.url() + ", отбоев: " + (bounced - b0));

  /* ── C. Аноним уводится на вход (guard жив) ── */
  console.log("── C. Аноним на /admin/settings → guard уводит на вход ──");
  await page.evaluate(async () => { await fetch("/api/auth/logout", { method: "POST", credentials: "include" }); });
  await page.goto(BASE + "/admin/settings/", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(2000);
  const toLogin = /\/admin\/login\/?\?next=%2Fadmin%2Fsettings/.test(page.url());
  toLogin ? ok("аноним перенаправлен на login?next=/admin/settings/")
          : bad("guard для анонимов сломан, URL: " + page.url());

  /* ── D. Вход с 2FA через UI ── */
  console.log("── D. Вход с 2FA: 428 → поле кода → дашборд, без отбоя ──");
  /* включаем 2FA по API (как владелец сканирует QR): login → setup → enable */
  const lg = await ctx.request.post(BASE + "/api/auth/login", {
    data: { email: ADMIN.email, password: ADMIN.password },
  });
  const lgj = await lg.json().catch(() => ({}));
  if (!lg.ok()) { bad("API-логин перед 2FA: " + lg.status()); }
  const su = await ctx.request.post(BASE + "/api/auth/totp/setup");
  const suj = await su.json().catch(() => ({}));
  const secret = (suj.data && suj.data.secret) || "";
  if (!/^[A-Z2-7]{32}$/.test(secret)) {
    bad("setup не дал секрет: " + JSON.stringify(suj).slice(0, 120));
  } else {
    ok("2FA включается по API (setup → секрет)");
    const en = await ctx.request.post(BASE + "/api/auth/totp/enable", { data: { code: totp(secret) } });
    en.ok() ? ok("enable по коду из «аутентификатора» → 200")
            : bad("enable: " + en.status() + " " + (await en.text()).slice(0, 100));

    const b1 = bounced;
    await page.goto(BASE + "/admin/login/", { waitUntil: "networkidle", timeout: 45000 });
    await page.waitForTimeout(1000);
    await page.fill("#login-email", ADMIN.email);
    await page.fill("#login-password", ADMIN.password);
    await page.click('button[type="submit"]');
    /* 428 totp_required → появляется поле кода, навигации нет */
    const totpField = await page.locator('[data-testid="login-totp"]')
      .waitFor({ state: "visible", timeout: 8000 }).then(() => true).catch(() => false);
    totpField ? ok("после пароля показано поле одноразового кода (428 totp_required)")
              : bad("поле кода не появилось, URL: " + page.url());
    await page.fill('[data-testid="login-totp"]', totp(secret));
    await page.click('button[type="submit"]');
    try {
      await page.waitForURL("**/admin/orders/**", { timeout: 12000 });
    } catch { }
    await page.waitForTimeout(1500);
    const dOk = page.url().includes("/admin/orders") && !page.url().includes("login?next=");
    dOk && bounced === b1 ? ok("вход с 2FA одним циклом → дашборд, без отбоя")
                          : bad("2FA-вход: " + page.url() + ", отбоев: " + (bounced - b1));

    /* уборка: отключаем 2FA (пароль+код) — стенд остаётся чистым */
    const dis = await ctx.request.post(BASE + "/api/auth/totp/disable", {
      data: { password: ADMIN.password, code: totp(secret) },
    });
    dis.ok() ? ok("2FA выключена после теста (уборка)") : bad("disable: " + dis.status());
  }

  await browser.close();
  console.log("\nИТОГО: PASS=" + PASS + " FAIL=" + FAIL);
  process.exit(FAIL === 0 ? 0 : 1);
})();
