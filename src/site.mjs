import { business, businessHours, links } from "./data/business.mjs";
import { serviceCategories, popularServices, policies } from "./data/services.mjs";
import { galleryImages, homeGalleryFiles, reviews } from "./data/gallery.mjs";
import { smsConsent, smsProgram } from "./data/sms.mjs";
import { dayLabel, formatPeriods, getRegularHoursRows } from "./public/business-hours.js";

const icon = (name) => {
  const paths = {
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.62 2.63a2 2 0 0 1-.45 2.11L8 9.74a16 16 0 0 0 6 6l1.28-1.28a2 2 0 0 1 2.11-.45c.85.29 1.73.5 2.63.62A2 2 0 0 1 22 16.92z"/>',
    message: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/>',
    map: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".7" fill="currentColor" stroke="none"/>',
    facebook: '<path d="M14 8h3V4h-3c-3 0-5 2-5 5v3H6v4h3v6h4v-6h3l1-4h-4V9c0-.6.4-1 1-1z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevron: '<path d="m8 10 4 4 4-4"/>',
  };
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
};

const externalAttrs = 'target="_blank" rel="noopener noreferrer"';
const homeGallery = homeGalleryFiles.map((file) => galleryImages.find((image) => image.file === file));
const encodedHoursConfig = encodeURIComponent(JSON.stringify(businessHours));
let hoursWidgetCount = 0;

function specialHoursNotices() {
  const dateLabel = (startDate, endDate = startDate) => {
    const format = (dateKey) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${dateKey}T12:00:00Z`));
    return startDate === endDate ? format(startDate) : `${format(startDate)} – ${format(endDate)}`;
  };
  const notices = [
    ...(businessHours.specialHours || []).map((entry) => ({
      startDate: entry.date,
      endDate: entry.date,
      label: entry.label || (entry.closed ? "Special closure" : "Special hours"),
      hours: entry.closed ? "Closed" : formatPeriods(entry.periods),
    })),
    ...(businessHours.temporaryClosures || []).map((entry) => ({
      startDate: entry.startDate,
      endDate: entry.endDate,
      label: entry.label || "Temporary closure",
      hours: "Closed",
    })),
  ];
  if (!notices.length) return "";
  return `<div class="hours-notices" data-hours-notices hidden><p>Upcoming changes</p><ul>${notices.map((notice) => `<li data-hours-notice data-start-date="${notice.startDate}" data-end-date="${notice.endDate}" hidden><span>${dateLabel(notice.startDate, notice.endDate)}</span><strong>${notice.hours}</strong><small>${notice.label}</small></li>`).join("")}</ul></div>`;
}

function todayHoursStatus({ className = "hero-hours" } = {}) {
  hoursWidgetCount += 1;
  const panelId = `hours-panel-${hoursWidgetCount}`;
  return `<div class="hours-widget" data-hours-widget data-hours-config="${encodedHoursConfig}">
    <button class="${className}" type="button" popovertarget="${panelId}" aria-expanded="false" data-hours-summary>
      <span class="hours-state-dot" aria-hidden="true"></span>${icon("clock")}<span class="hours-summary-label" aria-live="polite"><strong data-hours-status>Business hours</strong><span aria-hidden="true"> · </span><span data-hours-detail>View schedule</span></span>${icon("chevron")}
    </button>
    <div class="hours-panel" id="${panelId}" popover aria-label="Utopian Nails business hours" data-hours-panel>
      <div class="hours-panel-heading"><p>Weekly hours</p><span>Times shown in Fort Worth</span></div>
      ${hoursList(false)}
      ${specialHoursNotices()}
      <a class="hours-panel-link" href="/visit/#hours">View hours and location</a>
    </div>
  </div>`;
}

function sameDayStatus(className = "same-day-status") {
  return `<p class="${className}"><span class="status-dot" aria-hidden="true"></span>${business.sameDayMessage}</p>`;
}

function smsAttrs(kind = "booking") {
  const isSameDay = kind === "sameDay";
  const href = isSameDay ? links.sameDayText : links.text;
  const iosHref = (isSameDay ? links.sameDayTextIos : links.textIos).replace("&", "&amp;");
  return `href="${href}" data-sms-link data-ios-href="${iosHref}" title="Text ${business.smsPhone.display}"`;
}

function instagramLink(label, { light = false } = {}) {
  return `<a class="instagram-link${light ? " instagram-link-light" : ""}" href="${business.social.instagram}" ${externalAttrs} aria-label="${label} (opens in a new tab)">
    ${icon("instagram")}<span>${label}</span>
  </a>`;
}

const pageMeta = {
  home: {
    path: "/",
    title: `${business.name} | Nail Salon in Fort Worth, TX`,
    description: `${business.name} is a personal nail studio in West Fort Worth with same-day nail appointments often available. Book online, join the Square waitlist, call or text.`,
  },
  services: {
    path: "/services/",
    title: `Nail Services & Prices | ${business.name} Fort Worth`,
    description: `View prices for manicures, pedicures, builder gel, dip powder, acrylics, nail art, waxing and kids services at ${business.name} in Fort Worth.`,
  },
  gallery: {
    path: "/gallery/",
    title: `Nail Art Gallery | ${business.name} Fort Worth`,
    description: `Browse real nail work from ${business.name} in Fort Worth, including French tips, acrylic designs, colorful nail art, and classic manicures.`,
  },
  visit: {
    path: "/visit/",
    title: `Visit ${business.name} | Fort Worth Nail Salon`,
    description: `Visit ${business.name} in Studio 104 inside ${business.locationName} in Fort Worth, TX. Find hours, directions, same-day availability and booking options.`,
  },
  smsOptIn: {
    path: "/sms-opt-in/",
    title: `Text Message Sign-Up | ${business.name}`,
    description: `Choose the text messages you would like to receive from ${business.name}. Informational and marketing consent are separate and optional.`,
  },
  privacy: {
    path: "/privacy/",
    title: `Privacy Policy | ${business.name}`,
    description: `Read the ${business.name} privacy policy, including how mobile information and SMS consent records are handled.`,
  },
  smsTerms: {
    path: "/sms-terms/",
    title: `SMS Terms & Conditions | ${business.name}`,
    description: `Read the terms for recurring informational and marketing text messages from ${business.name}.`,
  },
};

function structuredData(meta) {
  const openingHoursSpecification = getRegularHoursRows(businessHours).flatMap((entry) => entry.periods.map((period) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: `https://schema.org/${dayLabel(entry.day)}`,
    opens: period.opens,
    closes: period.closes,
  })));
  const specialOpeningHoursSpecification = [
    ...(businessHours.specialHours || []).flatMap((entry) => {
      const periods = entry.closed ? [{ opens: "00:00", closes: "00:00" }] : entry.periods;
      return periods.map((period) => ({
        "@type": "OpeningHoursSpecification",
        validFrom: entry.date,
        validThrough: entry.date,
        opens: period.opens,
        closes: period.closes,
      }));
    }),
    ...(businessHours.temporaryClosures || []).map((entry) => ({
      "@type": "OpeningHoursSpecification",
      validFrom: entry.startDate,
      validThrough: entry.endDate,
      opens: "00:00",
      closes: "00:00",
    })),
  ];

  const salon = {
    "@context": "https://schema.org",
    "@type": "NailSalon",
    "@id": `${business.siteUrl}/#salon`,
    name: business.name,
    url: business.siteUrl,
    mainEntityOfPage: `${business.siteUrl}${meta.path}`,
    image: `${business.siteUrl}/assets/logo.png`,
    logo: `${business.siteUrl}/assets/logo.png`,
    email: business.email,
    telephone: business.phone.uri,
    description: `${business.name} is a personal nail studio in Fort Worth, Texas, located in ${business.locationName}, Studio 104.`,
    hasMap: links.directions,
    containedInPlace: {
      "@type": "Place",
      name: business.locationName,
    },
    address: {
      "@type": "PostalAddress",
      streetAddress: business.address.street,
      addressLocality: business.address.city,
      addressRegion: business.address.state,
      postalCode: business.address.postalCode,
      addressCountry: business.address.country,
    },
    openingHoursSpecification,
    sameAs: [business.social.facebook, business.social.instagram],
  };
  if (specialOpeningHoursSpecification.length) salon.specialOpeningHoursSpecification = specialOpeningHoursSpecification;
  return JSON.stringify(salon).replace(/</g, "\\u003c");
}

function header(active) {
  const nav = [
    ["home", "/", "Home"],
    ["services", "/services/", "Services"],
    ["gallery", "/gallery/", "Gallery"],
    ["visit", "/visit/", "Visit"],
  ];
  return `
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header" data-header>
      <div class="header-inner shell">
        <a class="brand" href="/" aria-label="${business.name} home">
          <img src="/assets/logo.png" width="1024" height="1024" alt="${business.name}" />
        </a>
        <button class="menu-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="site-nav" data-menu-toggle>
          <span></span><span></span><span></span>
        </button>
        <nav class="site-nav" id="site-nav" aria-label="Primary navigation" data-nav>
          <div class="nav-links">
            ${nav.map(([key, href, label]) => `<a href="${href}"${active === key ? ' aria-current="page"' : ""}>${label}</a>`).join("")}
          </div>
          <a class="button button-small button-light" href="${links.booking}">${icon("calendar")} Book Appointment</a>
        </nav>
      </div>
    </header>`;
}

function mobileActions() {
  return `<aside class="mobile-actions" aria-label="Quick booking actions">
    <a class="mobile-action-primary" href="${links.booking}">${icon("calendar")}<span>Book Appointment</span></a>
    <a class="mobile-action-secondary" ${smsAttrs("sameDay")} aria-label="Text about immediate availability">${icon("message")}<span>Text</span></a>
    <a class="mobile-action-secondary" href="${links.call}" aria-label="Call to book">${icon("phone")}<span>Call</span></a>
  </aside>`;
}

function hoursList(compact = false) {
  const rows = getRegularHoursRows(businessHours, { groupConsecutive: compact });
  return `<dl class="hours-list${compact ? " hours-list-compact" : ""}"${compact ? "" : " data-hours-list"}>${rows.map((entry) => `<div${compact ? "" : ` data-hours-day="${entry.day}"`}><dt>${entry.label}</dt><dd>${formatPeriods(entry.periods)}</dd></div>`).join("")}</dl>`;
}

function footer() {
  return `<footer class="site-footer">
    <div class="shell footer-grid">
      <div class="footer-brand">
        <img src="/assets/logo.png" width="1024" height="1024" alt="${business.name}" loading="lazy" />
        <p>Thoughtful care and creative finishes in a small, welcoming nail studio.</p>
        <div class="social-links">
          <a href="${business.social.instagram}" ${externalAttrs} aria-label="${business.name} on Instagram">${icon("instagram")}<span>Instagram</span></a>
          <a href="${business.social.facebook}" ${externalAttrs} aria-label="${business.name} on Facebook">${icon("facebook")}<span>Facebook</span></a>
        </div>
      </div>
      <div>
        <p class="footer-label">Explore</p>
        <nav class="footer-nav" aria-label="Footer navigation">
          <a href="/services/">Services & prices</a>
          <a href="/gallery/">Our work</a>
          <a href="/visit/">Hours & location</a>
          <a href="${links.booking}">Book appointment</a>
          <a ${smsAttrs()}>Text to book</a>
        </nav>
      </div>
      <div>
        <p class="footer-label">Visit</p>
        <address>
          <a href="${links.directions}" ${externalAttrs}>Located in<br /><strong>${business.locationName}</strong><br />${business.address.street}<br />${business.address.city}, ${business.address.state} ${business.address.postalCode}</a>
        </address>
        <div class="footer-hours">${hoursList(true)}</div>
        <a class="footer-contact" href="${links.call}">${business.phone.display}</a>
        <a class="footer-contact footer-email" href="${links.email}">${business.email}</a>
      </div>
    </div>
    <div class="shell footer-bottom"><p>© <span data-year></span> ${business.name}</p><nav class="footer-legal" aria-label="Legal"><a href="/privacy/">Privacy Policy</a><a href="/sms-terms/">SMS Terms</a></nav></div>
  </footer>`;
}

function ctaBanner({ eyebrow = "Your next set starts here", title = "Ready for a little time to yourself?", text = "Book online for the quickest path to an appointment. If your preferred time is unavailable, join the waitlist on Square." } = {}) {
  return `<section class="cta-banner section" aria-labelledby="cta-title">
    <div class="shell cta-inner">
      <div><p class="eyebrow">${eyebrow}</p><h2 id="cta-title">${title}</h2><p>${text}</p></div>
      <div class="button-row">
        <a class="button button-light cta-book" href="${links.booking}">${icon("calendar")} Book Appointment</a>
        <a class="button button-outline-light" ${smsAttrs()}>${icon("message")} Text to Book</a>
        <a class="button button-tertiary-light" href="${links.call}">${icon("phone")} Call to Book</a>
      </div>
    </div>
  </section>`;
}

function layout(page, body, options = {}) {
  const meta = pageMeta[page];
  const bodyClass = options.bodyClass ? ` class="${options.bodyClass}"` : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${meta.title}</title>
  <meta name="description" content="${meta.description}" />
  <link rel="canonical" href="${business.siteUrl}${meta.path}" />
  <meta name="theme-color" content="#241c1a" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${business.name}" />
  <meta property="og:title" content="${meta.title}" />
  <meta property="og:description" content="${meta.description}" />
  <meta property="og:url" content="${business.siteUrl}${meta.path}" />
  <meta property="og:image" content="${business.siteUrl}/assets/logo.png" />
  <meta property="og:image:width" content="1024" />
  <meta property="og:image:height" content="1024" />
  <meta property="og:image:alt" content="${business.name} logo" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="icon" href="/favicon.ico" type="image/x-icon" sizes="16x16 32x32 48x48" />
  <link rel="icon" href="/favicon-48x48.png" type="image/png" sizes="48x48" />
  <link rel="icon" href="/favicon-192x192.png" type="image/png" sizes="192x192" />
  <link rel="icon" href="/favicon-512x512.png" type="image/png" sizes="512x512" />
  <link rel="apple-touch-icon" href="/favicon-192x192.png" sizes="192x192" />
  <link rel="stylesheet" href="/assets/styles.css" />
  <script type="application/ld+json">${structuredData(meta)}</script>
  ${page === "home" ? `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${business.siteUrl}/#website`,
    name: business.name,
    url: `${business.siteUrl}/`,
    publisher: { "@id": `${business.siteUrl}/#salon` },
  }).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body${bodyClass}>
  ${header(page)}
  <main id="main">${body}</main>
  ${footer()}
  ${mobileActions()}
  <script type="module" src="/assets/app.js"></script>
</body>
</html>`;
}

function popularServiceCards() {
  return popularServices.map((service) => `<article class="popular-card">
    <p class="popular-category">${service.category}</p>
    <div class="popular-title"><h3>${service.name}</h3><p class="price">${service.price}</p></div>
    ${service.suffix ? `<p class="price-suffix">${service.suffix}</p>` : ""}
    <p>${service.detail}</p>
  </article>`).join("");
}

function reviewCards() {
  return reviews.map((review) => `<figure class="review-card"><blockquote>“${review.quote}”</blockquote><figcaption>${review.author}</figcaption></figure>`).join("");
}

const managedPortfolio = () => process.env.PHOTO_LEGACY_CUTOVER === "true";

function photoFallback({ onHome = false } = {}) {
  return `<div class="studio-photo-empty" data-studio-empty>
    <p>Bring a look you love, or let us help you choose a style.</p>
    <div class="gallery-actions">${onHome ? "" : instagramLink("See more of our work on Instagram")}
      <a class="text-link" href="${links.booking}">Book an appointment ${icon("arrow")}</a></div>
  </div>`;
}

export function homePage({ managed = managedPortfolio() } = {}) {
  const galleryMarkup = managed ? "" : homeGallery.map((image, index) => `<a class="home-gallery-item home-gallery-item-${index + 1}" href="/gallery/" aria-label="View the full nail gallery">
    <img src="/assets/gallery/${image.file}" width="${image.width}" height="${image.height}" alt="${image.alt}" loading="lazy" decoding="async" />
  </a>`).join("");

  const body = `
    <section class="hero">
      <div class="shell hero-grid">
        <div class="hero-copy">
          <p class="eyebrow">Personal nail studio · Fort Worth, Texas</p>
          <h1>A little escape.<br /><em>A beautiful finish.</em></h1>
          <p class="hero-lede">From polished classics to bold nail art, enjoy thoughtful care in a relaxed, personal studio setting.</p>
          <div class="hero-status-row">${todayHoursStatus()}${sameDayStatus()}</div>
          <p class="hero-booking-note">Same-day times are often available—book yours online, or join the Square waitlist if needed. Want to come in right away? Text us to check the soonest opening. Please confirm your appointment before arriving.</p>
          <div class="button-row hero-actions">
            <a class="button button-primary hero-book" href="${links.booking}">${icon("calendar")} Book Appointment</a>
            <a class="button button-small button-secondary" ${smsAttrs("sameDay")}>${icon("message")} Text for Now</a>
            <a class="button button-small button-secondary" href="${links.call}">${icon("phone")} Call to Book</a>
          </div>
          <a class="hero-location" href="${links.directions}" ${externalAttrs}>${icon("map")}<span>Located in ${business.locationName}<br />Studio 104 · Fort Worth, TX</span></a>
        </div>
      </div>
    </section>

    <section class="trust-strip" aria-label="Salon services"><div class="shell"><p>Manicures</p><span>✦</span><p>Pedicures</p><span>✦</span><p>Builder Gel</p><span>✦</span><p>Dip & Acrylic</p><span>✦</span><p>Nail Art</p></div></section>

    <section class="section work-preview" aria-labelledby="work-title">
      <div class="shell">
        <div class="section-heading split-heading">
          <div><p class="eyebrow">Fresh from the salon</p><h2 id="work-title">Find your next look.</h2></div>
          <div><p>Color, shape, texture, or something completely your own—bring the inspiration and we’ll make it wearable.</p><div class="gallery-actions"><a class="text-link" href="/gallery/">Explore the gallery ${icon("arrow")}</a>${instagramLink("See more on Instagram")}</div></div>
        </div>
        <div data-studio-portfolio>
          <div class="home-gallery" data-studio-home${managed ? ' data-managed-photos hidden' : ""}>${galleryMarkup}</div>
          ${managed ? photoFallback({ onHome: true }) : ""}
        </div>
      </div>
    </section>

    <section class="section popular-services" aria-labelledby="popular-title">
      <div class="shell">
        <div class="section-heading centered-heading"><p class="eyebrow">A good place to start</p><h2 id="popular-title">Salon favorites, priced clearly.</h2><p>Explore a few popular choices, then see the complete service menu for every option and add-on.</p></div>
        <div class="popular-grid">${popularServiceCards()}</div>
        <div class="centered-action"><a class="button button-secondary" href="/services/">View all services & prices ${icon("arrow")}</a></div>
      </div>
    </section>

    <section class="section reviews-section" aria-labelledby="reviews-title">
      <div class="shell">
        <div class="section-heading split-heading"><div><p class="eyebrow">Kind words</p><h2 id="reviews-title">What guests remember.</h2></div><p>Real comments shared by ${business.name} customers.</p></div>
        <div class="review-grid">${reviewCards()}</div>
      </div>
    </section>

    <section class="section visit-preview" aria-labelledby="visit-title">
      <div class="shell visit-card">
        <div class="visit-details">
          <p class="eyebrow">Come see us</p><h2 id="visit-title">Your chair is waiting.</h2>
          <p>Our small nail studio is located in ${business.locationName}. Look for Studio 104.</p>
          <a class="address-link" href="${links.directions}" ${externalAttrs}>${icon("map")}<span>${business.address.street}<br />${business.address.city}, ${business.address.state} ${business.address.postalCode}</span></a>
          ${hoursList(true)}
          <div class="button-row"><a class="button button-primary" href="${links.directions}" ${externalAttrs}>Get directions ${icon("arrow")}</a><a class="button button-quiet" href="${links.call}">${icon("phone")} Call</a></div>
        </div>
      </div>
    </section>
    ${ctaBanner()}`;
  return layout("home", body);
}

function serviceItem(service, headingTag) {
  return `<article class="service-item">
    <div class="service-name-row"><${headingTag}>${service.name}</${headingTag}><p class="price">${service.price}</p></div>
    ${service.description ? `<p class="service-description">${service.description}</p>` : ""}
    ${service.notes?.length ? `<ul class="service-notes" aria-label="Upgrades">${service.notes.map((note) => `<li>${note}</li>`).join("")}</ul>` : ""}
  </article>`;
}

const studioPhotoCategories = {
  pedicures: "pedicure",
  "manicures-builder-gel": "manicure builder-gel",
  "dip-acrylic": "dip acrylic",
  "nail-art-add-ons": "nail-art",
};

function serviceCategory(category) {
  const groups = category.groups ?? [{ title: null, services: category.services }];
  return `<section class="service-category" id="${category.id}" aria-labelledby="${category.id}-title">
    <div class="category-heading">
      <div><p class="eyebrow">${category.eyebrow}</p><h2 id="${category.id}-title">${category.title}</h2><p>${category.intro}</p></div>
    </div>
    <div class="service-groups">
      ${groups.map((group) => `<div class="service-group">${group.title ? `<div class="service-group-heading"><h3>${group.title}</h3>${group.description ? `<p>${group.description}</p>` : ""}</div>` : ""}<div class="service-list">${group.services.map((service) => serviceItem(service, group.title ? "h4" : "h3")).join("")}</div></div>`).join("")}
    </div>
    ${studioPhotoCategories[category.id] ? `<figure class="studio-service-photo" data-studio-service="${studioPhotoCategories[category.id]}" hidden></figure>` : ""}
  </section>`;
}

export function servicesPage() {
  const body = `
    <section class="page-hero service-page-hero">
      <div class="shell page-hero-grid">
        <div><p class="eyebrow">Services & prices</p><h1>Choose your kind of <em>care.</em></h1><p>Browse the complete menu—from quick polish changes to spa pedicures and custom enhancements. Prices marked “+” may vary by length or design.</p></div>
      </div>
    </section>
    <nav class="category-nav" aria-label="Service categories"><div class="shell category-nav-scroll">${serviceCategories.map((category) => `<a href="#${category.id}">${category.navLabel}</a>`).join("")}</div></nav>
    <div class="shell service-menu">${serviceCategories.map(serviceCategory).join("")}</div>
    <section class="section policy-section" id="policies" aria-labelledby="policy-title"><div class="shell policy-grid"><div><p class="eyebrow">Before your visit</p><h2 id="policy-title">Salon policies</h2><p>These guidelines help the team keep appointments comfortable, fair, and on time.</p></div><ol>${policies.map((policy) => `<li>${policy}</li>`).join("")}</ol></div></section>
    ${ctaBanner({ eyebrow: "Found your service?", title: "Let’s get it on the calendar.", text: "Book online or join the Square waitlist if your preferred time is unavailable. Text or call for booking help or design questions." })}`;
  return layout("services", body, { bodyClass: "services-page" });
}

export function galleryPage({ managed = managedPortfolio() } = {}) {
  const gallery = managed ? "" : galleryImages.map((image, index) => `<button class="gallery-tile gallery-tile-${(index % 7) + 1}" type="button" data-lightbox-trigger data-src="/assets/gallery/${image.file}" data-alt="${image.alt}" aria-label="Enlarge: ${image.alt}">
    <img src="/assets/gallery/${image.file}" width="${image.width}" height="${image.height}" alt="${image.alt}" loading="${index < 4 ? "eager" : "lazy"}" ${index < 2 ? 'fetchpriority="high"' : ""} />
  </button>`).join("");
  const body = `
    <section class="page-hero gallery-page-hero"><div class="shell gallery-hero-inner"><div><p class="eyebrow">Our work</p><h1>Details worth a <em>closer look.</em></h1></div><div class="gallery-hero-copy"><p>From understated French tips to bright color and dimensional art, browse real sets from the ${business.name} gallery.</p>${instagramLink("See more of our work on Instagram", { light: true })}</div></div></section>
    <section class="gallery-section section" aria-label="Nail art gallery"><div class="shell" data-studio-portfolio>
      <div class="gallery-grid" data-studio-gallery${managed ? ' data-managed-photos hidden' : ""}>${gallery}</div>
      ${managed ? photoFallback() : ""}
    </div></section>
    <dialog class="lightbox" data-lightbox aria-label="Enlarged gallery image"><button type="button" class="lightbox-close" data-lightbox-close aria-label="Close enlarged image">${icon("close")}</button><button type="button" class="lightbox-nav lightbox-prev" data-lightbox-prev aria-label="Previous image">‹</button><figure><img src="" alt="" data-lightbox-image /><figcaption data-lightbox-caption></figcaption></figure><button type="button" class="lightbox-nav lightbox-next" data-lightbox-next aria-label="Next image">›</button></dialog>
    ${ctaBanner({ eyebrow: "Have a reference photo?", title: "Bring the idea. We’ll talk through the details.", text: "Book online, then text the salon if you’d like to share a look or discuss the details." })}`;
  return layout("gallery", body, { bodyClass: "gallery-page" });
}

export function visitPage() {
  const body = `
    <section class="page-hero visit-page-hero"><div class="shell page-hero-grid"><div class="visit-hero-copy"><p class="eyebrow">Visit ${business.name}</p><h1>Come in, settle down, <em>leave polished.</em></h1><p class="visit-intro">Utopian Nails is a small, welcoming nail studio located in ${business.locationName}. Enter the salon suites and look for Studio 104.</p>${sameDayStatus("visit-same-day")}<p class="visit-booking-note">Same-day times are often available to book online. If you want to come in right away, text us to check the soonest opening. Please confirm your appointment before arriving.</p><div class="visit-mobile-essentials"><a class="visit-mobile-address" href="${links.directions}" ${externalAttrs}>${icon("map")}<span>Located in<br /><strong>${business.locationName}</strong><br />${business.address.street}<br />${business.address.city}, ${business.address.state} ${business.address.postalCode}</span></a>${todayHoursStatus({ className: "visit-today-hours" })}<a class="button button-light" href="${links.directions}" ${externalAttrs}>Get directions ${icon("arrow")}</a></div><div class="button-row visit-desktop-actions"><a class="button button-primary" href="${links.booking}">${icon("calendar")} Book Appointment</a><a class="button button-secondary" ${smsAttrs("sameDay")}>${icon("message")} Text for Now</a><a class="button button-tertiary-light" href="${links.call}">${icon("phone")} Call</a></div></div></div></section>
    <section class="section contact-section" aria-label="Visit details"><div class="shell contact-grid">
      <div class="contact-card contact-card-location"><p class="eyebrow">Located in</p><h2 id="contact-title">${business.locationName}</h2><address>${business.address.street}<br />${business.address.city}, ${business.address.state} ${business.address.postalCode}</address><a class="text-link" href="${links.directions}" ${externalAttrs}>Open Utopian Nails in Google Maps ${icon("arrow")}</a></div>
      <div class="contact-card contact-card-hours" id="hours"><p class="eyebrow">Weekly hours</p>${hoursList()}${specialHoursNotices()}</div>
      <div class="contact-card"><p class="eyebrow">Get in touch</p><div class="contact-links"><a href="${links.booking}">${icon("calendar")}<span><small>Preferred booking method</small>Book appointment online</span></a><a ${smsAttrs()}>${icon("message")}<span><small>Booking help by text</small>${business.smsPhone.display}</span></a><a href="${links.call}">${icon("phone")}<span><small>Call the salon</small>${business.phone.display}</span></a><a href="${links.email}">${icon("mail")}<span><small>Email</small>${business.email}</span></a></div></div>
    </div></section>
    <section class="section booking-choice" aria-labelledby="booking-choice-title"><div class="shell"><div class="section-heading centered-heading"><p class="eyebrow">Book your way</p><h2 id="booking-choice-title">Reserve your appointment online.</h2><p>Same-day times are often available on Square. If you want to come in right away, text us; calling is always an option too.</p></div><div class="booking-choice-grid"><a class="booking-choice-primary" href="${links.booking}">${icon("calendar")}<span><strong>Book Appointment</strong><small>Choose a time or join the Square waitlist</small></span>${icon("arrow")}</a><a ${smsAttrs("sameDay")}>${icon("message")}<span><strong>Text for now</strong><small>Ask about immediate availability</small></span>${icon("arrow")}</a><a href="${links.call}">${icon("phone")}<span><strong>Call the salon</strong><small>Speak directly with the studio</small></span>${icon("arrow")}</a></div></div></section>
    <section class="section social-section"><div class="shell social-card"><div><p class="eyebrow">Stay inspired</p><h2>Follow along for more nail ideas.</h2></div><div class="button-row"><a class="button button-secondary" href="${business.social.instagram}" ${externalAttrs}>${icon("instagram")} Instagram</a><a class="button button-secondary" href="${business.social.facebook}" ${externalAttrs}>${icon("facebook")} Facebook</a></div></div></section>`;
  return layout("visit", body, { bodyClass: "visit-page" });
}

export function smsOptInPage() {
  const config = JSON.stringify({
    enabled: smsProgram.enrollmentEnabled,
    apiUrl: smsProgram.apiUrl,
    screenshotAutoSubmit: smsProgram.screenshotAutoSubmit,
    defaultSource: smsProgram.defaultSource,
    formVersion: smsProgram.formVersion,
    privacyVersion: smsProgram.privacyVersion,
    termsVersion: smsProgram.termsVersion,
  }).replace(/</g, "\\u003c");
  const disabled = smsProgram.enrollmentEnabled ? "" : " disabled";
  const body = `
    <section class="sms-section" aria-labelledby="sms-title">
      <div class="shell sms-shell">
        <div class="sms-intro">
          <p class="eyebrow">Text updates from ${business.name}</p>
          <h1 id="sms-title">Choose the texts you want.</h1>
          <p>Enter your mobile number and select either or both message categories. Each choice is optional and can be changed later.</p>
        </div>
        <div class="sms-card">
          ${smsProgram.enrollmentEnabled ? "" : `<div class="sms-launch-notice" role="status"><strong>Text sign-up is coming soon.</strong><span>Enrollment will open after our messaging program is approved and confirmation texts are ready.</span></div>`}
          <form data-sms-form novalidate>
            <div class="form-field">
              <label for="mobile-phone">Mobile phone number</label>
              <input id="mobile-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(817) 555-0123" required aria-describedby="phone-hint phone-error"${disabled} />
              <p class="field-hint" id="phone-hint">US mobile numbers only.</p>
              <p class="field-error" id="phone-error" data-phone-error aria-live="polite"></p>
            </div>
            <fieldset class="consent-fieldset"${disabled}>
              <legend>What would you like to receive?</legend>
              <label class="consent-option">
                <input type="checkbox" name="informational" value="true" />
                <span><strong>Informational SMS</strong><span>${smsConsent.informational}</span></span>
              </label>
              <label class="consent-option">
                <input type="checkbox" name="marketing" value="true" />
                <span><strong>Marketing SMS</strong><span>${smsConsent.marketing}</span></span>
              </label>
              <p class="field-error" data-consent-error aria-live="polite"></p>
            </fieldset>
            <div class="sms-disclosure">
              <p><strong>Consent is not a condition of purchase.</strong> Message frequency varies. Message and data rates may apply. Reply STOP to unsubscribe or HELP for assistance.</p>
              <p>By selecting a category and submitting, you confirm that you are authorized to enroll this mobile number and agree to our <a href="/sms-terms/">SMS Terms</a> and acknowledge our <a href="/privacy/">Privacy Policy</a>.</p>
            </div>
            <input type="hidden" name="source" value="${smsProgram.defaultSource}" data-sms-source />
            <button class="button button-primary sms-submit" type="submit"${disabled}>Yes, sign me up</button>
            <div class="form-status" data-form-status aria-live="polite" tabindex="-1"></div>
          </form>
        </div>
      </div>
    </section>
    <script type="application/json" id="sms-config">${config}</script>`;
  return layout("smsOptIn", body, { bodyClass: "sms-page" });
}

export function privacyPage() {
  const body = `
    <section class="legal-hero"><div class="shell"><p class="eyebrow">Legal</p><h1>Privacy Policy</h1><p>Effective November 29, 2026</p></div></section>
    <article class="legal-content shell">
      <p>This Privacy Policy explains how ${business.name}, a nail salon located at ${business.address.formatted}, collects and uses information through ${business.siteUrl.replace("https://", "")} and its customer messaging program.</p>
      <h2>Information we collect</h2>
      <p>The public website can be browsed without creating an account. If you use the SMS sign-up form, we collect only the mobile phone number you provide, your separate informational and marketing consent choices, the sign-up source, the date and time, and the versions of the form, consent language, Privacy Policy, and SMS Terms shown to you. Our hosting and security providers may also process standard technical information such as an IP address, browser details, and request logs.</p>
      <p>Booking is provided through Square Appointments. If you choose to book, call, text, email, use maps, or visit a social network, that service handles information under its own privacy practices.</p>
      <h2>How we use information</h2>
      <p>We use SMS enrollment information to document and honor your choices, send the message categories you requested, respond to customer-service questions, administer opt-outs and help requests, prevent abuse, and meet legal and carrier requirements. We may use appointment information available through our scheduling provider to send requested appointment-related messages.</p>
      <h2>How we share information</h2>
      <p><strong>Mobile information and SMS opt-in data and consent are not shared with third parties or affiliates for marketing or promotional purposes.</strong></p>
      <p>We may disclose information to service providers that process it only for us, such as our website and API host, Twilio for text delivery and compliance, Square for appointment scheduling, and telecommunications carriers. We may also disclose information when required by law, to protect rights or safety, or in connection with a business transfer subject to this Policy. We do not sell SMS consent.</p>
      <h2>Retention and security</h2>
      <p>We retain consent records while you participate in the program and afterward as reasonably needed to document consent, honor suppression requests, resolve disputes, and meet legal or carrier obligations. We use reasonable administrative and technical safeguards, but no internet transmission or storage system is guaranteed to be completely secure.</p>
      <h2>Your choices</h2>
      <p>You can stop text messages at any time by replying STOP. Reply HELP for assistance. You may also contact us to ask about, correct, or request deletion of information, subject to records we must retain for legal, security, fraud-prevention, or opt-out purposes.</p>
      <h2>Children and changes</h2>
      <p>Our website and messaging program are not directed to children under 13. We may update this Policy and will post the revised effective date on this page.</p>
      <h2>Contact us</h2>
      <address>${business.name}<br />${business.address.street}<br />${business.address.city}, ${business.address.state} ${business.address.postalCode}<br /><a href="${links.email}">${business.email}</a><br /><a href="${links.call}">${business.phone.display}</a></address>
    </article>`;
  return layout("privacy", body, { bodyClass: "legal-page" });
}

export function smsTermsPage() {
  const body = `
    <section class="legal-hero"><div class="shell"><p class="eyebrow">Legal</p><h1>SMS Terms &amp; Conditions</h1><p>Effective November 29, 2026</p></div></section>
    <article class="legal-content shell">
      <p>These terms apply to recurring text-message programs offered by ${business.name}. Participation is optional, and consent to receive messages is not a condition of purchase.</p>
      <h2>Program description</h2>
      <p>If you select Informational SMS, you agree to receive recurring appointment confirmations, appointment reminders, scheduling changes, and customer-service inquiry messages. If you separately select Marketing SMS, you agree to receive recurring special offers, last-minute appointment openings, rebooking invitations, customer reactivation messages, referral promotions, and post-visit review requests. You receive only the categories you select.</p>
      <h2>Message frequency and charges</h2>
      <p>Message frequency varies based on your appointments, requests, and available offers. Message and data rates may apply according to your wireless plan. ${business.name} does not charge a separate fee for the SMS program.</p>
      <h2>Opting out</h2>
      <p>Reply <strong>STOP</strong> to any program message to unsubscribe. You may receive one final message confirming the opt-out. After that, no further messages will be sent unless you enroll again with fresh consent. Other recognized opt-out keywords may also be honored.</p>
      <h2>Help and support</h2>
      <p>Reply <strong>HELP</strong> for help. You may also contact ${business.name} at <a href="${links.call}">${business.phone.display}</a> or <a href="${links.email}">${business.email}</a>.</p>
      <h2>Delivery and carrier liability</h2>
      <p>Message delivery is subject to effective transmission by your wireless carrier and is not guaranteed. Wireless carriers are not liable for delayed or undelivered messages. The program may not be available on all devices, carriers, or service areas.</p>
      <h2>Your responsibilities</h2>
      <p>You confirm that you are the subscriber or customary user of the mobile number you enroll and are authorized to agree to these terms. Tell us promptly if your number changes. Do not enroll a number belonging to someone else.</p>
      <h2>Privacy and changes</h2>
      <p>Our <a href="/privacy/">Privacy Policy</a> explains how we handle information. Mobile information and SMS opt-in data and consent are not shared with third parties or affiliates for marketing or promotional purposes. We may change or discontinue the program or update these terms; material changes will be posted here with a revised effective date.</p>
      <h2>Contact</h2>
      <address>${business.name}<br />${business.address.street}<br />${business.address.city}, ${business.address.state} ${business.address.postalCode}<br /><a href="${links.email}">${business.email}</a><br /><a href="${links.call}">${business.phone.display}</a></address>
    </article>`;
  return layout("smsTerms", body, { bodyClass: "legal-page" });
}
