import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const baseUrl = process.env.QA_BASE_URL || "http://localhost:4173";
const outputDirectory = path.resolve("screenshots", "after");
const viewports = process.env.QA_WIDTHS
  ? process.env.QA_WIDTHS.split(",").map(Number)
  : [320, 375, 390, 430, 768, 1024, 1440, 1920];
const pages = process.env.QA_PAGES
  ? process.env.QA_PAGES.split(",")
  : ["/", "/services/", "/gallery/", "/visit/", "/sms-opt-in/", "/privacy/", "/sms-terms/"];
const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function firstWorkingChrome() {
  const { access } = await import("node:fs/promises");
  for (const candidate of chromeCandidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next common browser path.
    }
  }
  throw new Error("Chrome or Edge was not found. Set CHROME_PATH to a Chromium executable.");
}

class DevTools {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.events = new Map();
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      const listeners = this.events.get(message.method) || [];
      this.events.delete(message.method);
      listeners.forEach((resolve) => resolve(message.params));
    });
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    return new DevTools(socket);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  once(method) {
    return new Promise((resolve) => {
      const listeners = this.events.get(method) || [];
      listeners.push(resolve);
      this.events.set(method, listeners);
    });
  }

  close() {
    this.socket.close();
  }
}

function assert(condition, message, failures) {
  if (!condition) failures.push(message);
}

async function evaluate(devtools, expression) {
  const response = await devtools.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (response.exceptionDetails) throw new Error(`${response.exceptionDetails.text || "Browser evaluation failed"}: ${response.exceptionDetails.exception?.description || "no browser stack"}`);
  return response.result.value;
}

async function navigate(devtools, url) {
  const loaded = devtools.once("Page.loadEventFired");
  await devtools.send("Page.navigate", { url });
  await Promise.race([loaded, delay(10_000).then(() => { throw new Error(`Timed out loading ${url}`); })]);
  await evaluate(devtools, `Promise.race([
    Promise.all([...document.images]
      .filter((image) => image.loading !== "lazy" || image.getBoundingClientRect().top < innerHeight)
      .map((image) => image.complete ? true : new Promise((resolve) => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", resolve, { once: true });
      }))),
    new Promise((resolve) => setTimeout(resolve, 1200)),
  ])`);
  await delay(120);
}

async function screenshot(devtools, filename) {
  const { data } = await devtools.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  await writeFile(path.join(outputDirectory, filename), Buffer.from(data, "base64"));
}

const browserPath = await firstWorkingChrome();
const debugPort = await availablePort();
const profileDirectory = await mkdtemp(path.join(tmpdir(), "utopian-nails-browser-qa-"));
await mkdir(outputDirectory, { recursive: true });

const browser = spawn(browserPath, [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--no-first-run",
  "--no-default-browser-check",
  `--remote-debugging-port=${debugPort}`,
  "--remote-debugging-address=127.0.0.1",
  `--user-data-dir=${profileDirectory}`,
  "about:blank",
], { stdio: "ignore", windowsHide: true });

let devtools;
const failures = [];

try {
  let version;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch {
      // Chrome is still starting.
    }
    await delay(100);
  }
  if (!version) throw new Error("Chrome DevTools did not become ready.");

  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about%3Ablank`, { method: "PUT" });
  const target = await targetResponse.json();
  devtools = await DevTools.connect(target.webSocketDebuggerUrl);
  await Promise.all([
    devtools.send("Page.enable"),
    devtools.send("Runtime.enable"),
    devtools.send("Network.enable"),
  ]);

  for (const width of viewports) {
    const mobile = width <= 430;
    const height = mobile ? 844 : 900;
    await devtools.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
      screenWidth: width,
      screenHeight: height,
    });
    await devtools.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });

    for (const pagePath of pages) {
      await navigate(devtools, `${baseUrl}${pagePath}`);
      const label = `${pagePath} at ${width}px`;
      const initial = await evaluate(devtools, `(() => {
        const header = document.querySelector(".site-header");
        const booking = [...document.querySelectorAll("a")].some((link) => link.href.startsWith("https://app.squareup.com/appointments/book/"));
        return {
          ready: document.readyState,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          headerPosition: getComputedStyle(header).position,
          headerTop: header.getBoundingClientRect().top,
          booking,
          menuVisible: getComputedStyle(document.querySelector("[data-menu-toggle]")).display !== "none",
          bottomBarVisible: getComputedStyle(document.querySelector(".mobile-actions")).display !== "none",
        };
      })()`);
      assert(initial.ready === "complete", `${label}: document did not finish loading`, failures);
      assert(initial.overflow <= 1, `${label}: horizontal overflow is ${initial.overflow}px`, failures);
      assert(initial.headerPosition === "fixed" && Math.abs(initial.headerTop) <= 1, `${label}: header is not fixed at the viewport top`, failures);
      assert(initial.booking, `${label}: Square booking link is missing`, failures);
      assert(initial.menuVisible === (width <= 760), `${label}: mobile menu visibility is incorrect`, failures);
      assert(initial.bottomBarVisible === (width <= 760), `${label}: mobile booking bar visibility is incorrect`, failures);

      if (pagePath === "/" || pagePath === "/visit/") {
        const hoursPanel = await evaluate(devtools, `new Promise((resolve) => {
          const widget = document.querySelector("[data-hours-widget]");
          const button = widget?.querySelector("[data-hours-summary]");
          const panel = widget?.querySelector("[data-hours-panel]");
          button?.click();
          setTimeout(() => {
            const rect = panel?.getBoundingClientRect();
            resolve({
              state: widget?.dataset.hoursState,
              status: widget?.querySelector("[data-hours-status]")?.textContent,
              detail: widget?.querySelector("[data-hours-detail]")?.textContent,
              open: panel?.matches(":popover-open"),
              expanded: button?.getAttribute("aria-expanded"),
              rows: panel?.querySelectorAll("[data-hours-day]").length,
              todayRows: panel?.querySelectorAll("[data-hours-day].is-today").length,
              visitLink: panel?.querySelector(".hours-panel-link")?.getAttribute("href"),
              withinViewport: rect && rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
            });
          }, 220);
        })`);
        assert(["open", "closed", "opening-soon", "closing-soon"].includes(hoursPanel.state), `${label}: business status state is missing`, failures);
        assert(hoursPanel.status && hoursPanel.detail, `${label}: dynamic business status copy is missing`, failures);
        assert(hoursPanel.open && hoursPanel.expanded === "true", `${label}: hours panel did not open with expanded semantics`, failures);
        assert(hoursPanel.rows === 7 && hoursPanel.todayRows === 1, `${label}: weekly hours or current-day emphasis is incomplete`, failures);
        assert(hoursPanel.visitLink === "/visit/#hours", `${label}: hours panel Visit link is incorrect`, failures);
        assert(hoursPanel.withinViewport, `${label}: hours panel is clipped outside the viewport`, failures);

        const escapeKey = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
        await devtools.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...escapeKey });
        await devtools.send("Input.dispatchKeyEvent", { type: "keyUp", ...escapeKey });
        await delay(180);
        const escapeClosed = await evaluate(devtools, `!document.querySelector("[data-hours-panel]").matches(":popover-open") && document.querySelector("[data-hours-summary]").getAttribute("aria-expanded") === "false"`);
        assert(escapeClosed, `${label}: Escape did not close the hours panel`, failures);

        await evaluate(devtools, `document.querySelector("[data-hours-summary]").click()`);
        await delay(180);
        await devtools.send("Input.dispatchMouseEvent", { type: "mousePressed", x: width - 3, y: Math.round(height / 2), button: "left", clickCount: 1 });
        await devtools.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: width - 3, y: Math.round(height / 2), button: "left", clickCount: 1 });
        await delay(180);
        const outsideClosed = await evaluate(devtools, `!document.querySelector("[data-hours-panel]").matches(":popover-open")`);
        assert(outsideClosed, `${label}: outside click did not close the hours panel`, failures);
      }

      const scrolled = await evaluate(devtools, `new Promise((resolve) => {
        window.scrollTo(0, Math.min(900, Math.max(0, document.documentElement.scrollHeight - innerHeight)));
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const header = document.querySelector(".site-header").getBoundingClientRect();
          const bottomBar = document.querySelector(".mobile-actions").getBoundingClientRect();
          resolve({ scrollY, headerTop: header.top, headerBottom: header.bottom, bottomBarBottom: bottomBar.bottom, innerHeight });
        }));
      })`);
      assert(Math.abs(scrolled.headerTop) <= 1, `${label}: header moved after scrolling`, failures);
      if (width <= 760) assert(Math.abs(scrolled.bottomBarBottom - scrolled.innerHeight) <= 1, `${label}: mobile booking bar moved after scrolling`, failures);

      if (width <= 760) {
        const menuState = await evaluate(devtools, `new Promise((resolve) => {
          const toggle = document.querySelector("[data-menu-toggle]");
          toggle.click();
          const nav = document.querySelector("[data-nav]");
          const firstLink = nav.querySelector("a");
          const opened = toggle.getAttribute("aria-expanded") === "true" && nav.classList.contains("is-open") && document.body.classList.contains("menu-open");
          setTimeout(() => {
            const navRect = nav.getBoundingClientRect();
            firstLink.removeAttribute("href");
            firstLink.click();
            const closedByLink = toggle.getAttribute("aria-expanded") === "false" && !nav.classList.contains("is-open");
            setTimeout(() => resolve({ opened, coversViewport: navRect.top <= 1 && Math.abs(navRect.bottom - innerHeight) <= 1, navTop: navRect.top, navBottom: navRect.bottom, innerHeight, closedByLink }), 250);
          }, 250);
        })`);
        assert(menuState.opened, `${label}: hamburger menu did not open after scrolling`, failures);
        assert(menuState.coversViewport, `${label}: expanded menu does not cover the full viewport (${JSON.stringify(menuState)})`, failures);
        assert(menuState.closedByLink, `${label}: hamburger menu did not close after selecting a link`, failures);
      }

      if (pagePath === "/services/") {
        const linkPoint = await evaluate(devtools, `(() => {
          const rect = document.querySelector(".category-nav a").getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        })()`);
        await devtools.send("Input.dispatchMouseEvent", { type: "mousePressed", x: linkPoint.x, y: linkPoint.y, button: "left", clickCount: 1 });
        await devtools.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: linkPoint.x, y: linkPoint.y, button: "left", clickCount: 1 });
        await delay(750);
        const anchors = await evaluate(devtools, `(() => {
          const nav = document.querySelector(".category-nav");
          const target = document.querySelector(nav.querySelector("a").getAttribute("href"));
          const headerBottom = document.querySelector(".site-header").getBoundingClientRect().bottom;
          const navRect = nav.getBoundingClientRect();
          const targetTop = target.getBoundingClientRect().top;
          return { navTop: navRect.top, headerBottom, targetTop, navBottom: navRect.bottom, scrollY, hash: location.hash };
        })()`);
        assert(anchors.navTop + 1 >= anchors.headerBottom, `${label}: service navigation overlaps the persistent header (${JSON.stringify(anchors)})`, failures);
        assert(anchors.targetTop + 1 >= anchors.navBottom, `${label}: service anchor is obscured by sticky navigation (${JSON.stringify(anchors)})`, failures);
      }

      if (pagePath === "/gallery/") {
        const lightbox = await evaluate(devtools, `(() => {
          document.querySelector("[data-lightbox-trigger]").click();
          const dialog = document.querySelector("[data-lightbox]");
          const opened = dialog.open;
          document.querySelector("[data-lightbox-close]").click();
          return { opened, closed: !dialog.open };
        })()`);
        assert(lightbox.opened && lightbox.closed, `${label}: gallery lightbox did not open and close`, failures);
      }
    }
  }

  await devtools.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 1000 });
  await navigate(devtools, `${baseUrl}/`);
  await screenshot(devtools, "home-desktop-1440.png");
  await evaluate(devtools, `document.querySelector("[data-hours-summary]").click()`);
  await delay(220);
  await screenshot(devtools, "hours-panel-desktop-1440.png");
  await evaluate(devtools, `document.querySelector("[data-hours-panel]").hidePopover()`);
  await evaluate(devtools, "window.scrollTo(0, 900)");
  await delay(160);
  await screenshot(devtools, "home-sticky-desktop-1440.png");

  await devtools.send("Network.setUserAgentOverride", {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
    platform: "iPhone",
  });
  await devtools.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await devtools.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await navigate(devtools, `${baseUrl}/`);
  const iosSms = await evaluate(devtools, `document.querySelector("[data-sms-link]").getAttribute("href")`);
  assert(iosSms.startsWith("sms:+18448261357&body="), "iOS SMS link did not switch to the Square number and iOS separator", failures);
  await screenshot(devtools, "home-mobile-390.png");
  await evaluate(devtools, `document.querySelector("[data-hours-summary]").click()`);
  await delay(220);
  await screenshot(devtools, "hours-panel-mobile-390.png");
  await evaluate(devtools, `document.querySelector("[data-hours-panel]").hidePopover()`);

  await navigate(devtools, `${baseUrl}/services/`);
  await evaluate(devtools, "window.scrollTo(0, 900)");
  await delay(160);
  await screenshot(devtools, "services-sticky-mobile-390.png");
  await evaluate(devtools, `document.querySelector("[data-menu-toggle]").click()`);
  await delay(250);
  await screenshot(devtools, "mobile-menu-scrolled-390.png");

  await devtools.send("Network.setUserAgentOverride", {
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
    platform: "Linux armv8l",
  });
  await navigate(devtools, `${baseUrl}/`);
  const androidSms = await evaluate(devtools, `document.querySelector("[data-sms-link]").getAttribute("href")`);
  assert(androidSms.startsWith("sms:+18448261357?body="), "Android SMS link did not retain the Square number and query-string separator", failures);

  if (failures.length) {
    console.error(`Browser QA failed (${failures.length}):`);
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exitCode = 1;
  } else {
    console.log(`Browser QA passed for ${pages.length} pages at ${viewports.length} viewport widths.`);
    console.log(`Verified dynamic hours and popover behavior, sticky navigation, mobile menu behavior, service anchors, lightbox controls, booking links, SMS platform variants, and horizontal overflow.`);
    console.log(`Saved screenshots to ${outputDirectory}`);
  }
} finally {
  devtools?.close();
  browser.kill();
  await delay(150);
  const resolvedProfile = path.resolve(profileDirectory);
  const resolvedTemp = path.resolve(tmpdir());
  if (resolvedProfile.startsWith(`${resolvedTemp}${path.sep}`) && path.basename(resolvedProfile).startsWith("utopian-nails-browser-qa-")) {
    await rm(resolvedProfile, { recursive: true, force: true });
  }
}
