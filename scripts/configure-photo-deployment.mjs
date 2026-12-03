import { writeFile } from "node:fs/promises";
import { legacyImport, legacyCutover } from "../src/data/photo-rollout.mjs";

const cfg = process.env;
const mode = process.argv[2];
const fail = message => { console.error(message); process.exit(1); };
const required = (name, re) => {
  const value = cfg[name]?.trim();
  if (!value || !re.test(value)) fail(`Set ${name} to a valid value. No files or remote resources were changed.`);
  return value;
};
if (!["preview", "production"].includes(mode)) fail("Usage: npm run photos:configure -- preview|production");
if (cfg.PHOTO_LOCAL_PREVIEW) fail("Do not set PHOTO_LOCAL_PREVIEW for remote deployments.");
const preview = mode === "preview";
const name = preview ? "utopian-nails-photos-preview" : "utopian-nails";
const resourceName = preview ? "utopian-nails-photos-preview" : "utopian-nails-photos";
const accountId = required("CLOUDFLARE_ACCOUNT_ID", /^[a-f0-9]{32}$/i);
const databaseId = required("PHOTO_D1_ID", /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
const accessTeam = required("ACCESS_TEAM_DOMAIN", /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/);
const accessAud = required("ACCESS_AUD", /^[a-f0-9]{64}$/i);
let routes;
if (preview) {
  routes = [{ pattern: "photos-preview.utopiannailsstudio.com", custom_domain: true }];
} else {
  try { routes = JSON.parse(cfg.PHOTO_EXISTING_ROUTES_JSON ?? ""); }
  catch { fail("Copy the existing production Worker route/custom-domain list into PHOTO_EXISTING_ROUTES_JSON (JSON array)."); }
  if (!Array.isArray(routes) || !routes.length || !routes.every(x =>
    x && typeof x === "object" && /^(?:[a-z0-9-]+\.)?utopiannailsstudio\.com(?:\/\*)?$/.test(x.pattern ?? ""))
    || !routes.some(x => /^utopiannailsstudio\.com(?:\/\*)?$/.test(x.pattern))) {
    fail("Use the verified existing production route/custom-domain list, including the apex; no unrelated hostnames.");
  }
}
// Ensure a production deployment preserves the current dashboard values.
const workersDev = preview ? false : required("PHOTO_EXISTING_WORKERS_DEV", /^(true|false)$/) === "true";
const previewUrls = preview ? false : required("PHOTO_EXISTING_VERSION_URLS", /^(true|false)$/) === "true";
const config = {
  "$schema": "node_modules/wrangler/config-schema.json",
  name,
  account_id: accountId,
  main: "photo-studio/worker.mjs",
  compatibility_date: "2026-09-02",
  compatibility_flags: ["global_fetch_strictly_public"],
  workers_dev: workersDev,
  preview_urls: previewUrls,
  routes,
  assets: {
    directory: "./dist",
    binding: "ASSETS",
    run_worker_first: preview ? true : [
      "/photo-studio", "/photo-studio/*", "/api/studio-photos", "/studio-photos/*",
      "/_photo-import", "/_photo-import/*", ...(legacyCutover ? ["/assets/gallery/*"] : [])
    ],
  },
  vars: { PHOTO_ENABLED: "true", ACCESS_TEAM_DOMAIN: accessTeam, ACCESS_AUD: accessAud,
    ACCESS_CERT_FALLBACK_HOST: "utopiannailsstudio.com", ...(preview && { PHOTO_HOSTED_PREVIEW: "true" }),
    PHOTO_LEGACY_IMPORT: String(legacyImport), PHOTO_LEGACY_CUTOVER: String(legacyCutover) },
  triggers: { crons: legacyImport ? ["* * * * *"] : [] },
  r2_buckets: [{ binding: "PHOTO_BUCKET", bucket_name: resourceName }],
  d1_databases: [{ binding: "PHOTO_DB", database_name: resourceName, database_id: databaseId, migrations_dir: "photo-studio/migrations" }],
};
try {
  await writeFile("wrangler.photos.generated.json", JSON.stringify(config, null, 2) + "\n", { mode: 0o600, flag: "wx" });
} catch (err) {
  if (err.code === "EEXIST") fail("wrangler.photos.generated.json already exists. Move it aside so you do not accidentally reuse the other environment.");
  throw err;
}
console.log(`Wrote a configuration for ${name}. Verify the target and review the rollout checklist before any deploy.`);
