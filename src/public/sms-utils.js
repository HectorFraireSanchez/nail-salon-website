export function normalizeUsMobile(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(national)) return null;
  return `+1${national}`;
}

export function sanitizeSource(value, fallback = "qr-salon") {
  const source = String(value || "").trim().slice(0, 64);
  return /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(source) ? source : fallback;
}

export function isConfirmedEnrollment(payload, requestedConsents) {
  if (!payload || payload.status !== "subscribed" || typeof payload.enrollmentId !== "string" || !payload.enrollmentId) return false;
  if (Number.isNaN(Date.parse(payload.storedAt))) return false;
  return ["informational", "marketing"].every((category) => payload.consents?.[category] === Boolean(requestedConsents[category]));
}
