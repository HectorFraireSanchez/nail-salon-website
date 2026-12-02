import test from "node:test";
import assert from "node:assert/strict";
import { business, links, smsMessages } from "../src/data/business.mjs";
import { policies } from "../src/data/services.mjs";

function decodedBody(link) {
  return decodeURIComponent(link.split("body=")[1] || "");
}

test("immediate-availability and general SMS links use distinct useful templates", () => {
  assert.match(links.text, new RegExp(`^sms:${business.smsPhone.uri.replace("+", "\\+")}\\?body=`));
  assert.match(links.sameDayText, new RegExp(`^sms:${business.smsPhone.uri.replace("+", "\\+")}\\?body=`));
  assert.equal(decodedBody(links.text), smsMessages.booking);
  assert.equal(decodedBody(links.sameDayText), smsMessages.sameDay);
  assert.notEqual(smsMessages.booking, smsMessages.sameDay);
  assert.match(smsMessages.sameDay, /come in as soon as possible/i);
  assert.match(smsMessages.sameDay, /Name:\nService:\nHow soon I can arrive:$/);
  assert.match(smsMessages.booking, /Preferred date or timeframe:$/);
});

test("texting uses the Square number while calling keeps the salon number", () => {
  assert.equal(business.smsPhone.uri, "+18448261357");
  assert.equal(links.call, "tel:+16825594401");
  assert.ok(links.text.startsWith(`sms:${business.smsPhone.uri}`));
  assert.ok(links.sameDayText.startsWith(`sms:${business.smsPhone.uri}`));
  assert.doesNotMatch(`${links.text} ${links.sameDayText}`, /16825594401/);
});

test("iOS SMS variants preserve the recipient and encoded body", () => {
  assert.equal(links.textIos, links.text.replace("?body=", "&body="));
  assert.equal(links.sameDayTextIos, links.sameDayText.replace("?body=", "&body="));
  assert.equal(decodedBody(links.textIos), smsMessages.booking);
  assert.equal(decodedBody(links.sameDayTextIos), smsMessages.sameDay);
});

test("booking inquiries remain separate from marketing enrollment", () => {
  assert.doesNotMatch(`${smsMessages.booking} ${smsMessages.sameDay}`, /subscribe|marketing|promotion|consent/i);
});

test("late-arrival policy keeps the ten-minute grace period and removes walk-ins", () => {
  const policy = policies.find((entry) => entry.includes("10 minutes late"));
  assert.ok(policy);
  assert.match(policy, /contact the studio/i);
  assert.match(policy, /still be accommodated/i);
  assert.doesNotMatch(policy, /walk-?ins?/i);
});
