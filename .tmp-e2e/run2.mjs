import { chromium } from "@playwright/test";
const BASE = "http://localhost:3200";
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext()).newPage();
const log = [];
page.on("pageerror", (e) => log.push(["pageerror", e.message]));
page.on("console", (m) => { if (m.type()==="error" && !/insights|404/.test(m.text())) log.push(["console.error", m.text().slice(0,300)]); });
async function snap(label) {
  const alerts = await page.locator('[role=alert]').allInnerTexts();
  const body = await page.locator("body").innerText();
  console.log(`\n=== ${label}\nURL: ${page.url()}\nalerts: ${JSON.stringify(alerts)}\nglobalError: ${body.includes("Something went wrong")}\nevents: ${JSON.stringify(log.splice(0))}`);
}
const r = await page.request.get(BASE + "/auth/callback?code=bogus&next=%2Faccount", { maxRedirects: 0 });
console.log("callback ->", r.status(), r.headers().location);
await page.goto(BASE + "/login?next=%2Faccount&error=callback_failed", { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
await snap("callback_failed landing");
await page.goto(BASE + "/login?next=%2Faccount&error=callback_failed&notice=confirm_email&email=x%40example.com", { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
await snap("mixed");
// no-JS pre-hydration: disable JS context
const ctx2 = await browser.newContext({ javaScriptEnabled: false });
const p2 = await ctx2.newPage();
await p2.goto(BASE + "/login?notice=confirm_email&email=x%40example.com&next=%2Faccount");
const html = await p2.content();
console.log("noJS has password form:", html.includes("login-password"), "has email:", html.includes("login-email"), "hidden next values:", [...html.matchAll(/name="next" value="([^"]*)"/g)].map(m=>m[1]));
await browser.close();
