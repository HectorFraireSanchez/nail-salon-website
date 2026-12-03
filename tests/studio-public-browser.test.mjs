import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const browserBinary = process.env.STUDIO_CHROMIUM;
const playwrightModule = process.env.STUDIO_PLAYWRIGHT || "playwright";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png" };

test("browser: public photos, lightbox, focus and fallback at iPhone-size width", {
  skip: !browserBinary, timeout: 40_000,
}, async () => {
  const { chromium } = await import(playwrightModule);
  const root = path.resolve("dist");
  const gallery = await readFile(path.join(root, "gallery", "index.html"), "utf8");
  const sample = await readFile(path.join(root, gallery.match(/\/assets\/gallery\/[-\w.]+\.webp/)[0]));
  const photos = ["pedicure", "builder-gel"].map((category, index) => {
    const id = `browser-photo-${index}`;
    return {
      id, category, width: 400, height: 400,
      createdAt: new Date(Date.now() - index * 5_000).toISOString(), alt: `Example ${category}`,
      small: `/studio-photos/${id}/small.jpg`, large: `/studio-photos/${id}/large.jpg`,
    };
  });
  const server = createServer(async (req, res) => {
    const request = new URL(req.url, "http://localhost");
    try {
      if (request.pathname === "/api/studio-photos") {
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ photos }));
      } else if (request.pathname.startsWith("/studio-photos/")) {
        res.writeHead(200, { "Content-Type": "image/webp" }).end(sample);
      } else {
        const target = request.pathname.endsWith("/") ? request.pathname + "index.html" : request.pathname;
        const filename = path.join(root, target);
        if (!filename.startsWith(root + path.sep)) return res.writeHead(403).end();
        const data = await readFile(filename);
        res.writeHead(200, { "Content-Type": types[path.extname(target)] ?? "application/octet-stream" }).end(data);
      }
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const workspace = await mkdtemp(path.join(tmpdir(), "utopian-studio-browser-"));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: browserBinary, headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--single-process"], env: { ...process.env, XDG_CACHE_HOME: workspace } });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.route((url) => url.origin !== base, (route) => route.abort());

    await page.goto(base);
    await page.locator('[data-studio-home] img[alt="Example pedicure"]').waitFor();
    assert.equal(await page.locator("[data-studio-home] img").count(), 6);
    assert.match(await page.locator("[data-studio-home] img").nth(2).getAttribute("src"), /^\/assets\/gallery\//);

    await page.goto(base + "/services/");
    await page.locator('[data-studio-service="pedicure"] img[alt="Example pedicure"]').waitFor();
    await page.locator('[data-studio-service="manicure builder-gel"] img[alt="Example builder-gel"]').waitFor();
    assert.equal(await page.locator('[data-studio-service="dip acrylic"]').isHidden(), true);

    const deferred = [];
    await page.route("**/api/studio-photos", (route) => { deferred.push(route); });
    await page.goto(base + "/gallery/");
    const first = page.locator("[data-lightbox-trigger]").first();
    await first.focus();
    const fallback = await first.getAttribute("data-alt");
    const loaded = page.waitForResponse("**/api/studio-photos");
    assert.equal(deferred.length, 1);
    await deferred.shift().continue();
    await (await loaded).finished();
    assert.equal(await first.getAttribute("data-alt"), fallback);
    assert.equal(await first.evaluate(element => element === document.activeElement), true);
    await page.locator("h1").evaluate((heading) => { heading.tabIndex = -1; heading.focus(); });

    const pedicureButton = page.getByRole("button", { name: "Enlarge: Example pedicure" });
    await pedicureButton.click();
    const dialog = page.locator("[data-lightbox]");
    const enlarged = dialog.locator("img");
    assert.equal(await enlarged.getAttribute("alt"), "Example pedicure");
    assert.match(await enlarged.getAttribute("src"), /\/large\.jpg$/);
    await dialog.getByRole("button", { name: "Next image" }).click();
    assert.equal(await enlarged.getAttribute("alt"), "Example builder-gel");
    await dialog.getByRole("button", { name: "Close enlarged image" }).click();
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await pedicureButton.evaluate(element => element === document.activeElement), true);

    await page.unroute("**/api/studio-photos");
    await page.route("**/api/studio-photos", (route) => route.fulfill({ status: 503 }));
    const failed = page.waitForResponse("**/api/studio-photos");
    await page.goto(base + "/gallery/");
    assert.equal((await failed).status(), 503);
    assert.equal(await first.getAttribute("data-alt"), fallback);
    assert.match(await first.locator("img").getAttribute("src"), /^\/assets\/gallery\//);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(workspace, { recursive: true, force: true });
  }
});
