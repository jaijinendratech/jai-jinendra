import { chromium } from "@playwright/test";
const BASE = "http://localhost:3200";
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext();
const page = await ctx.newPage();
const log = [];
page.on("pageerror", (e) => log.push(["pageerror", e.message]));
page.on("console", (m) => { if (["error","warning"].includes(m.type())) log.push(["console."+m.type(), m.text().slice(0,300)]); });
page.on("request", (r) => { if (r.method() === "POST") log.push(["POST", r.url(), (r.headers()["next-action"]||"").slice(0,10)]); });
page.on("response", async (r) => { if (r.request().method()==="POST") log.push(["POSTresp", r.status()]); });
// Rewrite absolute prod redirects back to localhost
await page.route("https://www.jaijinendrasweets.com/**", (route) => {
  const u = new URL(route.request().url());
  return route.fulfill({ status: 302, headers: { location: BASE + u.pathname + u.search } });
});
async function closePopup() { await page.waitForTimeout(1500); await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
async function snap(label) {
  const text = (await page.locator("body").innerText()).replace(/\s+/g," ").slice(0,600);
  const alerts = await page.locator('[role=alert]').allInnerTexts();
  const toasts = await page.locator('[data-toast], [role=status], section[aria-label*="otif" i] li').allInnerTexts().catch(()=>[]);
  console.log(`\n=== ${label}\nURL: ${page.url()}\nalerts: ${JSON.stringify(alerts)}\ntoasts: ${JSON.stringify(toasts)}\nglobalError: ${text.includes("Something went wrong")}\nbody: ${text.slice(0,300)}`);
  console.log("events:", JSON.stringify(log.splice(0)));
}
const step = process.argv[2] || "all";
// 1 legacy notice URL
await page.goto(BASE + "/login?notice=confirm_email&email=e2e-crash-check%2B1%40example.com&next=%2Faccount", { waitUntil: "networkidle" });
await closePopup();
await snap("legacy notice URL");
const emailVal = await page.locator("#login-email").inputValue().catch(e=>"ERR "+e.message);
console.log("email field prefilled:", JSON.stringify(emailVal));
// password sign-in on legacy URL
await page.getByRole("button", { name: /Sign in with password instead/ }).click();
await page.locator("#login-password-email").fill("e2e-crash-check+2@example.com");
await page.locator("#login-password").fill("wrongpassword123");
await page.getByRole("button", { name: /^Sign in$/ }).click();
await page.waitForTimeout(5000);
await snap("password sign-in fake email on legacy URL");
// email-code button presence (don't click)
console.log("Email me a code instead visible:", await page.getByRole("button",{name:/Email me a code instead/}).isVisible());
// switch to email-code view via 'Forgot password?' link, no send
await page.getByRole("button", { name: /Forgot password\? Use an email code/ }).click();
await page.waitForTimeout(300);
await snap("switched to email view (no send)");
console.log("email field after switch:", JSON.stringify(await page.locator("#login-email").inputValue()));
// 2 callback bogus code
await page.goto(BASE + "/auth/callback?code=bogus&next=%2Faccount", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await snap("callback bogus code");
// 3 otp_expired
await page.goto(BASE + "/auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&next=%2Faccount", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await snap("callback otp_expired");
// 4 legacy old-style failed callback url
await page.goto(BASE + "/login?next=%2Faccount&error=invalid_credentials", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await snap("legacy error=invalid_credentials URL");
// 5 pre-hydration-ish: disable JS submit
await browser.close();
