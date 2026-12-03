import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { galleryPage, homePage, privacyPage, servicesPage, smsOptInPage, smsTermsPage, visitPage } from "../src/site.mjs";
import { business } from "../src/data/business.mjs";
import { galleryImages } from "../src/data/gallery.mjs";
import { legacyImport, legacyCutover } from "../src/data/photo-rollout.mjs";
import { stripWebpMetadata } from "./strip-webp-metadata.mjs";
import { buildPhotoStudio } from "./build-photo-studio.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

const assets = path.join(dist, "assets");
await mkdir(assets, { recursive: true });
const staticGallery = path.join(assets, "gallery");
if (legacyCutover) await rm(staticGallery, { recursive: true, force: true });
else await mkdir(staticGallery, { recursive: true });
// The site renderers also support explicit test overrides without a build.
process.env.PHOTO_LEGACY_CUTOVER = String(legacyCutover);
await mkdir(path.join(dist, "sms-enrollment-proof"), { recursive: true });
await rm(path.join(dist, "favicon.svg"), { force: true });

async function copyIfChanged(source, destination, transform) {
  const original = await readFile(source);
  const sourceContent = transform ? transform(original) : original;
  try {
    const existingContent = await readFile(destination);
    if (sourceContent.equals(existingContent)) return;
  } catch (error) {
    if (error?.code === "EPERM" && !transform) {
      console.warn(`Skipped locked asset already present in build: ${path.basename(destination)}`);
      return;
    }
    if (transform && error?.code !== "ENOENT") throw error; // Never ship a stale, unsanitized copy.
  }
  await writeFile(destination, sourceContent);
}

const gallerySource = path.join(root, "gallery");
const galleryFiles = legacyCutover ? [] : galleryImages.map((image) => image.file);
const evidenceFiles = ["qr-sign.png", "opt-in-form.png", "successful-enrollment.png"];

await Promise.all([
  ...["favicon.ico", "favicon-48x48.png", "favicon-192x192.png", "favicon-512x512.png"].map((file) =>
    copyIfChanged(path.join(root, "src", "public", file), path.join(dist, file))),
  copyIfChanged(path.join(root, "logo.png"), path.join(dist, "assets", "logo.png")),
  copyIfChanged(path.join(root, "src", "public", "styles.css"), path.join(dist, "assets", "styles.css")),
  copyIfChanged(path.join(root, "src", "public", "app.js"), path.join(dist, "assets", "app.js")),
  copyIfChanged(path.join(root, "src", "public", "studio-photos.js"), path.join(dist, "assets", "studio-photos.js")),
  copyIfChanged(path.join(root, "src", "public", "business-hours.js"), path.join(dist, "assets", "business-hours.js")),
  copyIfChanged(path.join(root, "src", "public", "sms-utils.js"), path.join(dist, "assets", "sms-utils.js")),
  ...evidenceFiles.map((file) => copyIfChanged(
    path.join(root, "src", "public", "sms-enrollment-proof", file),
    path.join(dist, "sms-enrollment-proof", file),
  )),
  ...galleryFiles.map((file) => copyIfChanged(path.join(gallerySource, file), path.join(dist, "assets", "gallery", file), stripWebpMetadata)),
]);

if (process.env.PHOTO_STUDIO_BUILD === "true" || process.argv.includes("--photos")) {
  await buildPhotoStudio(root, dist, copyIfChanged);
  if (legacyImport) {
    const { buildLegacyPhotoImport } = await import("./build-legacy-photo-import.mjs");
    await buildLegacyPhotoImport(root, dist);
  }
} else {
  await rm(path.join(dist, "photo-studio"), { recursive: true, force: true });
}

if (!(legacyImport && (process.env.PHOTO_STUDIO_BUILD === "true" || process.argv.includes("--photos")))) {
  await rm(path.join(dist, "_photo-import"), { recursive: true, force: true });
}

const pages = [
  ["index.html", homePage()],
  [path.join("services", "index.html"), servicesPage()],
  [path.join("gallery", "index.html"), galleryPage()],
  [path.join("visit", "index.html"), visitPage()],
  [path.join("sms-opt-in", "index.html"), smsOptInPage()],
  [path.join("privacy", "index.html"), privacyPage()],
  [path.join("sms-terms", "index.html"), smsTermsPage()],
];

for (const [relativePath, html] of pages) {
  const outputPath = path.join(dist, relativePath);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, html, "utf8");
}

await writeFile(path.join(dist, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /photo-studio\n\nSitemap: ${business.siteUrl}/sitemap.xml\n`, "utf8");
await writeFile(path.join(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${business.siteUrl}/</loc><priority>1.0</priority></url>
  <url><loc>${business.siteUrl}/services/</loc><priority>0.9</priority></url>
  <url><loc>${business.siteUrl}/gallery/</loc><priority>0.8</priority></url>
  <url><loc>${business.siteUrl}/visit/</loc><priority>0.8</priority></url>
  <url><loc>${business.siteUrl}/sms-opt-in/</loc><priority>0.5</priority></url>
  <url><loc>${business.siteUrl}/privacy/</loc><priority>0.3</priority></url>
  <url><loc>${business.siteUrl}/sms-terms/</loc><priority>0.3</priority></url>
</urlset>
`, "utf8");

console.log(`Built ${pages.length} pages in ${dist}`);
