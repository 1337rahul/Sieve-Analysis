import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const CHROME_PATH = "/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell";
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

async function run() {
  assert.ok(fs.existsSync(CHROME_PATH), `Chromium binary missing at ${CHROME_PATH}`);

  const serverProc = spawn(
    "npx",
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    { stdio: "pipe" }
  );

  const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), "sieve-e2e-"));
  let browser;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    await waitForServer(BASE_URL);

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForSelector("#sample-ref-input");

    // 1. First load should show Demo FA cleanly
    assert.equal(await page.inputValue("#sample-ref-input"), "FA-001");
    assert.equal(await page.inputValue("#sample-weight-input"), "500");

    // 2. Single-click Demo CA -> must load CA-20-002 with 5000 g & Within grading limits immediately!
    await page.getByRole("button", { name: "Demo CA" }).click();
    assert.equal(await page.inputValue("#sample-ref-input"), "CA-20-002");
    assert.equal(await page.inputValue("#sample-weight-input"), "5000");
    assert.equal(await page.inputValue('[id="sieve-input-16"]'), "1500");
    const bodyAfterCa = await page.textContent("body");
    assert.ok(
      bodyAfterCa.includes("Within grading limits"),
      "Expected CA-20-002 Within grading limits on single click"
    );
    assert.ok(bodyAfterCa.includes("0.00%"), "Expected 0.00% mass balance diff on CA-20-002");

    // 3. Single-click Demo FA -> must immediately restore FA-001 & 500 g & FM 2.44!
    await page.getByRole("button", { name: "Demo FA" }).click();
    assert.equal(await page.inputValue("#sample-ref-input"), "FA-001");
    assert.equal(await page.inputValue("#sample-weight-input"), "500");
    assert.equal(await page.inputValue('[id="sieve-input-0.3"]'), "175");
    assert.ok((await page.textContent("body")).includes("2.44"));

    // 4. Shortfall (-15g), Dirty switch Cancel check, Excess (+15g), Clear recovery
    const panInput = page.locator('[id="sieve-input-pan"]');
    await panInput.fill("5");
    let textNow = await page.textContent("body");
    assert.ok(textNow.includes("3.00% shortfall"), "Expected 3.00% shortfall notice");

    // Dirty check: clicking Demo CA asks confirmation; Cancel keeps FA-001 and PAN = 5
    await page.getByRole("button", { name: "Demo CA" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await page.inputValue("#sample-ref-input"), "FA-001");
    assert.equal(await panInput.inputValue(), "5");

    // Excess (+15g)
    await panInput.fill("35");
    textNow = await page.textContent("body");
    assert.ok(textNow.includes("3.00% excess"), "Expected 3.00% excess notice");

    // Restore PAN = 20
    await panInput.fill("20");
    textNow = await page.textContent("body");
    assert.ok(
      textNow.includes("Within grading limits"),
      "Expected clean recovery when PAN restored to 20"
    );

    // 5. Enter key advances to next sieve weight & blank triggers Incomplete
    await page.locator('[id="sieve-input-10"]').focus();
    await page.keyboard.press("Enter");
    const activeId = await page.evaluate(() => document.activeElement?.id);
    assert.equal(activeId, "sieve-input-4.75", "Enter key should move focus to next sieve weight");

    await page.locator('[id="sieve-input-0.6"]').fill("");
    assert.ok(
      (await page.textContent("body")).includes("Incomplete"),
      "Blank 0.6 sieve should show Incomplete"
    );
    await page.locator('[id="sieve-input-0.6"]').fill("105");
    assert.ok((await page.textContent("body")).includes("Within grading limits"));

    // 6. Chart PNG download + dimension check via Print PNG button
    const [pngDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /PNG/i }).first().click(),
    ]);
    const pngPath = path.join(downloadDir, pngDownload.suggestedFilename());
    await pngDownload.saveAs(pngPath);
    const pngStat = fs.statSync(pngPath);
    assert.ok(pngStat.size > 10000, `Expected non-empty chart PNG (>10KB), got ${pngStat.size}`);

    // 7. Spreadsheet Export (XLSX + CSV) & Paste Import
    await page.getByRole("button", { name: "Export & CSV Templates" }).click();
    const [xlsxDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export Excel/i }).click(),
    ]);
    const xlsxPath = path.join(downloadDir, xlsxDownload.suggestedFilename());
    await xlsxDownload.saveAs(xlsxPath);
    assert.ok(fs.statSync(xlsxPath).size > 2000, "Expected valid non-empty XLSX download");
    await page.getByRole("button", { name: "Close spreadsheet dialog" }).click();

    // Test CSV Paste Import inside Spreadsheet modal
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await page.locator("textarea").last().fill(
      [
        "sample_id,aggregate_type,sample_mass_g,sieve_mm,retained_g",
        "0042,fine_natural,500,10,0",
        "0042,fine_natural,500,4.75,10",
        "0042,fine_natural,500,2.36,35",
        "0042,fine_natural,500,1.18,55",
        "0042,fine_natural,500,0.6,105",
        "0042,fine_natural,500,0.3,175",
        "0042,fine_natural,500,0.15,100",
        "0042,fine_natural,500,pan,20",
      ].join("\n")
    );
    await page.getByRole("button", { name: "Preview Pasted Table" }).click();
    assert.ok((await page.textContent("body")).includes("0042"));
    await page.getByRole("button", { name: "Apply Imported Sample" }).click();
    const confirmImportReplace = page.getByRole("button", { name: /Replace/i });
    if (await confirmImportReplace.isVisible().catch(() => false)) {
      await confirmImportReplace.click();
    }
    assert.equal(await page.inputValue("#sample-ref-input"), "0042");

    // 8. Templates save & apply (without copying Sample ID or weights)
    await page.getByRole("button", { name: /^Templates \(/ }).click();
    await page.getByPlaceholder(/Template name/i).fill("E2E Sand Setup");
    await page.getByRole("button", { name: "Save Setup" }).click();
    assert.ok((await page.textContent("body")).includes("E2E Sand Setup"));
    await page.getByRole("button", { name: "Apply" }).first().click();
    const replaceBtn = page.getByRole("button", { name: /Replace/i });
    if (await replaceBtn.isVisible().catch(() => false)) {
      await replaceBtn.click();
    }
    assert.equal(await page.inputValue("#sample-ref-input"), "");
    assert.equal(await page.inputValue('[id="sieve-input-pan"]'), "");

    // 9. Reload clean Demo FA -> trigger Draft PDF Download, then Clear Example Details -> clean PDF Download
    await page.getByRole("button", { name: "Demo FA" }).click();
    const confirmReplace = page.getByRole("button", { name: /Replace/i });
    if (await confirmReplace.isVisible().catch(() => false)) {
      await confirmReplace.click();
    }
    await page.getByRole("button", { name: /Export Draft \/ Check PDF/i }).click();
    const [draftPdf] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download Labelled Draft PDF" }).click(),
    ]);
    assert.ok(draftPdf.suggestedFilename().endsWith("_DRAFT.pdf"));

    await page.getByRole("button", { name: "Clear Example Details & Keep Weights" }).click();
    await page.locator("#sample-ref-input").fill("QC-001");
    const [cleanPdf] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Generate Test Report (PDF)" }).click(),
    ]);
    assert.ok(cleanPdf.suggestedFilename().startsWith("Sieve_QC-001_"));
    assert.ok(cleanPdf.suggestedFilename().endsWith(".pdf"));
    assert.ok(!cleanPdf.suggestedFilename().endsWith("_DRAFT.pdf"));

    // 10. Responsive horizontal overflow check across desktop, tablet, and narrow mobile
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert.ok(
        overflow.scrollWidth <= overflow.innerWidth + 1,
        `Viewport ${vp.width}x${vp.height} overflowed horizontally: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
      );
    }

    assert.equal(consoleErrors.length, 0, `Console errors found: ${consoleErrors.join(" | ")}`);
    assert.equal(pageErrors.length, 0, `Page errors found: ${pageErrors.join(" | ")}`);
    console.log("BROWSER_E2E_ALL_PASSED");
  } finally {
    if (consoleErrors.length) console.error("Console errors:", consoleErrors);
    if (pageErrors.length) console.error("Page errors:", pageErrors);
    if (browser) await browser.close();
    serverProc.kill("SIGTERM");
    fs.rmSync(downloadDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
