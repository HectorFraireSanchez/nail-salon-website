export const smsConsent = {
  informational: "I agree to receive recurring informational text messages from Utopian Nails regarding appointment confirmations, appointment reminders, scheduling changes and customer service inquiries.",
  marketing: "I agree to receive recurring marketing text messages from Utopian Nails, including special offers, last-minute appointment openings, rebooking invitations, customer reactivation messages, referral promotions and post-visit review requests.",
};

export const smsProgram = {
  enrollmentEnabled: process.env.SMS_ENROLLMENT_ENABLED === "true",
  apiUrl: process.env.SMS_ENROLLMENT_API_URL || "",
  screenshotAutoSubmit: process.env.SMS_SCREENSHOT_AUTOSUBMIT === "true",
  defaultSource: "qr-salon",
  formVersion: "2026-11-29",
  privacyVersion: "2026-11-29",
  termsVersion: "2026-11-29",
};

if (smsProgram.enrollmentEnabled && !smsProgram.apiUrl) {
  throw new Error("SMS_ENROLLMENT_API_URL is required when SMS_ENROLLMENT_ENABLED=true");
}

if (smsProgram.screenshotAutoSubmit && !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(smsProgram.apiUrl)) {
  throw new Error("SMS_SCREENSHOT_AUTOSUBMIT is restricted to a loopback API URL");
}
