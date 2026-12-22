/* Repro: клик по чекбоксу первой строки на built-стенде :8103 */
const { chromium } = require("playwright");
(async () => {
  const BASE = "http://127.0.0.1:8103";
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", locale: "ru-RU" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 200)));
  const login = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" }) }).then((r) => r.json().catch(() => ({})));
  const token = login?.data?.token;
  if (!token) { console.log("LOGIN FAIL", JSON.stringify(login)); process.exit(1); }
  await ctx.addCookies([{ name: "admin_token", value: token, url: BASE }]);
  await page.goto(BASE + "/admin/products", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3500);
  const cb = page.locator("tbody tr").first().locator("td").first().locator('input[type="checkbox"]');
  const before = await cb.evaluate((el) => ({ checked: el.checked, rect: el.getBoundingClientRect().toJSON() }));
  console.log("before:", JSON.stringify(before));
  // что в точке клика?
  const at = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el ? el.tagName + "." + String(el.className).slice(0, 80) : "NONE";
  }, { x: before.rect.x + before.rect.width / 2, y: before.rect.y + before.rect.height / 2 });
  console.log("elementFromPoint at center:", at);
  await cb.check({ timeout: 8000 }).catch((e) => console.log("CHECK FAIL:", String(e).split("\n")[0]));
  const after = await cb.evaluate((el) => el.checked);
  console.log("after check():", after);
  const sel = await page.locator('[data-testid="bulk-bar"]').count();
  console.log("bulk-bar:", sel);
  console.log("pageerrors:", errors.join(" | ") || "none");
  await browser.close();
})();
