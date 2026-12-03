import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { business, businessHours, links, smsMessages } from "../src/data/business.mjs";
import { serviceCategories } from "../src/data/services.mjs";
import { homeGalleryFiles } from "../src/data/gallery.mjs";
import { legacyCutover } from "../src/data/photo-rollout.mjs";
import { smsConsent } from "../src/data/sms.mjs";
import { dayLabel, getRegularHoursRows, validateBusinessHoursConfig } from "../src/public/business-hours.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const pageFiles = ["index.html", "services/index.html", "gallery/index.html", "visit/index.html", "sms-opt-in/index.html", "privacy/index.html", "sms-terms/index.html"];
const pagePaths = new Map([
  ["index.html", "/"],
  ["services/index.html", "/services/"],
  ["gallery/index.html", "/gallery/"],
  ["visit/index.html", "/visit/"],
  ["sms-opt-in/index.html", "/sms-opt-in/"],
  ["privacy/index.html", "/privacy/"],
  ["sms-terms/index.html", "/sms-terms/"],
]);
const pages = await Promise.all(pageFiles.map(async (file) => ({ file, html: await readFile(path.join(dist, file), "utf8") })));
const styles = await readFile(path.join(root, "src", "public", "styles.css"), "utf8");
const appScript = await readFile(path.join(root, "src", "public", "app.js"), "utf8");
const failures = [];

function assert(condition, message) {
  if (!condition) failures.push(message);
}

const expectedUrls = [business.social.facebook, business.social.instagram, links.booking, links.text, links.sameDayText, links.call, links.directions];
assert(validateBusinessHoursConfig(businessHours).length === 0, `Business-hours configuration is invalid: ${validateBusinessHoursConfig(businessHours).join(" ")}`);
assert(business.timeZone === businessHours.timeZone, "Business timezone must come from the centralized hours configuration");
assert(business.siteUrl === "https://utopiannailsstudio.com", "The canonical host must be the production root domain");
const titles = new Set();
const descriptions = new Set();
const directionsDestination = new URL(links.directions).searchParams.get("destination");
assert(directionsDestination === business.address.directionsDestination, "Google Maps directions use the wrong destination");
assert(directionsDestination.startsWith(`${business.name}, `) && directionsDestination.includes(business.address.formatted), "Google Maps directions do not identify Utopian Nails at the full studio address");
for (const expected of expectedUrls) {
  assert(pages.some(({ html }) => html.includes(expected.replaceAll("&", "&amp;"))) || pages.some(({ html }) => html.includes(expected)), `Missing expected URL: ${expected}`);
}

assert(pages.every(({ html }) => html.includes(`href="${links.booking}"`)), "Square online booking is not available on every page");
assert(pages.every(({ html }) => !html.includes(`href="${links.booking}" target=`)), "Square booking links should open in the same tab");
assert(pages.every(({ html }) => html.includes("data-sms-link")), "Text booking is not available on every page");
for (const { file, html } of pages) {
  const smsLinks = [...html.matchAll(/href="(sms:[^"]+)"/g)].map((match) => match[1]);
  assert(smsLinks.length > 0 && smsLinks.every((href) => href.startsWith(`sms:${business.smsPhone.uri}`)), `${file}: a text button does not use the dedicated Square number`);
  assert(smsLinks.every((href) => !href.includes(business.phone.uri)), `${file}: a text button still uses the calling number`);
}
assert(pages.every(({ html }) => !/walk-?ins?/i.test(html)), "Customer-facing walk-in wording is still present");

for (const { file, html } of pages) {
  assert(html.includes(business.address.street), `${file}: current street address is missing`);
  assert(html.includes(business.locationName), `${file}: Phenix Salon Suites location is missing`);
  assert(/small,? (?:welcoming )?nail studio|personal nail studio/i.test(html), `${file}: small nail studio description is missing`);
  assert(!/two-person/i.test(html), `${file}: staffing-specific studio description is still present`);
  assert(!/intimate nail studio/i.test(html), `${file}: old intimate studio description is still present`);
  assert(html.includes(business.phone.display) || file === "gallery/index.html" || file === "services/index.html", `${file}: current phone is missing`);
  assert(!/Hurst|420 Grapevine|6201 Sunset Dr, Suite 104|817-849-5808|817-807-8630/i.test(html), `${file}: stale contact information found`);
  assert((html.match(/<h1\b/g) || []).length === 1, `${file}: expected exactly one h1`);
  assert(/<title>[^<]+<\/title>/.test(html), `${file}: title is missing`);
  assert(/<meta name="description" content="[^"]+"/.test(html), `${file}: meta description is missing`);
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert(!titles.has(title), `${file}: duplicate page title`);
  assert(!descriptions.has(description), `${file}: duplicate meta description`);
  titles.add(title);
  descriptions.add(description);
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  assert(!metaTags.some((tag) => /name="(?:robots|googlebot|googlebot-image)"/i.test(tag) && /content="[^"]*\b(?:noindex|none)\b/i.test(tag)), `${file}: page blocks indexing`);
  assert((html.match(/<link\b[^>]*rel="canonical"/g) ?? []).length === 1, `${file}: expected one canonical declaration`);
  assert(html.includes(`<link rel="canonical" href="${business.siteUrl}${pagePaths.get(file)}"`), `${file}: canonical URL is missing`);
  for (const [property, value] of Object.entries({ "og:title": title, "og:description": description, "og:url": `${business.siteUrl}${pagePaths.get(file)}`, "og:site_name": business.name, "og:image": `${business.siteUrl}/assets/logo.png` })) {
    assert(html.includes(`<meta property="${property}" content="${value}"`), `${file}: incorrect ${property}`);
  }
  assert(html.includes(business.name), `${file}: current business name is missing`);
  assert(html.includes(business.email), `${file}: current business email is missing`);
  assert(!html.includes("Utopian Nails Spa"), `${file}: stale business name found`);
  assert(!html.includes("https://utopiannails.com"), `${file}: stale website URL found`);
  assert(!html.includes("Utopiannailsxspa@gmail.com"), `${file}: stale business email found`);
  const mapLinks = [...html.matchAll(/href="(https:\/\/www\.google\.com\/maps\/dir\/\?[^\"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));
  assert(mapLinks.length > 0 && mapLinks.every((href) => href === links.directions), `${file}: contains an incorrect Google Maps directions link`);
  const faviconTags = [...html.matchAll(/<link\b[^>]*rel="(?:icon|shortcut icon|apple-touch-icon)"[^>]*>/g)].map(([tag]) => tag);
  const expectedFavicons = [
    ["icon", "/favicon.ico", "16x16 32x32 48x48"],
    ["icon", "/favicon-48x48.png", "48x48"],
    ["icon", "/favicon-192x192.png", "192x192"],
    ["icon", "/favicon-512x512.png", "512x512"],
    ["apple-touch-icon", "/favicon-192x192.png", "192x192"],
  ];
  assert(faviconTags.length === expectedFavicons.length, `${file}: duplicate or unexpected favicon declarations`);
  for (const [rel, href, sizes] of expectedFavicons) {
    assert(faviconTags.filter((tag) => tag.includes(`rel="${rel}"`) && tag.includes(`href="${href}"`) && tag.includes(`sizes="${sizes}"`)).length === 1, `${file}: missing or duplicate ${rel} ${href}`);
    try { await access(path.join(dist, href)); } catch { failures.push(`${file}: missing favicon ${href}`); }
  }
  assert(html.includes('<img src="/assets/logo.png" width="1024" height="1024"'), `${file}: replacement logo dimensions are missing`);

  try {
    const entities = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)].map(([, json]) => JSON.parse(json));
    const salons = entities.filter((entity) => entity["@type"] === "NailSalon");
    assert(salons.length === 1, `${file}: expected one NailSalon entity`);
    const parsed = salons[0];
    assert(parsed["@type"] === "NailSalon", `${file}: schema type is not NailSalon`);
    assert(parsed["@context"] === "https://schema.org" && parsed["@id"] === `${business.siteUrl}/#salon`, `${file}: incorrect business entity identity`);
    assert(parsed.name === business.name && parsed.url === business.siteUrl, `${file}: incorrect schema name or official URL`);
    assert(parsed.email === business.email, `${file}: incorrect schema email`);
    assert(parsed.logo === `${business.siteUrl}/assets/logo.png` && parsed.image === parsed.logo, `${file}: incorrect business logo/image`);
    assert(parsed.description.includes("Fort Worth"), `${file}: schema description does not identify Fort Worth`);
    assert(parsed.telephone === business.phone.uri, `${file}: schema phone is incorrect`);
    assert(parsed.address?.["@type"] === "PostalAddress", `${file}: missing PostalAddress`);
    assert(parsed.address?.streetAddress === business.address.street, `${file}: schema street address is incorrect`);
    assert(parsed.address?.addressLocality === business.address.city && parsed.address?.addressRegion === business.address.state && parsed.address?.postalCode === business.address.postalCode && parsed.address?.addressCountry === business.address.country, `${file}: incorrect schema locality`);
    assert(parsed.containedInPlace?.name === business.locationName, `${file}: schema Phenix Salon Suites location is missing`);
    assert(parsed.containedInPlace?.["@type"] === "Place", `${file}: containing building should not create another business entity`);
    assert(JSON.stringify(parsed.sameAs) === JSON.stringify([business.social.facebook, business.social.instagram]), `${file}: incorrect official social profiles`);
    const regularPeriods = getRegularHoursRows(businessHours).flatMap((entry) => entry.periods.map((period) => ({ day: entry.day, ...period })));
    assert(parsed.openingHoursSpecification?.length === regularPeriods.length, `${file}: incomplete weekly hours`);
    for (const period of regularPeriods) {
      const hours = parsed.openingHoursSpecification?.filter((entry) => entry.dayOfWeek === `https://schema.org/${dayLabel(period.day)}` && entry.opens === period.opens && entry.closes === period.closes) ?? [];
      assert(hours.length === 1 && hours[0]["@type"] === "OpeningHoursSpecification", `${file}: incorrect ${dayLabel(period.day)} hours`);
    }
    const expectedSpecialCount = (businessHours.specialHours || []).reduce((count, entry) => count + (entry.closed ? 1 : entry.periods.length), 0) + (businessHours.temporaryClosures || []).length;
    assert((parsed.specialOpeningHoursSpecification?.length || 0) === expectedSpecialCount, `${file}: structured special hours do not match the central configuration`);
    const websites = entities.filter((entity) => entity["@type"] === "WebSite");
    assert(websites.length === (file === "index.html" ? 1 : 0), `${file}: incorrect WebSite entity count`);
    if (file === "index.html") {
      assert(websites[0]?.name === business.name && websites[0]?.url === `${business.siteUrl}/` && websites[0]?.publisher?.["@id"] === parsed["@id"], "Homepage site name is not connected to the official salon");
    }
  } catch {
    failures.push(`${file}: structured data is invalid JSON`);
  }

  const assetUrls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  for (const assetUrl of assetUrls) {
    const assetPath = path.join(dist, ...assetUrl.split("/").filter(Boolean));
    try { await access(assetPath); } catch { failures.push(`${file}: missing local asset ${assetUrl}`); }
  }

  const headingLevels = [...html.matchAll(/<h([1-6])\b/g)].map(([, level]) => Number(level));
  assert(headingLevels.every((level, index) => index === 0 || level <= headingLevels[index - 1] + 1), `${file}: heading hierarchy skips a level`);
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
    if (tag.includes("data-lightbox-image")) continue; // Hidden until a gallery photo is selected.
    assert(/\balt="[^"]+"/.test(tag), `${file}: image is missing useful alt text`);
    assert(/\bwidth="\d+"/.test(tag) && /\bheight="\d+"/.test(tag), `${file}: image is missing intrinsic dimensions`);
  }
}

const servicesHtml = pages.find(({ file }) => file === "services/index.html").html;
const homeHtml = pages.find(({ file }) => file === "index.html").html;
const galleryHtml = pages.find(({ file }) => file === "gallery/index.html").html;
const visitHtml = pages.find(({ file }) => file === "visit/index.html").html;
const smsHtml = pages.find(({ file }) => file === "sms-opt-in/index.html").html;
const privacyHtml = pages.find(({ file }) => file === "privacy/index.html").html;
const smsTermsHtml = pages.find(({ file }) => file === "sms-terms/index.html").html;
const homePhotoReferences = homeHtml.match(/\/assets\/gallery\//g) ?? [];
const heroDescription = homeHtml.match(/<p class="hero-lede">([^<]+)<\/p>/)?.[1] ?? "";
assert(!/The Utopian feeling|Care in every detail|experience-section/.test(homeHtml), "Homepage still contains the removed experience section");
assert(heroDescription && !heroDescription.includes(business.locationName) && !/Studio 104|6201 Sunset/i.test(heroDescription), "Homepage hero description contains location details");
assert(homePhotoReferences.length === (legacyCutover ? 0 : homeGalleryFiles.length), "Homepage static photography does not match its rollout phase");
if (legacyCutover) {
  assert(homeHtml.includes("data-studio-managed-only") || !homePhotoReferences.length, "Homepage must not fall back to old static assets");
  assert(!galleryHtml.includes("/assets/gallery/"), "Managed Gallery still exposes a static legacy copy");
}
for (const file of ["services/index.html", "visit/index.html"]) {
  const html = pages.find((page) => page.file === file).html;
  assert(!html.includes("/assets/gallery/"), `${file}: contains photography outside an approved gallery area`);
}
assert(homeHtml.includes("data-hours-widget") && homeHtml.includes("data-hours-config"), "Homepage is missing the dynamic business-hours widget");
assert(homeHtml.includes("popover") && homeHtml.includes("aria-expanded=\"false\""), "Homepage hours panel is missing native popover or expanded-state semantics");
assert(decodeURIComponent(homeHtml).includes(JSON.stringify(businessHours).slice(1, -1)), "Homepage hours widget does not contain the centralized schedule");
for (const [page, html] of [["Homepage", homeHtml], ["Visit page", visitHtml]]) {
  assert(html.includes(business.sameDayMessage), `${page} is missing the same-day appointment message`);
  assert(/same-day times are often available/i.test(html), `${page} does not explain that same-day appointments can usually be booked online`);
  assert(/right away/i.test(html), `${page} does not reserve texting for immediate availability`);
  assert(/waitlist/i.test(html) && html.includes(`href="${links.booking}"`), `${page} does not connect the Square booking flow to its waitlist`);
  assert(/confirm your appointment before arriving/i.test(html), `${page} does not ask customers to confirm before arriving`);
}
assert(servicesHtml.includes("more than 10 minutes late") && servicesHtml.includes("contact the studio") && servicesHtml.includes("still be accommodated"), "Late-arrival policy does not preserve the grace period and contact-first process");
assert(!/treated as walk-?ins?/i.test(servicesHtml), "Late-arrival policy still treats guests as walk-ins");
assert(homeHtml.includes(links.sameDayText) && visitHtml.includes(links.sameDayText), "Same-day text template is missing from the primary booking experiences");
assert(homeHtml.includes(links.text), "General booking text template is missing");
assert(visitHtml.includes(business.smsPhone.display), "Visit page does not display the dedicated Square texting number");
assert(links.call === `tel:${business.phone.uri}`, "Calling link no longer uses the salon phone number");
assert(decodeURIComponent(links.sameDayText).includes(smsMessages.sameDay), "Same-day SMS body is not correctly encoded");
assert(decodeURIComponent(links.text).includes(smsMessages.booking), "General booking SMS body is not correctly encoded");
assert(/\.site-header\s*\{[^}]*position:\s*fixed/s.test(styles), "Site header is not fixed while scrolling");
assert(/\.category-nav\s*\{[^}]*top:\s*var\(--header-offset\)/s.test(styles), "Service category navigation is not offset below the persistent header");
assert(styles.includes("env(safe-area-inset-top)") && styles.includes("env(safe-area-inset-bottom)"), "Persistent navigation does not respect device safe areas");
assert(appScript.includes("data-ios-href") && appScript.includes("maxTouchPoints"), "SMS links do not include the iOS-specific handoff");
assert(appScript.includes("event.key !== \"Tab\"") && appScript.includes("setPageInert(true)"), "Mobile menu focus containment is missing");
for (const [page, html] of [["Homepage", homeHtml], ["Gallery page", galleryHtml]]) {
  assert(html.includes(`class="instagram-link`) && html.includes(`href="${business.social.instagram}" target="_blank" rel="noopener noreferrer"`), `${page} is missing its Instagram callout`);
}
assert(visitHtml.includes("visit-mobile-essentials"), "Visit page is missing the mobile essentials block");
assert(visitHtml.includes("data-hours-widget"), "Visit page is missing the dynamic business-hours widget");
assert(visitHtml.includes('id="hours"'), "Visit page is missing the business-hours anchor");
assert(pages.every(({ html }) => html.includes("footer-hours")), "Every footer must use the centralized compact hours list");

assert(smsHtml.includes('name="phone"') && smsHtml.includes('type="tel"'), "SMS form is missing its mobile phone field");
assert(smsHtml.includes(smsConsent.informational), "SMS form is missing the approved informational consent language");
assert(smsHtml.includes(smsConsent.marketing), "SMS form is missing the approved marketing consent language");
assert((smsHtml.match(/type="checkbox"/g) ?? []).length === 2, "SMS form must contain exactly two consent checkboxes");
assert(!/<input[^>]+type="checkbox"[^>]+checked/i.test(smsHtml), "SMS consent must never be preselected");
assert(smsHtml.includes("Consent is not a condition of purchase") && smsHtml.includes("Message frequency varies") && smsHtml.includes("Message and data rates may apply") && smsHtml.includes("Reply STOP") && smsHtml.includes("HELP"), "SMS form is missing required disclosures");
assert(smsHtml.includes('href="/privacy/"') && smsHtml.includes('href="/sms-terms/"'), "SMS form is missing legal links");
assert(smsHtml.includes('name="source"') && smsHtml.includes('data-sms-source'), "SMS form is missing source attribution");
assert(smsHtml.includes('"enabled":false') && smsHtml.includes("Text sign-up is coming soon"), "Production-default SMS enrollment must remain disabled before launch");
assert(smsHtml.includes('button class="button button-primary sms-submit" type="submit" disabled'), "Prelaunch submit button must be disabled");
assert(privacyHtml.includes("Mobile information and SMS opt-in data and consent are not shared with third parties or affiliates for marketing or promotional purposes"), "Privacy Policy is missing the SMS data-sharing disclosure");
for (const phrase of ["Message frequency varies", "Message and data rates may apply", "Reply <strong>STOP</strong>", "Reply <strong>HELP</strong>", "Wireless carriers are not liable"]) {
  assert(smsTermsHtml.includes(phrase), `SMS Terms are missing: ${phrase.replace(/<[^>]+>/g, "")}`);
}
assert(pages.every(({ html }) => html.includes('href="/privacy/"') && html.includes('href="/sms-terms/"')), "Every footer must link to the Privacy Policy and SMS Terms");
assert(pages.every(({ html }) => !html.includes("/sms-enrollment-proof/")), "SMS evidence assets must stay out of website navigation and page content");

for (const file of ["qr-sign.png", "opt-in-form.png", "successful-enrollment.png"]) {
  try {
    const image = await readFile(path.join(dist, "sms-enrollment-proof", file));
    assert(image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), `SMS evidence asset is not a valid PNG: ${file}`);
  } catch {
    failures.push(`Missing SMS enrollment evidence asset: ${file}`);
  }
}

for (const category of serviceCategories) {
  assert(servicesHtml.includes(`href="#${category.id}"`), `Services navigation is missing a link to ${category.title}`);
  const groups = category.groups ?? [{ services: category.services }];
  for (const service of groups.flatMap((group) => group.services)) {
    assert(servicesHtml.includes(service.name), `Services page is missing: ${service.name}`);
    assert(servicesHtml.includes(service.price), `Services page is missing price ${service.price} for ${service.name}`);
  }
}

for (const requiredFile of ["robots.txt", "sitemap.xml", "assets/business-hours.js"]) {
  try { await access(path.join(dist, requiredFile)); } catch { failures.push(`Missing production file: ${requiredFile}`); }
}

const robots = await readFile(path.join(dist, "robots.txt"), "utf8");
const sitemap = await readFile(path.join(dist, "sitemap.xml"), "utf8");
assert(robots.includes(`${business.siteUrl}/sitemap.xml`), "robots.txt contains the wrong sitemap URL");
assert(/^User-agent: \*\s+Allow: \/\s/m.test(robots) && !robots.split(/\r?\n/).some(line => /^Disallow:\s*\S/i.test(line) && !/^Disallow:\s*\/photo-studio\s*$/i.test(line)), "robots.txt blocks public pages or assets");
const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
const canonicalUrls = [...pagePaths.values()].map((pagePath) => `${business.siteUrl}${pagePath}`);
assert(sitemap.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'), "Missing sitemap namespace");
assert(sitemapUrls.length === canonicalUrls.length && new Set(sitemapUrls).size === canonicalUrls.length && sitemapUrls.every((url) => canonicalUrls.includes(url)), "Sitemap must contain exactly the four production canonical URLs");

if (failures.length) {
  console.error(`Validation failed (${failures.length}):`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log(`Validated ${pages.length} pages, business links, structured data, local assets, and the complete service menu.`);
}
