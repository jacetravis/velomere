import assert from "node:assert/strict";
import test from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const APP = "http://127.0.0.1:8080";

async function open(browser: Browser, viewport: { width: number; height: number }): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  return { context, page };
}

test("a mobile guest stays on this device and skips the AI choice when returning", { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  const { context, page } = await open(browser, { width: 390, height: 844 });
  try {
    await page.goto(`${APP}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByRole("button", { name: "As Guest" }).waitFor({ timeout: 60000 });
    await page.getByRole("button", { name: "Continue with Gmail" }).waitFor();
    await page.getByRole("button", { name: "Continue with Grok" }).waitFor();
    await page.getByRole("button", { name: "As Guest" }).click();
    await page.getByRole("heading", { name: "Make the Threshold yours." }).waitFor({ timeout: 60000 });
    assert.equal(await page.getByRole("heading", { name: "Welcome to the Threshold." }).count(), 0);
    await page.getByRole("button", { name: "Keep AI off" }).click();
    await page.getByRole("heading", { name: "Make the Threshold yours." }).waitFor({ state: "hidden", timeout: 60000 });
    await page.getByRole("link", { name: "Table" }).waitFor({ timeout: 60000 });
    assert.equal(await page.getByRole("link", { name: "Solace", exact: true }).count(), 0);
    assert.equal(await page.getByText("The room is yours.").count(), 0);
    await page.getByRole("button", { name: /Open the/ }).click();
    const guide = page.getByRole("dialog");
    await guide.waitFor({ timeout: 30000 });
    await guide.getByRole("button", { name: "Close" }).click();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: "Table" }).waitFor({ timeout: 60000 });
    assert.equal(await page.getByRole("button", { name: "As Guest" }).count(), 0);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByText("Guest on this device.").waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Sign in with Gmail" }).waitFor();
    const deviceKey = await page.evaluate(() => window.localStorage.getItem("solace-guest-device"));
    assert.match(deviceKey ?? "", /^[a-f0-9]{64}$/);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sign out", exact: true }).click();
    try {
      await page.getByRole("button", { name: "As Guest" }).waitFor({ timeout: 20000 });
    } catch (error) {
      console.log("AFTER SIGN OUT", await page.locator("body").innerText());
      throw error;
    }
    const after = await page.evaluate(() => window.localStorage.getItem("solace-guest-device"));
    assert.equal(after, deviceKey);
    await page.getByRole("button", { name: "As Guest" }).click();
    await page.getByRole("link", { name: "Table" }).waitFor({ timeout: 60000 });
    await page.getByRole("heading", { name: "Make the Threshold yours." }).waitFor({ state: "hidden", timeout: 60000 });
  } finally {
    await context.close();
    await browser.close();
  }
});

test("a desktop guest can turn AI features on", { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  const { context, page } = await open(browser, { width: 1280, height: 800 });
  try {
    await page.goto(`${APP}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByRole("button", { name: "As Guest" }).click();
    await page.getByRole("heading", { name: "Make the Threshold yours." }).waitFor({ timeout: 60000 });
    await page.getByRole("button", { name: "Use AI features" }).click();
    await page.getByRole("heading", { name: "Make the Threshold yours." }).waitFor({ state: "hidden", timeout: 60000 });
    await page.getByRole("link", { name: "Solace", exact: true }).waitFor({ timeout: 60000 });
  } finally {
    await context.close();
    await browser.close();
  }
});
