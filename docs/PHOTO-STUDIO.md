# Photo Studio

The private iPhone publishing page at /photo-studio/ feeds the home mosaic, gallery and relevant service sections. The hero stays unchanged. The managed portfolio keeps booking information available when the photo feed is empty or unavailable. No photos are imported from Google, Instagram or the old salon. After the gallery cutover, all website portfolio photos can be managed in Photo Studio.

## Use it on an iPhone

1. Open the private Photo Studio link in Safari. Enter the one-time code Access sends to your approved email. Then tap **Share → Add to Home Screen**. If shown, leave **Open as Web App** enabled. The icon may require one additional sign-in if iOS uses a separate session.
2. Choose recent photos of work done at the current studio. Crop out faces, identifying marks, name tags or private details first. Confirm you have permission and tap **Publish photos**. Service labels and short descriptions are optional. A label lets the site use the photo on the matching service section.
3. In **Library**, edit, feature, hide or permanently delete a photo. A cached copy can remain briefly (the server sends a 45-second cache lifetime); a previously downloaded copy or open tab can retain the image. Hiding does not free storage; deletion does.
4. For Instagram, use the same Camera Roll photo in the Instagram app. A direct integration would add Meta professional-account authorization, publishing permissions and maintenance. It isn't required for the photo portal. Do not import automatically or repost without approval.

## Design and privacy

- The current site Worker serves the static site, photo feed and portal. One private Standard R2 bucket stores only JPEG web copies; one D1 database holds status, captions, service tags, fingerprints and the uploader audit identity. No original file, filename or GPS metadata is kept. No hosting migration, CMS, direct public R2 access or ongoing scheduled sync.
- The phone makes up to 480px and 1440px copies. If it cannot decode a HEIC natively, it lazily loads a self-hosted fallback. The server verifies JPEG structure and dimensions and strips metadata again. Automatic stripping is not facial or personal-detail redaction.
- Exact duplicate detection uses original-file and sanitized-photo hashes. Different crops or shots can still be published; remove them from the Library if they are redundant.
- Website curation favors recent uploads and mixes service labels rather than shuffling continually. Uncategorized photos can appear on Home and Gallery but aren't guessed onto service sections. The public feed is bounded. Good descriptions help screen-reader users; the portal supplies a generic fallback if omitted.
- Cloudflare Access allow-lists exact staff email addresses. The Worker independently validates the signed application JWT from the Access header (or the same signed token in the browser cookie), including expiry, issuer, audience and identity and requires the same origin for changes. Private pages and assets are marked no-store and no-index. Never add an unauthenticated bypass policy to a remote environment.
- A 2,500-photo limit and bounded copies keep worst-case R2 payload storage below about 3.1 GiB per environment. One uploader can retain at most 60 new photos per hour. Expect no recurring infrastructure cost at normal studio use, subject to account-wide usage; this is not a bill cap. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).
- The separate HEIC fallback is pinned in the lockfile, with its license copied into the portal. [heic-to source and build instructions](https://github.com/hoppergee/heic-to) · [libheif source](https://github.com/strukturag/libheif). The public website never loads the decoder.

## Existing gallery migration

The owner confirmed authorship and authorized migration of the 16 existing public portfolio images. The source files must match the reviewed manifest. No unlisted source or external/customer photo is included. Managed copies are built without hidden metadata and ranked behind recent uploads.

Stage 1 keeps the public portfolio intact while a temporary scheduled import seeds the normal private photo bucket and records each completed source in a durable D1 ledger. Apply migration 0002 before deploying with the importer enabled. Verify job **legacy-gallery-v1** is complete and its 16 source records are complete before cutover. The ledger is retained even when a photo is deleted.

Stage 2 stops the import and removes the old static copies. Old gallery URLs redirect only while the corresponding managed photo is published. Hiding or deleting it takes both links off the site. If the feed is empty, visitors still see the booking link. Avoid rolling back to a pre-cutover release that could make removed static photos public again.

## Preview, then production

Use Node 24. Run **npm ci**, **npm test** and **npm run photos:preview**. The local preview uses Wrangler with local R2/D1 and only recognizes a loopback-only sign-in shortcut. Never use the local Wrangler config remotely. Use synthetic photos in preview environments, never customer photos.

### Isolated hosted preview

1. Confirm account access and R2 availability. Create a separate Worker, private Standard R2 bucket and D1 database named **utopian-nails-photos-preview**. Confirm that **photos-preview.utopiannailsstudio.com** is free before using it. Do not attach this Worker to the production homepage.
2. In Cloudflare Zero Trust, create a self-hosted Access application on that host covering **/photo-studio** and its descendants. Enable the one-time PIN identity method, and set an Allow policy for the tester's exact email. Copy the application audience tag and the Access team hostname. Don't put credentials in chat, config files or GitHub.
3. Set **CLOUDFLARE_ACCOUNT_ID**, **PHOTO_D1_ID**, **ACCESS_TEAM_DOMAIN** (hostname only) and **ACCESS_AUD** for the preview. With an authorized Wrangler login or a scoped deployment credential, run the following:

    npm run photos:configure -- preview
    npm run build:photos
    npx wrangler d1 migrations apply PHOTO_DB --remote --config wrangler.photos.generated.json
    npx wrangler deploy --config wrangler.photos.generated.json

4. Verify a signed-out visitor can use the public site but cannot reach the private page, app asset or admin API, including the bare portal path. An approved tester must sign in on an actual iPhone, add the icon, reopen it, and upload a synthetic HEIC and a batch. Retry a file, tag, feature, hide, republish and delete; verify the public feed and direct photo response update. Check iPhone and keyboard layout, image sizes, the booking link, business hours, SMS page and static fallback. Do not proceed on a failed or untested hosted access gate.

### Production

1. Record the current Worker version, routes and domains, dashboard settings, any deployment automation, and the effective SMS enrollment build. The original wrangler.jsonc remains a static-only fallback; do not deploy it over an enabled photo Worker. Reconfigure any existing deployment automation before rollout.
2. Provision separate **utopian-nails-photos** production R2 and D1 resources; leave the R2 public dev URL and custom domains disabled. Configure an independent, exact-email Access policy for Stella, Sandy and any authorized administrator. Test denial on a signed-out browser and confirm booking and other public routes stay open.
3. Move the generated preview config aside. Set the production binding values and **PHOTO_EXISTING_ROUTES_JSON** to the previously verified Worker routes/custom domains. Set **PHOTO_EXISTING_WORKERS_DEV** and **PHOTO_EXISTING_VERSION_URLS** to the existing dashboard switches (true or false). Run **npm run photos:configure -- production** and review the generated config. Preserve existing routes, redirects, dashboard-only settings and separate Worker behavior.
4. Before building, preserve the effective **SMS_ENROLLMENT_ENABLED** and **SMS_ENROLLMENT_API_URL** values if the live page is enabled. If it is disabled, keep it disabled. Never change the separate SMS Worker as part of this release. Build with **npm run build:photos**. Compare HTML and booking links with production.
5. After preview passes, apply the migration to the empty production Photo Studio database, then deploy using the specific reviewed config. Verify public pages, production Access and approved staff sign-in. Let a staff member post a real, consented photo; do not publish synthetic fixtures to the real public site. Share the private link with the owner for distribution.
6. For a site regression, return to the recorded previous Worker version; keep the R2/D1 data. Worker rollback does not roll back storage or Access policy. Report any live upload that was not verified on a real iPhone.

### Maintenance

Revoke departed staff in Access, not GitHub. A failed delete takes the photo off the site and can be retried. A failed upload can leave an invisible pending row. Investigate only rows older than one day; identify both private object keys, confirm they are not public, delete the blobs first, then remove the pending row. Do not clear or rotate production resources to test recovery.
