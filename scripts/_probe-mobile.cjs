/* Мобильный сайдбар: сравнение v0306 (:8091) и текущей сборки (:8103) */
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({ headless: true });
  for (const [label, BASE] of [["v0306 (task177)", "http://127.0.0.1:8091"], ["current (task178)", "http://127.0.0.1:8103"]]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const login = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@lakomka.local", password: "Lakomka2026!" }) }).then((r) => r.json().catch(() => ({})));
    const token = login?.data?.token;
    await ctx.addCookies([{ name: "admin_token", value: token, url: BASE }]);
    await page.goto(BASE + "/admin/orders", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const info = await page.evaluate(() => {
      const s = document.querySelector('[data-testid="admin-sidebar"]');
      if (!s) return { sidebar: "NONE" };
      const b = s.getBoundingClientRect();
      const cs = getComputedStyle(s);
      return { left: Math.round(b.left), translate: cs.translate, transform: cs.transform.slice(0, 40), cls: s.className.slice(0, 160) };
    });
    console.log(label, JSON.stringify(info, null, 1));
    await ctx.close();
  }
  await browser.close();
})();
