// End-to-end smoke test against a running app (default http://localhost:3000). Uses the pre-installed Playwright chromium.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const manifest = JSON.parse(fs.readFileSync("public/samples/manifest.json", "utf8"));
const SHOTS = "scratch/screens";
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failures++; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: false });

try {
  await page.goto(BASE + "/");
  await page.getByText("No data yet").waitFor({ timeout: 20000 });
  check(true, "empty state visible");
  await shot("01-empty");

  await page.getByRole("button", { name: "Load sample data" }).first().click();
  await page.getByText("What to do this week").waitFor({ timeout: 120000 });
  await page.waitForTimeout(500);
  const cash = await page.locator("text=Cash at risk").first().locator("xpath=ancestor::div[contains(@class,'rounded-xl')]").innerText();
  check(/₹1\.07 L/.test(cash), `dashboard cash at risk is ₹1.07 L (${cash.replace(/\n/g, " ").slice(0, 80)})`);
  await shot("02-dashboard");

  await page.goto(BASE + "/exceptions");
  await page.getByText("Export CSV").waitFor();
  await page.waitForTimeout(400);
  const active = await page.locator("tbody tr").count();
  check(active === manifest.totals.actionable, `active exceptions = ${manifest.totals.actionable} (got ${active})`);
  await page.goto(BASE + "/exceptions?status=all");
  await page.waitForTimeout(400);
  check((await page.locator("tbody tr").count()) === manifest.totals.exceptionCount, `all exceptions = ${manifest.totals.exceptionCount}`);
  await shot("03-exceptions");

  await page.goto(BASE + "/exceptions");
  await page.locator("tbody tr").first().click();
  await page.getByText("Recommended action").waitFor();
  check(await page.getByRole("heading", { name: "Source records side by side" }).isVisible(), "drawer shows side-by-side");
  await shot("04-drawer");
  await page.getByRole("button", { name: "Resolve" }).first().click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await page.reload();
  await page.getByText("Export CSV").waitFor();
  await page.waitForTimeout(500);
  check((await page.locator("tbody tr").count()) === manifest.totals.actionable - 1, "resolved status survives a reload (workspace persisted)");

  await page.goto(BASE + "/upload");
  await page.getByText("Upload history").waitFor();
  await page.setInputFiles('[data-testid="file-input"]', "public/samples/invalid/meeting_notes.txt");
  await page.getByText(/isn't supported/).first().waitFor({ timeout: 15000 });
  check(true, "invalid upload rejected with a clear message");
  await page.setInputFiles('[data-testid="file-input"]', "public/samples/hdfc_statement_oct2026.xlsx");
  await page.getByText(/same transactions as one already uploaded/).first().waitFor({ timeout: 15000 });
  check(true, "duplicate bank statement (XLSX after CSV) is rejected");
  await shot("05-upload");

  await page.goto(BASE + "/extraction");
  await page.getByText("Shree Ganesh Gas Agency").waitFor();
  await page.getByText("Shree Ganesh Gas Agency").locator("xpath=ancestor::div[contains(@class,'rounded-xl')]").getByRole("button", { name: "Open" }).click();
  await page.getByText("Demo extraction").first().waitFor();
  await page.waitForTimeout(800);
  await shot("06-extraction");
  const cellInput = page.locator('input[value="4726.00"]');
  check((await cellInput.count()) === 1, "photo row reads 4,726.00 (low confidence)");
  await cellInput.fill("4720");
  await cellInput.blur();
  await page.getByRole("button", { name: "Save corrections" }).click();
  await page.waitForTimeout(2500);
  await page.goto(BASE + "/exceptions?status=all");
  await page.waitForTimeout(600);
  check((await page.locator("tbody tr").count()) === manifest.totals.exceptionCount - 1, "correcting the photo row removes exception X1");

  for (const [n, p] of [["07-reconciliations", "/reconciliations"], ["08-aggregators", "/reconciliations?tab=aggregator"], ["09-gst", "/reconciliations?tab=gst"], ["10-outlets", "/outlets"], ["11-rules", "/rules"], ["12-samples", "/samples"], ["13-activity", "/activity"]]) {
    await page.goto(BASE + p);
    await page.waitForTimeout(700);
    await shot(n);
  }
  // removing every file clears stale results instead of leaving them on screen
  await page.goto(BASE + "/upload");
  await page.getByText("Upload history").waitFor();
  for (let i = 0; i < 40; i++) {
    const btn = page.getByRole("button", { name: "Remove" }).first();
    if (!(await btn.count())) break;
    await btn.click();
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(1500);
  const remaining = await page.getByRole("button", { name: "Remove" }).count();
  await page.goto(BASE + "/");
  await page.waitForTimeout(800);
  const empty = await page.getByText("No data yet").isVisible();
  if (!empty) await shot("zz-not-empty");
  check(empty, `removing all files clears results (empty state returns; ${remaining} remove buttons left)`);

  await page.goto(BASE + "/rules");
  await page.getByRole("button", { name: "Run all examples" }).click();
  await page.waitForTimeout(300);
  check(await page.getByText(/\d+\/\d+ passing/).isVisible(), "rules page runs its examples in the browser");
} catch (e) {
  console.log("FAIL  exception:", e.message);
  failures++;
  await shot("zz-failure");
}
const real = errors.filter((e) => !/favicon|Download the React DevTools|status of 415/.test(e));
check(real.length === 0, `no browser errors${real.length ? ": " + real.slice(0, 3).join(" | ") : ""}`);
await browser.close();
process.exit(failures ? 1 : 0);
