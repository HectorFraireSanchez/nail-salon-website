import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export async function buildPhotoStudio(root, dist, copy) {
  const dir = path.join(dist, "photo-studio");
  await mkdir(dir, { recursive: true });

  // Keep the decoder local and load it only when the browser cannot read HEIC itself.
  // The CSP bundle uses WebAssembly, without requiring 'unsafe-eval'.
  const heic = fileURLToPath(import.meta.resolve("heic-to/csp"));
  await Promise.all([
    copy(path.join(root, "photo-studio", "portal.css"), path.join(dir, "app.css")),
    copy(path.join(root, "photo-studio", "portal-client.mjs"), path.join(dir, "app.js")),
    copy(heic, path.join(dir, "heic.js")),
    copy(path.join(root, "node_modules", "heic-to", "LICENSE.md"), path.join(dir, "heic-LICENSE.txt")).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return copy(path.join(root, "node_modules", "heic-to", "LICENSE"), path.join(dir, "heic-LICENSE.txt"));
    }),
    writeFile(path.join(dir, "icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="38" fill="#633f53"/><g fill="none" stroke="#fff9f5" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M47 66h24l10-14h29l10 14h25v62H47z"/><circle cx="96" cy="96" r="17"/><path d="M119 50v-9m-4.5 4.5h9"/></g></svg>\n'),
    writeFile(path.join(dir, "manifest.webmanifest"), JSON.stringify({
      id: "/photo-studio/",
      name: "Utopian Nails Photo Studio",
      short_name: "Photo Studio",
      description: "Private photo publishing for Utopian Nails.",
      start_url: "/photo-studio/",
      scope: "/photo-studio/",
      display: "standalone",
      background_color: "#fff9f5",
      theme_color: "#633f53",
      icons: [{ src: "/photo-studio/icon.svg", sizes: "any", type: "image/svg+xml" }, { src: "/favicon-192x192.png", sizes: "192x192", type: "image/png" }, { src: "/favicon-512x512.png", sizes: "512x512", type: "image/png" }],
    }) + "\n"),
  ]);
}
