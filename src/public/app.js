import { isConfirmedEnrollment, normalizeUsMobile, sanitizeSource } from "./sms-utils.js";
import { getBusinessStatus, getZonedDateTime } from "./business-hours.js";
import { hydrateStudioPhotos } from "./studio-photos.js";

const menuButton = document.querySelector("[data-menu-toggle]");
const navigation = document.querySelector("[data-nav]");
const pageRegions = document.querySelectorAll("main, .site-footer, .mobile-actions");

function setPageInert(isInert) {
  pageRegions.forEach((region) => { region.inert = isInert; });
}

function closeMenu({ restoreFocus = false } = {}) {
  if (!menuButton || !navigation) return;
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-label", "Open menu");
  navigation.classList.remove("is-open");
  document.body.classList.remove("menu-open");
  setPageInert(false);
  if (restoreFocus) menuButton.focus();
}

menuButton?.addEventListener("click", () => {
  const isOpen = menuButton.getAttribute("aria-expanded") === "true";
  if (isOpen) {
    closeMenu({ restoreFocus: true });
    return;
  }
  menuButton.setAttribute("aria-expanded", "true");
  menuButton.setAttribute("aria-label", "Close menu");
  navigation?.classList.add("is-open");
  document.body.classList.add("menu-open");
  setPageInert(true);
  navigation?.querySelector("a")?.focus();
});

navigation?.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuButton?.getAttribute("aria-expanded") === "true") {
    closeMenu({ restoreFocus: true });
    return;
  }
  if (event.key !== "Tab" || menuButton?.getAttribute("aria-expanded") !== "true") return;
  const focusable = [menuButton, ...navigation.querySelectorAll("a")];
  const currentIndex = focusable.indexOf(document.activeElement);
  const nextIndex = event.shiftKey
    ? (currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1)
    : (currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1);
  event.preventDefault();
  focusable[nextIndex].focus();
});

const desktopNavigation = window.matchMedia("(min-width: 761px)");
desktopNavigation.addEventListener?.("change", () => closeMenu());

const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
if (isIos) {
  document.querySelectorAll("[data-sms-link][data-ios-href]").forEach((link) => {
    link.href = link.dataset.iosHref;
  });
}

document.querySelectorAll("[data-year]").forEach((element) => {
  element.textContent = String(new Date().getFullYear());
});

const hoursWidgets = [...document.querySelectorAll("[data-hours-widget]")];

function updateHoursNotices(localDateKey) {
  document.querySelectorAll("[data-hours-notices]").forEach((container) => {
    let visibleCount = 0;
    container.querySelectorAll("[data-hours-notice]").forEach((notice) => {
      const visible = notice.dataset.endDate >= localDateKey;
      notice.hidden = !visible;
      if (visible) visibleCount += 1;
    });
    container.hidden = visibleCount === 0;
  });
}

function markCurrentDay(day) {
  document.querySelectorAll("[data-hours-day]").forEach((row) => {
    row.classList.toggle("is-today", row.dataset.hoursDay === day);
  });
}

function updateBusinessHours(now = new Date()) {
  let currentLocal = null;
  hoursWidgets.forEach((widget) => {
    try {
      const config = JSON.parse(decodeURIComponent(widget.dataset.hoursConfig));
      const result = getBusinessStatus(config, now);
      currentLocal = result.local;
      widget.dataset.hoursState = result.state;
      widget.querySelector("[data-hours-status]").textContent = result.status;
      widget.querySelector("[data-hours-detail]").textContent = result.detail;
      widget.querySelector("[data-hours-summary]").setAttribute("aria-label", result.label);
    } catch {
      // Keep the server-rendered schedule and useful Visit link if status calculation is unavailable.
    }
  });

  if (!currentLocal && hoursWidgets[0]) {
    try {
      const config = JSON.parse(decodeURIComponent(hoursWidgets[0].dataset.hoursConfig));
      currentLocal = getZonedDateTime(now, config.timeZone);
    } catch {
      // Leave the regular schedule readable without current-day emphasis.
    }
  }
  if (currentLocal) {
    markCurrentDay(currentLocal.day);
    updateHoursNotices(currentLocal.dateKey);
  }
}

function positionHoursPanel(widget) {
  const summary = widget.querySelector("[data-hours-summary]");
  const panel = widget.querySelector("[data-hours-panel]");
  if (!summary || !panel) return;
  const summaryRect = summary.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const edge = 12;
  const gap = 8;
  const left = Math.max(edge, Math.min(summaryRect.left, window.innerWidth - panelRect.width - edge));
  const preferredTop = summaryRect.bottom + gap;
  const top = Math.max(edge, Math.min(preferredTop, window.innerHeight - panelRect.height - edge));
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
}

hoursWidgets.forEach((widget) => {
  const summary = widget.querySelector("[data-hours-summary]");
  const panel = widget.querySelector("[data-hours-panel]");
  panel?.addEventListener("toggle", (event) => {
    const expanded = event.newState === "open";
    summary?.setAttribute("aria-expanded", String(expanded));
    if (expanded) requestAnimationFrame(() => positionHoursPanel(widget));
  });
});

window.addEventListener("resize", () => {
  hoursWidgets.forEach((widget) => {
    const panel = widget.querySelector("[data-hours-panel]");
    if (panel?.matches(":popover-open")) positionHoursPanel(widget);
  });
});

updateBusinessHours();
if (hoursWidgets.length) window.setInterval(updateBusinessHours, 30_000);

const lightbox = document.querySelector("[data-lightbox]");
if (lightbox instanceof HTMLDialogElement) {
  let triggers = [];
  const image = lightbox.querySelector("[data-lightbox-image]");
  const caption = lightbox.querySelector("[data-lightbox-caption]");
  let activeIndex = 0;

  function showImage(index) {
    activeIndex = (index + triggers.length) % triggers.length;
    const trigger = triggers[activeIndex];
    image.src = trigger.dataset.src;
    image.alt = trigger.dataset.alt;
    caption.textContent = trigger.dataset.alt;
  }

  document.querySelector("[data-studio-gallery]")?.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-lightbox-trigger]");
    if (!trigger) return;
    triggers = [...event.currentTarget.querySelectorAll("[data-lightbox-trigger]")];
    showImage(triggers.indexOf(trigger));
    lightbox.showModal();
  });

  lightbox.querySelector("[data-lightbox-close]")?.addEventListener("click", () => lightbox.close());
  lightbox.querySelector("[data-lightbox-prev]")?.addEventListener("click", () => showImage(activeIndex - 1));
  lightbox.querySelector("[data-lightbox-next]")?.addEventListener("click", () => showImage(activeIndex + 1));
  lightbox.addEventListener("click", (event) => {
    if (event.target === lightbox) lightbox.close();
  });
  lightbox.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") showImage(activeIndex - 1);
    if (event.key === "ArrowRight") showImage(activeIndex + 1);
  });
}

void hydrateStudioPhotos();

const smsForm = document.querySelector("[data-sms-form]");
const smsConfigElement = document.querySelector("#sms-config");

if (smsForm instanceof HTMLFormElement && smsConfigElement) {
  const config = JSON.parse(smsConfigElement.textContent || "{}");
  const phoneInput = smsForm.elements.namedItem("phone");
  const informationalInput = smsForm.elements.namedItem("informational");
  const marketingInput = smsForm.elements.namedItem("marketing");
  const sourceInput = smsForm.querySelector("[data-sms-source]");
  const phoneError = smsForm.querySelector("[data-phone-error]");
  const consentError = smsForm.querySelector("[data-consent-error]");
  const status = smsForm.querySelector("[data-form-status]");
  const submitButton = smsForm.querySelector("button[type='submit']");
  const querySource = new URLSearchParams(window.location.search).get("source");

  if (sourceInput) sourceInput.value = sanitizeSource(querySource, config.defaultSource);

  function showStatus(message, type) {
    status.textContent = message;
    status.className = `form-status is-${type}`;
    status.focus();
  }

  smsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!config.enabled) return;

    phoneError.textContent = "";
    consentError.textContent = "";
    status.textContent = "";
    status.className = "form-status";

    const phone = normalizeUsMobile(phoneInput.value);
    const consents = {
      informational: informationalInput.checked,
      marketing: marketingInput.checked,
    };

    let valid = true;
    if (!phone) {
      phoneError.textContent = "Enter a valid 10-digit US mobile number.";
      phoneInput.setAttribute("aria-invalid", "true");
      valid = false;
    } else {
      phoneInput.removeAttribute("aria-invalid");
    }
    if (!consents.informational && !consents.marketing) {
      consentError.textContent = "Select at least one message category.";
      valid = false;
    }
    if (!valid) {
      (phone ? informationalInput : phoneInput).focus();
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Signing you up…";
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);

    try {
      const response = await fetch(config.apiUrl, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": globalThis.crypto?.randomUUID?.() || `web-${Date.now()}`,
        },
        body: JSON.stringify({
          phone,
          consents,
          source: sanitizeSource(sourceInput.value, config.defaultSource),
          formVersion: config.formVersion,
          privacyVersion: config.privacyVersion,
          termsVersion: config.termsVersion,
        }),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !isConfirmedEnrollment(payload, consents)) throw new Error("Enrollment was not confirmed");

      const selectedLabel = consents.informational && consents.marketing
        ? "informational and marketing texts"
        : consents.informational ? "informational texts" : "marketing texts";
      submitButton.textContent = "Signed up";
      smsForm.querySelectorAll("input, button").forEach((control) => { control.disabled = true; });
      showStatus(`You’re signed up for ${selectedLabel}. Your choices were saved, and a confirmation text is on its way.`, "success");
    } catch {
      showStatus("We couldn’t save your sign-up. Nothing was enrolled. Please try again or contact the salon for help.", "error");
      submitButton.disabled = false;
      submitButton.textContent = "Yes, sign me up";
    } finally {
      window.clearTimeout(timeout);
    }
  });

  if (config.screenshotAutoSubmit) {
    phoneInput.value = "817-555-0123";
    informationalInput.checked = true;
    smsForm.requestSubmit();
  }
}
