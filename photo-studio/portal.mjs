export function portalHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Photo Studio">
  <meta name="theme-color" content="#f8f4ef">
  <title>Photo Studio | Utopian Nails</title>
  <link rel="manifest" href="/photo-studio/manifest.webmanifest" crossorigin="use-credentials">
  <link rel="apple-touch-icon" href="/favicon-192x192.png">
  <link rel="icon" href="/favicon-48x48.png">
  <link rel="stylesheet" href="/photo-studio/app.css">
  <script type="module" src="/photo-studio/app.js"></script>
</head>
<body>
  <a class="skip" href="#main">Skip to photos</a>
  <header class="mast"><span class="brand">Utopian Nails</span><a href="#library" class="jump">Photo library ↓</a></header>
  <main id="main">
    <div class="intro">
      <p class="eyebrow">Private team tool</p>
      <h1>Photo Studio</h1>
      <p>Pick your best nail photos and share them on the Utopian Nails website.</p>
    </div>
    <section class="panel upload" aria-labelledby="upload-heading">
      <h2 id="upload-heading">Add photos</h2>
      <p>Choose up to 10 recent photos of your work. We resize the photos and remove embedded location and camera information.</p>
      <form id="upload">
        <label class="picker" for="photos">Choose photos</label>
        <input id="photos" type="file" multiple accept="image/*,.heic,.heif" aria-describedby="picker-help">
        <small id="picker-help">On iPhone, choose Photo Library or Take Photo.</small>
        <ul id="queue" class="queue" aria-label="Selected photos" hidden></ul>
        <div id="publish-controls" hidden>
          <label class="check"><input id="consent" type="checkbox"> <span>These are our current studio photos, and I have permission to post them. No faces or private details are visible.</span></label>
          <button id="publish" class="primary" type="submit" disabled>Publish to website</button>
        </div>
      </form>
      <p id="upload-status" class="notice" role="status" aria-live="polite" aria-atomic="true"></p>
      <noscript>Enable JavaScript to add or manage photos.</noscript>
    </section>
    <section id="library" class="panel" aria-labelledby="library-heading">
      <div class="section-top">
        <div><h2 id="library-heading">Photo library</h2><p>Hide a photo to take it off the website without deleting it.</p></div>
        <button type="button" class="outline" id="refresh">Refresh</button>
      </div>
      <p id="library-status" class="notice" role="status" aria-live="polite" aria-atomic="true"></p>
      <ul id="library-list" class="library-list" aria-label="Studio photos"></ul>
      <button type="button" class="outline" id="more" hidden>Load older photos</button>
    </section>
    <details class="install">
      <summary>Add an icon to your iPhone</summary>
      <p>Open this page in Safari. Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</p>
    </details>
  </main>
</body>
</html>`;
}
