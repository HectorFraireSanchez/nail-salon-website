# Utopian Nails

Live production website for Utopian Nails, an operating nail studio in Fort Worth, Texas, used by the business and its customers.

**[Live site: utopiannailsstudio.com](https://utopiannailsstudio.com/)**

## Overview

This project replaces an outdated web presence with a mobile-first website that reflects the business's move to a smaller studio inside Phenix Salon Suites of Camp Bowie. The previous site contained stale contact/location details and a long service menu that needed clearer organization.

The primary pages connect browsing to practical next steps: **Home**, **Services & Prices**, **Gallery**, and **Visit**. Customers can compare prices, browse work, find directions, and book through Square Appointments or contact the studio. Separate **SMS Sign-Up**, **Privacy Policy**, and **SMS Terms** pages support documented messaging consent without changing booking.

## My role

I owned the project from business requirements through production deployment and subsequent iteration. My responsibilities included information architecture, design direction, mobile UX, development direction, implementation review, testing, debugging, and domain/SEO decisions.

I supplied business information and assets, defined booking priorities, reviewed desktop/mobile behavior, and requested targeted revisions. Business feedback shaped the wording so visitors would expect a personal studio inside a larger salon-suites building.

## Key product and engineering decisions

- **Put the selected task near the top.** Shortened mobile page introductions so pricing, photos, or visit details appear earlier. Made service-category links visibly interactive and horizontally scrollable. Kept photography in the two gallery areas to reduce decorative scrolling elsewhere.
- **Match booking to actual operations.** Removed an inactive booking link and prioritized text/call initially. When the business adopted Square, made online booking primary while retaining text and phone support. A compact mobile bar keeps these actions available with space for device safe areas.
- **Keep the architecture proportional.** I specified a preference for static, crawlable pages and external booking, with no custom scheduling backend. Codex selected the implementation within those constraints. Instagram and Google Maps use direct links; the gallery uses a native dialog lightbox without an additional library.
- **Keep hours in one maintainable source.** [`src/data/business-hours.json`](src/data/business-hours.json) drives the live open/closed indicator, weekly lists, footer hours, special-hours notices, and structured data. A shared dependency-free utility performs all calculations in the salon's time zone.

## Technical overview

- **Frontend:** semantic HTML, responsive CSS, vanilla JavaScript ES modules, and local WebP images. Includes keyboard controls, visible focus styles, reduced-motion support, lazy loading, and a native accessible business-hours popover.
- **Build:** dependency-free Node.js scripts render shared templates in [src/site.mjs](src/site.mjs) with structured content from [src/data/](src/data/).
- **Hosting and version control:** Cloudflare Workers static assets, configured in [wrangler.jsonc](wrangler.jsonc), with Git and GitHub for source history.

## Production and validation

`npm run build` writes deployable static files to `dist/`, the asset directory configured for Cloudflare. Custom-domain and redirect settings are managed outside this repository.

Every page has a self-referencing HTTPS canonical, unique title/description, Open Graph metadata, and `NailSalon` JSON-LD. The homepage adds `WebSite` markup; the build generates `robots.txt` and a sitemap containing the four production URLs.

`npm run check` runs static regression checks on generated HTML and local assets. Checks evolved alongside business requirements to reject obsolete contact details, require expected booking links, enforce production canonicals, and verify business identity across structured metadata. They also check service names and price strings, heading order, image attributes, and sitemap contents.

`npm test` builds the site, runs the full static regression suite, exercises simulated business-hours boundaries and exceptions, and tests phone normalization, source attribution sanitization, and strict backend-confirmation handling for SMS enrollment. Enrollment is disabled in normal builds. The separate Worker API and production launch procedure are documented in [docs/SMS-API.md](docs/SMS-API.md).

Twilio A2P enrollment evidence is published as unlinked static PNG files under `/sms-enrollment-proof/`. The countertop sign source and exact QR image are retained in [evidence/](evidence/) so the print asset can be regenerated and its destination verified.

Browser interactions and live HTTP responses were checked separately during development. The static checks do not exercise Square booking or guarantee correct service-to-price associations and complete upgrade notes; those require content review.

## Photo Studio

The private iPhone upload portal and same-origin public gallery feed use a Worker, private R2 and D1. **npm run photos:preview** runs an isolated local preview, and the ordinary static build continues to work without photo infrastructure. See the [setup, rollout and operator guide](docs/PHOTO-STUDIO.md). Do not deploy the standalone static config over a live photo-enabled Worker.

## Managing business hours

[`src/data/business-hours.json`](src/data/business-hours.json) is the authoritative hours configuration. Do not copy hours into templates, CSS, or another data file. All dates are interpreted in `America/Chicago`; use 24-hour `HH:MM` times and `YYYY-MM-DD` dates.

### Regular weekly hours

Each weekday contains zero or more operating periods. An empty array means closed:

```json
"monday": [],
"tuesday": [
  { "opens": "10:00", "closes": "19:00" }
]
```

For a split day, add multiple non-overlapping periods in chronological order:

```json
"thursday": [
  { "opens": "10:00", "closes": "13:00" },
  { "opens": "14:00", "closes": "19:00" }
]
```

### Holiday closure

Add a date-specific closure to `specialHours`:

```json
{
  "date": "2027-12-25",
  "label": "Christmas Day",
  "closed": true
}
```

### Special opening or closing time

Add the complete schedule for that date. It replaces—not supplements—the regular weekday schedule:

```json
{
  "date": "2027-12-24",
  "label": "Christmas Eve hours",
  "periods": [
    { "opens": "10:00", "closes": "15:00" }
  ]
}
```

### Multi-day temporary closure

Add an inclusive date range to `temporaryClosures`:

```json
{
  "startDate": "2027-07-01",
  "endDate": "2027-07-05",
  "label": "Studio closure"
}
```

Temporary closures take priority over date-specific special hours; special hours take priority over the regular week. Once an exception's date has passed, status calculations automatically return to the regular schedule. Past entries may be removed later for housekeeping but do not affect the live indicator.

After editing hours:

1. Run `npm test` to validate the configuration, generated pages, structured data, and date/time edge cases.
2. Review the Home and Visit pages locally with `npm run dev`.
3. Commit and push the change through the normal repository workflow.
4. Build and deploy the `dist` assets through the existing Cloudflare Workers workflow (`npx wrangler deploy` when deploying manually).
5. Make the matching update in Google Business Profile and Square so all three customer-facing schedules agree. The website does not synchronize with either service automatically.

## Agent-assisted development

I used OpenAI Codex to accelerate implementation, debugging, and validation. I defined requirements and architectural constraints, broke revisions into focused tasks, and reviewed and corrected results. Codex produced the initial code and subsequent changes within those constraints; I retained responsibility for scope, product decisions, review, and deployment.

For example, I requested same-network phone testing and reported an occupied-port startup failure. Codex diagnosed the conflict and updated the preview server to discover local network addresses, print phone URLs, and try another port when the default is occupied.

## Running locally

Requires Node.js 18+ and npm. There are no package dependencies to install.

```bash
npm run build
npm run check
npm run dev
```

Open the printed local URL, or the `Phone` URL from a device on the same network. Re-run `npm run build` after source changes and refresh; the server does not watch files.
