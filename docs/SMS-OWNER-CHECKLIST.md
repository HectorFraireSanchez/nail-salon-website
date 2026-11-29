# SMS owner verification checklist

Confirm these details before A2P submission or enabling enrollment:

- The legal entity or sole-proprietor name behind the Utopian Nails DBA, and that it exactly matches the Twilio Brand registration.
- The published business details: Utopian Nails, 6201 Sunset Dr Suite 650 Studio 104, Fort Worth, TX 76116, `+1 (682) 559-4401`, and `utopiannailsdfw@gmail.com`.
- Whether `+1 (682) 559-4401` is only the salon support/personal contact number or will also be the Twilio sending number. If different, verify the approved automated sending number.
- The final `utopian-nails-texts` production API URL and whether the `www.utopiannailsstudio.com` origin is served and should be allowed by CORS.
- The exact recurring use cases. In this implementation, review requests, rebooking, reactivation, referral promotions, special offers, and last-minute openings are treated as marketing and require the separate Marketing SMS consent.
- The final enrollment-confirmation, HELP, STOP, and opt-out-confirmation messages, and that Twilio Advanced Opt-Out or equivalent handling is enabled.
- That Cloudflare, Twilio, Square, telecommunications carriers, consent evidence, technical request logs, and the stated retention/deletion practice accurately describe the Worker’s real production data flow.
- The retention period for consent evidence and suppression records, plus who will handle access, correction, and deletion requests.
- Approval of the November 29, 2026 effective date and policy wording, with legal review if the owner wants counsel to review the program.
