# KafeME-DB

ROM database, Apple App Store–style WebView storefront, and browser-based Admin Upload Portal for the **KafeME** J2ME emulator.

## Structure

- `catalog.json` — Store catalog metadata for all verified `240×320` (Portrait) and `320×240` (Landscape) J2ME games.
- `Roms/Portrait/*.jar` — Verified portrait (`240×320`) MIDP-2.0 ROM archives.
- `Roms/Landscape/*.jar` — Verified landscape (`320×240`) MIDP-2.0 ROM archives.
- `assets/icons/` — Game icons extracted from the `.jar` archives (or custom uploads).
- `assets/banners/` — Hero artwork used in the App Store **Today** carousel and detail sheets.
- `index.html`, `store.css`, `store.js` — The Apple App Store–inspired storefront supporting both **KafeME** (Material 3 Expressive) and **Liquid Glass** (iOS 26/27) themes and bottom navigation bars.
- `admin/` — Browser-based **Admin ROM Upload Portal** for uploading new `.jar` ROMs, auto-extracting `META-INF/MANIFEST.MF` + `icon.png` + SHA-256, editing metadata with a live App Store card preview, and publishing straight to GitHub.

## Enabling GitHub Pages

1. Go to **Settings → Pages** in `KafeME/KafeME-DB`.
2. Set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and save.
3. The live URLs become:
   - Store: `https://kafeme.github.io/KafeME-DB/`
   - Admin Portal: `https://kafeme.github.io/KafeME-DB/admin/`

> Note: The KafeME Android app bundles the lightweight storefront UI shell in `app/src/main/assets/store/` and always fetches the live `catalog.json`, icons, banners, and `.jar` ROMs directly from `https://raw.githubusercontent.com/KafeME/KafeME-DB/main/`, so newly uploaded games appear immediately inside the app.

## Deploying the Admin Portal on Netlify

A ready-to-use `netlify.toml` is included at the repository root configured with `publish = "admin"`, so your Netlify domain serves the Admin ROM Upload Portal directly at `/` with security headers enabled.

1. Sign in to [Netlify](https://app.netlify.com/) → **Add new site → Import an existing project** → select **`KafeME/KafeME-DB`**.
2. Leave the build settings at defaults (Netlify reads `netlify.toml` automatically: `publish = "admin"`, no build command needed).
3. Deploy — and optionally assign a custom domain or rename the `.netlify.app` subdomain under **Site configuration → Domain management**.
4. Update `ADMIN_PORTAL_URL` at the top of `store.js` (and sync it into `KafeME/app/src/main/assets/store/store.js`) with your live Netlify URL.

> When hosted on a standalone Netlify domain, the Admin Portal automatically loads `catalog.json` and artwork from `https://raw.githubusercontent.com/KafeME/KafeME-DB/main/` and updates **View Store** to open `https://kafeme.github.io/KafeME-DB/`.

## Uploading a New ROM (Admin Portal)

1. Open your Netlify Admin domain (or `admin/index.html` locally).
2. Enter a GitHub Personal Access Token with **`contents: write`** permission for `KafeME/KafeME-DB`.
3. Drag & drop the Portrait (`240×320`) and/or Landscape (`320×240`) `.jar` file(s). Metadata and icons are extracted automatically in the browser.
4. Review the details and live Store preview, optionally upload a custom icon/banner/screenshots, and click **Publish to KafeME-DB**.
