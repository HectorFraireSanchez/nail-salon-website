// Cloudflare Workers Builds uses this only for the existing live site Worker.
// Keep its verified custom domains and URL switches in one reviewable place.
import { spawnSync } from "node:child_process";
const env = {
  PHOTO_EXISTING_ROUTES_JSON: JSON.stringify([
    { pattern: "utopiannailsstudio.com", custom_domain: true },
    { pattern: "www.utopiannailsstudio.com", custom_domain: true }
  ]),
  PHOTO_EXISTING_WORKERS_DEV: "true",
  PHOTO_EXISTING_VERSION_URLS: "true",
  ...process.env
};
const run = (file, args) => {
  const result = spawnSync(process.execPath, [file, ...args], { stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run("scripts/configure-photo-deployment.mjs", ["production"]);
run("node_modules/wrangler/bin/wrangler.js", ["deploy", "--config", "wrangler.photos.generated.json", "--name", "utopian-nails"]);
