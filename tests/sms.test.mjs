import test from "node:test";
import assert from "node:assert/strict";
import { isConfirmedEnrollment, normalizeUsMobile, sanitizeSource } from "../src/public/sms-utils.js";

test("normalizes valid US mobile-number formats", () => {
  assert.equal(normalizeUsMobile("(817) 555-0123"), "+18175550123");
  assert.equal(normalizeUsMobile("1-817-555-0123"), "+18175550123");
});

test("rejects malformed and implausible NANP numbers", () => {
  assert.equal(normalizeUsMobile("123"), null);
  assert.equal(normalizeUsMobile("(117) 555-0123"), null);
  assert.equal(normalizeUsMobile("(817) 155-0123"), null);
});

test("keeps only bounded source attribution values", () => {
  assert.equal(sanitizeSource("checkout"), "checkout");
  assert.equal(sanitizeSource("salon:front-desk_1"), "salon:front-desk_1");
  assert.equal(sanitizeSource("<script>"), "qr-salon");
  assert.equal(sanitizeSource(""), "qr-salon");
});

test("requires a complete backend storage confirmation", () => {
  const requested = { informational: true, marketing: false };
  const confirmed = {
    status: "subscribed",
    enrollmentId: "enr_123",
    storedAt: "2026-11-29T20:00:00.000Z",
    consents: requested,
  };
  assert.equal(isConfirmedEnrollment(confirmed, requested), true);
  assert.equal(isConfirmedEnrollment({ ...confirmed, status: "accepted" }, requested), false);
  assert.equal(isConfirmedEnrollment({ ...confirmed, enrollmentId: "" }, requested), false);
  assert.equal(isConfirmedEnrollment({ ...confirmed, consents: { informational: false, marketing: false } }, requested), false);
});
