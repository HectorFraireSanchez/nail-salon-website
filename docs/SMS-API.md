# SMS enrollment API contract

The form at `/sms-opt-in/` is a static client for the separate `utopian-nails-texts` Cloudflare Worker. This website does not store consent records and must not add a database or proxy endpoint.

## Prelaunch configuration

Enrollment is disabled by default. A normal `npm run build` creates a public page with the consent language visible, the controls disabled, and a “coming soon” notice. This prevents collecting consent before the Twilio campaign and confirmation message are operational.

Enable enrollment only for the approved production deployment:

```powershell
$env:SMS_ENROLLMENT_ENABLED = "true"
$env:SMS_ENROLLMENT_API_URL = "https://OWNER-VERIFIED-WORKER-ENDPOINT/v1/sms-consents"
npm run build
```

The API URL is public build-time configuration, not a secret. The deployment pipeline must set both variables and deploy the resulting `dist/`. If the enabled flag is true and the URL is missing, the build fails. Do not enable the flag until all items in the launch checklist below are complete.

`SMS_SCREENSHOT_AUTOSUBMIT` is a local capture aid only. The build rejects it unless the API URL is loopback, so it cannot create an auto-submitting production page.

## Request

`POST {SMS_ENROLLMENT_API_URL}` with `Content-Type: application/json` and a unique `Idempotency-Key` header.

```json
{
  "phone": "+18175550123",
  "consents": {
    "informational": true,
    "marketing": false
  },
  "source": "checkout",
  "formVersion": "2026-11-29",
  "privacyVersion": "2026-11-29",
  "termsVersion": "2026-11-29"
}
```

Rules:

- `phone` is E.164 and currently limited to valid-looking NANP numbers.
- At least one consent value must be `true`; the categories are independent.
- `source` is taken from the `source` query parameter, defaults to `qr-salon`, is at most 64 characters, and contains only letters, digits, `.`, `_`, `:`, or `-`.
- The three version values must exactly match a version supported by the backend. They identify the immutable text snapshots that the backend stores with the consent event.
- Repeat requests with the same idempotency key must return the first result without creating duplicate evidence or sending duplicate confirmation messages.

## Successful response

Return `201 Created` only after the consent evidence has been durably stored and the required confirmation message has been accepted for delivery. An idempotent replay may return `200 OK` with the same body.

```json
{
  "status": "subscribed",
  "enrollmentId": "enr_01J...",
  "storedAt": "2026-11-29T20:15:31.024Z",
  "consents": {
    "informational": true,
    "marketing": false
  }
}
```

The frontend displays success only when the response is successful, `status` is `subscribed`, `enrollmentId` is non-empty, `storedAt` is a valid timestamp, and the returned consent choices exactly match the request.

## Error responses

Use JSON errors and never echo the full phone number.

```json
{
  "error": {
    "code": "invalid_phone",
    "message": "Enter a valid mobile phone number."
  }
}
```

Recommended status codes:

- `400` malformed JSON or invalid fields
- `409` version mismatch or conflicting idempotency key
- `429` rate limited
- `500` storage or unexpected failure
- `503` confirmation messaging unavailable

The static frontend intentionally shows one safe retry message for every error and never treats a queued, partial, or unconfirmed operation as success.

## Required consent evidence

For every accepted request, the backend must retain:

- normalized phone number;
- each consent category and boolean choice;
- server-side consent timestamp;
- sanitized source and enrollment method (`web_qr_form`);
- form, Privacy Policy, and SMS Terms versions;
- immutable snapshots or hashes plus retrievable copies of both consent statements and all disclosures shown for that form version;
- idempotency key and enrollment ID;
- reasonable request evidence needed for compliance, such as IP address and user agent, subject to the published Privacy Policy;
- opt-out, re-opt-in, and consent-change history as append-only events.

The backend must not infer marketing consent from informational consent, Square records, an inbound customer-service text, or a booking. It must not overwrite historical evidence when wording changes.

## CORS and security

Allow `POST` and `OPTIONS` from exactly `https://utopiannailsstudio.com` (and the canonical `www` hostname only if it is actually served). Allow request headers `Content-Type` and `Idempotency-Key`. Do not use wildcard origins with credentials. Apply rate limiting and abuse controls without exposing whether a phone number already exists.

## Confirmation message

Every successful recurring-program enrollment must immediately send a confirmation identifying Utopian Nails, the selected program category or categories, “Message frequency varies,” “Msg & data rates may apply,” “Reply HELP for help,” and “Reply STOP to unsubscribe.” The Worker must use Twilio’s approved opt-out handling and keep informational and marketing eligibility separate.

## A2P message-flow description

Customers scan a QR code displayed inside Utopian Nails or visit `https://utopiannailsstudio.com/sms-opt-in/`. They enter their mobile number and independently select an unchecked Informational SMS checkbox, an unchecked Marketing SMS checkbox, or both. The page displays the message types, variable frequency, message/data-rate notice, HELP and STOP instructions, consent-not-required disclosure, Privacy Policy, and SMS Terms before submission. After the backend durably stores the selected consent and accepts the confirmation message for delivery, the page confirms the sign-up and the customer receives the required confirmation text.

## Launch checklist

1. Twilio brand and campaign status are approved/verified, and the sending number is attached to the approved Messaging Service.
2. The owner approves the final informational and marketing use cases, legal pages, retention practice, and consent wording.
3. The Worker implements this contract, storage, rate limiting, CORS, Twilio Advanced Opt-Out or equivalent STOP handling, HELP handling, and separate eligibility by category.
4. Confirmation, HELP, STOP, duplicate submission, and partial-category flows pass end-to-end tests on the production sending number.
5. The owner verifies the production Worker URL and the website deployment pipeline sets both build variables.
6. Rebuild, run `npm test`, deploy `dist/`, and test `/sms-opt-in/?source=qr-salon` from a real mobile device.
7. Submit the live URL and the screenshots in `screenshots/` as opt-in evidence for A2P registration.
