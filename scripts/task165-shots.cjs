/* Task 165: скриншоты для визуальной проверки.
 * Setup-этап 2FA: QR-код + панель ручного ввода секрета с кнопкой
 * копирования — на «Безопасности» (десктоп) и на «Обзоре» (телефон).
 * Запуск: node scripts/task165-shots.cjs http://127.0.0.1:8103 /tmp/t165-shots
 */
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:8103";
const OUT = process.argv[3] || "/tmp/t165-shots";
const ADMIN = { email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" };

(async () => {
  const fs = require("fs");
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  const login = async (ctx) => {
    const r = await fetch(BASE + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
    });
    const j = await r.json();
    await ctx.addCookies([{ name: "admin_token", value: j.data.token, url: BASE }]);
    // сброс 2FA перед снимками, чтобы setup открылся
    await fetch(BASE + "/api/admin/security/totp/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `admin_token=${j.data.token}` },
      body: JSON.stringify({ user_id: j.data.user.id }),
    });
  };

  // 1. Десктоп: Настройки → Безопасность → 2ФА → «Включить» → QR
  const ctx1 = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "ru-RU" });
  await login(ctx1);
  const p1 = await ctx1.newPage();
  await p1.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await p1.locator('[data-testid="tab-security"]').click();
  await p1.locator('[data-testid="totp-start"]').waitFor({ state: "visible", timeout: 15000 });
  await p1.locator('[data-testid="totp-start"]').click();
  await p1.locator('[data-testid="totp-qr"]').waitFor({ state: "visible", timeout: 15000 });
  await p1.locator('[data-testid="totp-setup"] summary').click(); // раскрыть ручной ввод
  await p1.waitForTimeout(400);
  await p1.screenshot({ path: `${OUT}/1-setup-qr-desktop.png`, fullPage: false });

  // 2. Телефон: «Обзор», карточка «Аккаунт и безопасность» → QR
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ru-RU" });
  await login(ctx2);
  const p2 = await ctx2.newPage();
  await p2.goto(BASE + "/admin", { waitUntil: "load", timeout: 30000 });
  await p2.locator('[data-testid="totp-start"]').waitFor({ state: "visible", timeout: 15000 });
  await p2.locator('[data-testid="totp-start"]').click();
  await p2.locator('[data-testid="totp-qr"]').waitFor({ state: "visible", timeout: 15000 });
  await p2.evaluate(() => document.querySelector('[data-testid="totp-qr"]')?.scrollIntoView({ block: "center" }));
  await p2.waitForTimeout(400);
  await p2.screenshot({ path: `${OUT}/2-setup-qr-mobile.png`, fullPage: false });

  await browser.close();
  console.log("shots done:", fs.readdirSync(OUT).join(", "));
})();
