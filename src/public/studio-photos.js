const labels = {
  manicure: "Manicure",
  pedicure: "Pedicure",
  "builder-gel": "Builder gel nails",
  dip: "Dip powder nails",
  acrylic: "Acrylic nails",
  "nail-art": "Custom nail art",
  other: "Nail work",
};
const DAY = 86_400_000;
const MAX_GALLERY_PHOTOS = 24;

export function readStudioPhotos(payload, now = Date.now()) {
  if (!Array.isArray(payload?.photos)) return [];
  const found = new Set();
  const photos = [];
  for (const photo of payload.photos.slice(0, 96)) {
    if (!photo || typeof photo.id !== "string" || !/^[a-z0-9][a-z0-9-]{7,79}$/.test(photo.id)
      || found.has(photo.id) || !Object.hasOwn(labels, photo.category)) continue;
    const { id, category, width, height, small, large } = photo;
    if (small !== `/studio-photos/${id}/small.jpg` || large !== `/studio-photos/${id}/large.jpg`) continue;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 1440 || height > 1440) continue;
    const timestamp = typeof photo.createdAt === "string" ? Date.parse(photo.createdAt) : NaN;
    if (!Number.isFinite(timestamp) || timestamp > now + DAY) continue;
    found.add(id);
    const alt = (typeof photo.alt === "string" ? photo.alt.trim().slice(0, 150) : "") || `${labels[category]} by Utopian Nails`;
    photos.push({ id, category, width, height, alt, small, large, timestamp, featured: photo.featured === true });
  }
  return photos.sort((a, b) => b.timestamp - a.timestamp || a.id.localeCompare(b.id)).slice(0, MAX_GALLERY_PHOTOS);
}

export function chooseHomePhotos(photos, now = Date.now()) {
  const fresh = photos.filter(({ timestamp }) => now - timestamp <= 90 * DAY);
  const ranked = [...fresh].sort((a, b) => Number(b.featured) - Number(a.featured) || b.timestamp - a.timestamp);
  const seen = new Set();
  const first = [];
  const rest = [];
  for (const photo of ranked) {
    if (photo.category === "other" || seen.has(photo.category)) rest.push(photo);
    else {
      first.push(photo);
      seen.add(photo.category);
    }
  }
  const selected = [...first, ...rest].slice(0, 6);
  // The first mosaic slot is twice as tall as its neighbors. Prefer a portrait
  // there if the newest choice is landscape, without losing that newer photo.
  if (selected[0]?.width > selected[0]?.height) {
    const portrait = selected.findIndex((photo) => photo.height >= photo.width);
    if (portrait > 0) selected.unshift(...selected.splice(portrait, 1));
  }
  return selected;
}

function deferWhileInteracting(container, dialog, update) {
  const isBusy = () => container.contains(document.activeElement) || dialog?.open;
  if (!isBusy()) return update();
  const resume = () => {
    if (isBusy()) return;
    container.removeEventListener("focusout", afterFocus);
    dialog?.removeEventListener("close", afterFocus);
    update();
  };
  const afterFocus = () => setTimeout(resume, 0);
  container.addEventListener("focusout", afterFocus);
  dialog?.addEventListener("close", afterFocus);
}

function setImage(image, photo, { sizes } = {}) {
  image.width = photo.width;
  image.height = photo.height;
  image.alt = photo.alt;
  image.loading = "lazy";
  image.decoding = "async";
  image.removeAttribute("fetchpriority");
  image.src = photo.small;
  const smallWidth = Math.max(1, Math.round(photo.width * Math.min(1, 480 / Math.max(photo.width, photo.height))));
  if (sizes && smallWidth < photo.width) {
    image.sizes = sizes;
    image.srcset = `${photo.small} ${smallWidth}w, ${photo.large} ${photo.width}w`;
  }
}

function replaceHome(home, photos) {
  const images = [...home.querySelectorAll("img")];
  photos.forEach((photo, index) => {
    const fallback = images[index];
    if (!fallback) return;
    const image = fallback.cloneNode(false);
    image.removeAttribute("src");
    image.addEventListener("error", () => { image.replaceWith(fallback); }, { once: true });
    setImage(image, photo, index === 0 ? { sizes: "(max-width: 760px) 50vw, 36vw" } : {});
    fallback.replaceWith(image);
  });
}

function makeTile(photo, index) {
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = `gallery-tile gallery-tile-${(index % 7) + 1}`;
  tile.dataset.lightboxTrigger = "";
  tile.dataset.src = photo.large;
  tile.dataset.alt = photo.alt;
  tile.setAttribute("aria-label", `Enlarge: ${photo.alt}`);
  const image = document.createElement("img");
  setImage(image, photo, index % 7 === 2 ? { sizes: "(max-width: 760px) 50vw, 48vw" } : {});
  tile.append(image);
  return { tile, image };
}

function updateGallery(gallery, photos) {
  const originals = [...gallery.querySelectorAll("[data-lightbox-trigger]")];
  const tiles = photos.map((photo, index) => {
    const { tile, image } = makeTile(photo, index);
    image.addEventListener("error", () => {
      if (document.activeElement === tile || document.querySelector("[data-lightbox]")?.open) {
        // Never remove a focused control or change the open dialog's navigation set.
        deferWhileInteracting(gallery, document.querySelector("[data-lightbox]"), () => restore());
      } else restore();
    }, { once: true });
    function restore() {
      if (originals[index]) tile.replaceWith(originals[index]);
      else tile.remove();
    }
    return tile;
  });
  gallery.replaceChildren(...tiles, ...originals.slice(tiles.length));
}

function putServicePhoto(figure, photos) {
  const categories = figure.dataset.studioService.split(" ");
  const photo = photos.find((item) => categories.includes(item.category));
  if (!photo) return;
  const image = document.createElement("img");
  setImage(image, photo);
  const link = document.createElement("a");
  link.href = "/gallery/";
  link.setAttribute("aria-label", `View the gallery: ${photo.alt}`);
  link.append(image);
  const caption = document.createElement("figcaption");
  caption.textContent = "From our studio";
  image.addEventListener("error", () => {
    if (!figure.contains(document.activeElement)) figure.hidden = true;
  }, { once: true });
  figure.append(link, caption);
  figure.hidden = false;
}

export async function hydrateStudioPhotos() {
  const home = document.querySelector("[data-studio-home]");
  const gallery = document.querySelector("[data-studio-gallery]");
  const services = [...document.querySelectorAll("[data-studio-service]")];
  if (!home && !gallery && !services.length) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch("/api/studio-photos", {
      headers: { Accept: "application/json" }, credentials: "omit", signal: controller.signal,
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return;
    const photos = readStudioPhotos(await response.json());
    if (!photos.length) return;
    if (home) deferWhileInteracting(home, null, () => replaceHome(home, chooseHomePhotos(photos)));
    if (gallery) deferWhileInteracting(gallery, document.querySelector("[data-lightbox]"), () => updateGallery(gallery, photos));
    services.forEach((figure) => putServicePhoto(figure, photos));
  } catch {
    // The build's curated photos and service information remain fully usable.
  } finally {
    clearTimeout(timer);
  }
}
