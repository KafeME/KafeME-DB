/* ==========================================================================
   KafeME Store Admin — Direct GitHub API Publisher & Pure-JS JAR Inspector
   Zero backend required: uploads JARs, extracted icons, banners, and updates
   catalog.json directly in KafeME/KafeME-DB via GitHub Contents API.
   ========================================================================== */

(() => {
  'use strict';

  const PLACEHOLDER_ICON =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="22" fill="#282c38"/><path d="M30 62l10-28h8l10 28h-7l-2-6H39l-2 6h-7zm11-12h6l-3-9-3 9z" fill="#6f7791"/></svg>');

  const PLACEHOLDER_BANNER =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e293b"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/></svg>');

  const state = {
    owner: 'KafeME',
    repo: 'KafeME-DB',
    branch: 'main',
    token: '',
    connected: false,
    catalog: {
      schemaVersion: 1,
      storeName: 'KafeME Store',
      repository: 'KafeME/KafeME-DB',
      branch: 'main',
      updatedAt: new Date().toISOString(),
      games: [],
    },
    catalogSha: null,
    editingId: null,
    portraitJar: null,   // { file, fileName, bytes, sha256, sizeBytes, version, midletClass, manifest, iconDataUrl, iconBytes }
    landscapeJar: null,
    customIcon: null,    // { fileName, bytes, dataUrl, ext }
    customBanner: null,  // { fileName, bytes, dataUrl, ext }
    existingIconUrl: '',
    existingBannerUrl: '',
    existingScreenshots: [],
    newScreenshots: [],  // [{ fileName, bytes, dataUrl, ext }]
  };

  const $ = (id) => document.getElementById(id);

  const dom = {};

  function cacheDom() {
    [
      'connPill', 'connLabel', 'themeToggleBtn', 'toggleAuthBtn', 'authBody',
      'ghOwner', 'ghRepo', 'ghBranch', 'ghToken', 'rememberToken',
      'connectBtn', 'disconnectBtn', 'editorHeading', 'cancelEditBtn',
      'dropPortrait', 'filePortrait', 'portraitStatus',
      'dropLandscape', 'fileLandscape', 'landscapeStatus',
      'iconPreviewImg', 'customIconFile', 'bannerPreviewImg', 'customBannerFile',
      'gameForm', 'fTitle', 'fId', 'fSubtitle', 'fVendor', 'fCategory',
      'fAgeRating', 'fRating', 'fYear', 'fRatingCount', 'fLanguage',
      'fAccent', 'fAccentHex', 'fDescription', 'fWhatsNew',
      'fFeatured', 'featuredFields', 'fFeaturedTag', 'fFeaturedHeadline',
      'screenshotsInput', 'shotsStrip', 'progressWrap', 'progressFill', 'progressText',
      'exportJsonBtn', 'publishBtn',
      'prevBanner', 'prevTag', 'prevHeadline', 'prevHeroIcon', 'prevTitle', 'prevSub',
      'prevRowIcon', 'prevRowTitle', 'prevRowSub', 'prevBadges',
      'manifestSummary', 'manifestDetails',
      'catalogCount', 'catalogTableBody', 'refreshCatalogBtn', 'adminToast',
    ].forEach((id) => { dom[id] = $(id); });
  }

  /* --------------------------------------------------------------------------
     Utilities: Toast, Base64, SHA-256, Slugs
     -------------------------------------------------------------------------- */
  let toastTimer = null;
  function showToast(msg) {
    dom.adminToast.textContent = msg;
    dom.adminToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.adminToast.classList.add('hidden'), 3200);
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function textToBase64(text) {
    return bytesToBase64(new TextEncoder().encode(text));
  }

  async function sha256Hex(uint8) {
    const hashBuf = await crypto.subtle.digest('SHA-256', uint8);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function slugify(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function formatBytes(bytes) {
    if (!bytes) return '—';
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  const STORE_WEB_URL = 'https://kafeme.github.io/KafeME-DB/';

  function isStandaloneAdminHost() {
    const h = location.hostname;
    const isLocal = h === 'localhost' || h === '127.0.0.1' || location.protocol === 'file:';
    const isInAdminSubpath = /\/admin(\/|$)/.test(location.pathname);
    return !isLocal && !isInAdminSubpath;
  }

  function rawAssetUrl(relPath) {
    if (!relPath) return '';
    if (/^https?:\/\//i.test(relPath) || relPath.startsWith('data:')) return relPath;
    if (state.connected || location.protocol === 'file:' || isStandaloneAdminHost()) {
      return `https://raw.githubusercontent.com/${state.owner}/${state.repo}/${state.branch}/${relPath.replace(/^\//, '')}`;
    }
    return `../${relPath.replace(/^\//, '')}`;
  }

  /* --------------------------------------------------------------------------
     Pure-JS ZIP + J2ME MANIFEST.MF + Icon Extractor
     Uses native DecompressionStream('deflate-raw') — zero external libraries.
     -------------------------------------------------------------------------- */
  async function extractZipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);

    // Find End of Central Directory record (0x06054b50)
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) throw new Error('Invalid JAR/ZIP archive (EOCD not found).');

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');
    const entries = new Map();

    let ptr = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);
      const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      entries.set(name, { name, method, compSize, localHeaderOffset });
      ptr += 46 + nameLen + extraLen + commentLen;
    }

    async function readEntry(entry) {
      const lh = entry.localHeaderOffset;
      const nameLen = view.getUint16(lh + 26, true);
      const extraLen = view.getUint16(lh + 28, true);
      const dataStart = lh + 30 + nameLen + extraLen;
      const rawSlice = bytes.subarray(dataStart, dataStart + entry.compSize);
      if (entry.method === 0) return rawSlice.slice();
      if (entry.method === 8) {
        if (typeof DecompressionStream !== 'function') {
          throw new Error('Browser lacks DecompressionStream support.');
        }
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([rawSlice]).stream().pipeThrough(ds);
        const buf = await new Response(stream).arrayBuffer();
        return new Uint8Array(buf);
      }
      throw new Error(`Unsupported ZIP compression method: ${entry.method}`);
    }

    return { entries, readEntry };
  }

  function parseManifest(text) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const unfolded = [];
    for (const line of lines) {
      if (line.startsWith(' ') && unfolded.length) {
        unfolded[unfolded.length - 1] += line.slice(1);
      } else {
        unfolded.push(line);
      }
    }
    const out = {};
    for (const line of unfolded) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
    return out;
  }

  async function inspectJarFile(file) {
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const sha256 = await sha256Hex(bytes);
    const { entries, readEntry } = await extractZipEntries(arrayBuffer);

    let mfEntry = entries.get('META-INF/MANIFEST.MF');
    if (!mfEntry) {
      for (const [k, v] of entries) {
        if (k.toLowerCase() === 'meta-inf/manifest.mf') { mfEntry = v; break; }
      }
    }

    let manifest = {};
    if (mfEntry) {
      const mfBytes = await readEntry(mfEntry);
      manifest = parseManifest(new TextDecoder('utf-8').decode(mfBytes));
    }

    const mid1 = (manifest['MIDlet-1'] || '').split(',').map((s) => s.trim());
    const iconCandidate = (manifest['MIDlet-Icon'] || mid1[1] || '/icon.png').replace(/^\/+/, '');
    let iconBytes = null;
    let iconDataUrl = '';
    for (const name of [iconCandidate, 'icon.png', 'i.png']) {
      if (!name) continue;
      let match = entries.get(name);
      if (!match) {
        for (const [k, v] of entries) {
          if (k.replace(/^\/+/, '').toLowerCase() === name.toLowerCase()) { match = v; break; }
        }
      }
      if (match) {
        try {
          iconBytes = await readEntry(match);
          iconDataUrl = `data:image/png;base64,${bytesToBase64(iconBytes)}`;
          break;
        } catch (_) {}
      }
    }

    return {
      file,
      fileName: file.name,
      bytes,
      sizeBytes: bytes.length,
      sha256,
      manifest,
      title: manifest['MIDlet-Name'] || mid1[0] || file.name.replace(/\.jar$/i, ''),
      vendor: manifest['MIDlet-Vendor'] || 'Unknown Studio',
      version: manifest['MIDlet-Version'] || '1.0',
      description: manifest['MIDlet-Description'] || '',
      midletClass: mid1[2] || 'MainMIDlet',
      iconBytes,
      iconDataUrl,
    };
  }

  /* --------------------------------------------------------------------------
     GitHub REST API Client
     -------------------------------------------------------------------------- */
  async function ghRequest(path, options = {}) {
    const url = `https://api.github.com${path}`;
    const headers = {
      Accept: 'application/vnd.github+json',
      ...(options.headers || {}),
    };
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        if (body.message) detail = `${body.message} (${res.status})`;
      } catch (_) {}
      throw new Error(detail);
    }
    return res.status === 204 ? null : res.json();
  }

  async function getFileShaIfExists(repoPath) {
    try {
      const data = await ghRequest(`/repos/${state.owner}/${state.repo}/contents/${repoPath}?ref=${encodeURIComponent(state.branch)}`);
      return data?.sha || null;
    } catch (_) {
      return null;
    }
  }

  async function putRepoFile(repoPath, base64Content, message) {
    const sha = await getFileShaIfExists(repoPath);
    const body = {
      message,
      content: base64Content,
      branch: state.branch,
    };
    if (sha) body.sha = sha;
    return ghRequest(`/repos/${state.owner}/${state.repo}/contents/${repoPath}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function deleteRepoFile(repoPath, message) {
    const sha = await getFileShaIfExists(repoPath);
    if (!sha) return;
    await ghRequest(`/repos/${state.owner}/${state.repo}/contents/${repoPath}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, sha, branch: state.branch }),
    });
  }

  async function loadCatalogFromRemoteOrLocal() {
    // 1. If connected with token, read directly from GitHub API for latest SHA
    if (state.token) {
      try {
        const data = await ghRequest(`/repos/${state.owner}/${state.repo}/contents/catalog.json?ref=${encodeURIComponent(state.branch)}`);
        state.catalogSha = data.sha;
        const decoded = new TextDecoder('utf-8').decode(
          Uint8Array.from(atob(data.content.replace(/\n/g, '')), (c) => c.charCodeAt(0))
        );
        state.catalog = JSON.parse(decoded);
        renderCatalogTable();
        return true;
      } catch (err) {
        if (!String(err.message).includes('404')) throw err;
      }
    }

    // 2. Fallback: local relative ../catalog.json (only when co-hosted) or raw.githubusercontent.com
    const rawUrl = `https://raw.githubusercontent.com/${state.owner}/${state.repo}/${state.branch}/catalog.json`;
    const urls = isStandaloneAdminHost() ? [rawUrl] : ['../catalog.json', rawUrl];
    for (const url of urls) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok) {
          state.catalog = await res.json();
          renderCatalogTable();
          return true;
        }
      } catch (_) {}
    }
    return false;
  }

  async function connectGitHub() {
    state.owner = dom.ghOwner.value.trim() || 'KafeME';
    state.repo = dom.ghRepo.value.trim() || 'KafeME-DB';
    state.branch = dom.ghBranch.value.trim() || 'main';
    state.token = dom.ghToken.value.trim();

    if (!state.token) {
      showToast('Enter a GitHub Personal Access Token to publish.');
      return;
    }

    try {
      dom.connectBtn.disabled = true;
      dom.connectBtn.textContent = 'Connecting…';
      const repoInfo = await ghRequest(`/repos/${state.owner}/${state.repo}`);
      const canPush = repoInfo.permissions?.push ?? true;
      state.connected = true;
      if (dom.rememberToken.checked) {
        localStorage.setItem('kafeme_admin_token', state.token);
      } else {
        sessionStorage.setItem('kafeme_admin_token', state.token);
        localStorage.removeItem('kafeme_admin_token');
      }
      dom.connPill.classList.add('connected');
      dom.connLabel.textContent = canPush
        ? `Connected · ${state.owner}/${state.repo}`
        : 'Connected (Read-only)';
      await loadCatalogFromRemoteOrLocal();
      showToast(`Connected to ${state.owner}/${state.repo}`);
    } catch (err) {
      state.connected = false;
      dom.connPill.classList.remove('connected');
      dom.connLabel.textContent = 'Connection failed';
      showToast(`GitHub error: ${err.message}`);
    } finally {
      dom.connectBtn.disabled = false;
      dom.connectBtn.textContent = 'Connect & Load Catalog';
    }
  }

  function disconnectGitHub() {
    state.token = '';
    state.connected = false;
    dom.ghToken.value = '';
    localStorage.removeItem('kafeme_admin_token');
    sessionStorage.removeItem('kafeme_admin_token');
    dom.connPill.classList.remove('connected');
    dom.connLabel.textContent = 'Not connected';
    showToast('Disconnected from GitHub');
  }

  /* --------------------------------------------------------------------------
     Handle JAR Drops & Image Uploads
     -------------------------------------------------------------------------- */
  async function handleJarSelected(file, orientation) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.jar')) {
      showToast('Please select a valid .jar MIDlet file.');
      return;
    }
    const statusEl = orientation === 'portrait' ? dom.portraitStatus : dom.landscapeStatus;
    const dropEl = orientation === 'portrait' ? dom.dropPortrait : dom.dropLandscape;
    statusEl.textContent = 'Inspecting JAR…';

    try {
      const info = await inspectJarFile(file);
      if (orientation === 'portrait') state.portraitJar = info;
      else state.landscapeJar = info;

      dropEl.classList.add('loaded');
      statusEl.textContent = `${info.fileName} · v${info.version} · ${formatBytes(info.sizeBytes)}`;

      // Auto-fill form fields if empty (or creating a new game)
      if (!state.editingId) {
        if (!dom.fTitle.value.trim()) {
          dom.fTitle.value = info.title;
          dom.fId.value = slugify(info.title);
        }
        if (!dom.fVendor.value.trim()) dom.fVendor.value = info.vendor;
        if (!dom.fDescription.value.trim() && info.description) {
          dom.fDescription.value = info.description;
        }
      }

      renderManifestSummary(info, orientation);
      updatePreview();
      showToast(`Parsed ${info.fileName} (${info.midletClass})`);
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
      showToast(`JAR parse error: ${err.message}`);
    }
  }

  function renderManifestSummary(info, orientation) {
    dom.manifestSummary.classList.remove('hidden');
    dom.manifestDetails.innerHTML = [
      `Build: ${orientation === 'portrait' ? '240×320 Portrait' : '320×240 Landscape'}`,
      `MIDlet-Name: ${info.title}`,
      `MIDlet-Vendor: ${info.vendor}`,
      `MIDlet-Version: ${info.version}`,
      `Main Class: ${info.midletClass}`,
      `Size: ${formatBytes(info.sizeBytes)} (${info.sizeBytes} B)`,
      `SHA-256: ${info.sha256.slice(0, 20)}…`,
    ].map((line) => `<div>${escapeHtml(line)}</div>`).join('');
  }

  async function readImageFile(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace('jpeg', 'jpg');
    const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
    return {
      fileName: file.name,
      bytes,
      ext,
      dataUrl: `data:${mime};base64,${bytesToBase64(bytes)}`,
    };
  }

  function wireDropzone(el, input, orientation) {
    el.addEventListener('click', () => input.click());
    input.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleJarSelected(e.target.files[0], orientation);
    });
    ['dragenter', 'dragover'].forEach((evt) => {
      el.addEventListener(evt, (e) => {
        e.preventDefault();
        el.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      el.addEventListener(evt, (e) => {
        e.preventDefault();
        el.classList.remove('dragover');
      });
    });
    el.addEventListener('drop', (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (f) handleJarSelected(f, orientation);
    });
  }

  /* --------------------------------------------------------------------------
     Live Preview & Form Management
     -------------------------------------------------------------------------- */
  function currentIconPreviewUrl() {
    return (
      state.customIcon?.dataUrl ||
      state.landscapeJar?.iconDataUrl ||
      state.portraitJar?.iconDataUrl ||
      (state.existingIconUrl ? rawAssetUrl(state.existingIconUrl) : '') ||
      PLACEHOLDER_ICON
    );
  }

  function currentBannerPreviewUrl() {
    return (
      state.customBanner?.dataUrl ||
      (state.existingBannerUrl ? rawAssetUrl(state.existingBannerUrl) : '') ||
      PLACEHOLDER_BANNER
    );
  }

  function updatePreview() {
    const iconUrl = currentIconPreviewUrl();
    const bannerUrl = currentBannerPreviewUrl();
    const title = dom.fTitle.value.trim() || 'Game Title';
    const sub = dom.fSubtitle.value.trim() || 'Classic J2ME Adventure';
    const vendor = dom.fVendor.value.trim() || 'Publisher';
    const cat = dom.fCategory.value;

    dom.iconPreviewImg.src = iconUrl;
    dom.bannerPreviewImg.src = bannerUrl;
    dom.prevBanner.src = bannerUrl;
    dom.prevHeroIcon.src = iconUrl;
    dom.prevRowIcon.src = iconUrl;
    dom.prevTag.textContent = dom.fFeaturedTag.value.trim() || 'FEATURED';
    dom.prevHeadline.textContent = dom.fFeaturedHeadline.value.trim() || sub;
    dom.prevTitle.textContent = title;
    dom.prevSub.textContent = `${cat} · ${vendor}`;
    dom.prevRowTitle.textContent = title;
    dom.prevRowSub.textContent = sub;

    const badges = [];
    const existing = state.editingId ? state.catalog.games.find((g) => g.id === state.editingId) : null;
    if (state.portraitJar || existing?.variants?.some((v) => v.orientation === 'portrait')) {
      badges.push('<span class="badge-mini">240×320</span>');
    }
    if (state.landscapeJar || existing?.variants?.some((v) => v.orientation === 'landscape')) {
      badges.push('<span class="badge-mini">320×240</span>');
    }
    badges.push(`<span class="badge-mini">★ ${Number(dom.fRating.value || 4.8).toFixed(1)}</span>`);
    dom.prevBadges.innerHTML = badges.join('');

    dom.featuredFields.classList.toggle('hidden', !dom.fFeatured.checked);
  }

  function renderShotsStrip() {
    const items = [
      ...state.existingScreenshots.map((url, idx) => ({ kind: 'existing', idx, src: rawAssetUrl(url) })),
      ...state.newScreenshots.map((s, idx) => ({ kind: 'new', idx, src: s.dataUrl })),
    ];
    dom.shotsStrip.innerHTML = items.map((item) => `
      <div class="shot-chip">
        <img src="${escapeHtml(item.src)}" alt="Screenshot" />
        <button type="button" class="shot-remove" data-kind="${item.kind}" data-idx="${item.idx}" aria-label="Remove screenshot">×</button>
      </div>
    `).join('');
    dom.shotsStrip.querySelectorAll('.shot-remove').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (btn.dataset.kind === 'existing') state.existingScreenshots.splice(idx, 1);
        else state.newScreenshots.splice(idx, 1);
        renderShotsStrip();
      });
    });
  }

  function resetEditor() {
    state.editingId = null;
    state.portraitJar = null;
    state.landscapeJar = null;
    state.customIcon = null;
    state.customBanner = null;
    state.existingIconUrl = '';
    state.existingBannerUrl = '';
    state.existingScreenshots = [];
    state.newScreenshots = [];
    dom.gameForm.reset();
    dom.fAgeRating.value = '12+';
    dom.fRating.value = '4.8';
    dom.fYear.value = '2010';
    dom.fRatingCount.value = '500';
    dom.fLanguage.value = 'EN';
    dom.fAccent.value = '#0a84ff';
    dom.fAccentHex.value = '#0a84ff';
    dom.dropPortrait.classList.remove('loaded');
    dom.dropLandscape.classList.remove('loaded');
    dom.portraitStatus.textContent = 'Drop .jar or click to browse';
    dom.landscapeStatus.textContent = 'Drop .jar or click to browse';
    dom.filePortrait.value = '';
    dom.fileLandscape.value = '';
    dom.manifestSummary.classList.add('hidden');
    dom.editorHeading.textContent = 'Add New J2ME Game';
    dom.cancelEditBtn.classList.add('hidden');
    dom.publishBtn.textContent = 'Publish to KafeME-DB';
    renderShotsStrip();
    updatePreview();
  }

  function loadGameIntoEditor(game) {
    resetEditor();
    state.editingId = game.id;
    dom.editorHeading.textContent = `Edit: ${game.title}`;
    dom.cancelEditBtn.classList.remove('hidden');
    dom.publishBtn.textContent = 'Save & Publish Update';

    dom.fTitle.value = game.title || '';
    dom.fId.value = game.id || '';
    dom.fSubtitle.value = game.subtitle || '';
    dom.fVendor.value = game.vendor || '';
    dom.fCategory.value = game.category || 'Action';
    dom.fAgeRating.value = game.ageRating || '12+';
    dom.fRating.value = game.rating ?? 4.8;
    dom.fYear.value = game.releaseYear ?? 2010;
    dom.fRatingCount.value = game.ratingCount ?? 0;
    dom.fLanguage.value = game.language || 'EN';
    dom.fAccent.value = game.accentColor || '#0a84ff';
    dom.fAccentHex.value = game.accentColor || '#0a84ff';
    dom.fDescription.value = game.description || '';
    dom.fWhatsNew.value = game.whatsNew || '';
    dom.fFeatured.checked = Boolean(game.featured);
    dom.fFeaturedTag.value = game.featuredTag || '';
    dom.fFeaturedHeadline.value = game.featuredHeadline || '';

    state.existingIconUrl = game.iconUrl || '';
    state.existingBannerUrl = game.bannerUrl || '';
    state.existingScreenshots = Array.isArray(game.screenshots) ? [...game.screenshots] : [];

    const pv = (game.variants || []).find((v) => v.orientation === 'portrait');
    const lv = (game.variants || []).find((v) => v.orientation === 'landscape');
    if (pv) dom.portraitStatus.textContent = `Existing: ${pv.fileName} (v${pv.version})`;
    if (lv) dom.landscapeStatus.textContent = `Existing: ${lv.fileName} (v${lv.version})`;

    renderShotsStrip();
    updatePreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* --------------------------------------------------------------------------
     Catalog Table
     -------------------------------------------------------------------------- */
  function renderCatalogTable() {
    const games = state.catalog.games || [];
    dom.catalogCount.textContent = String(games.length);
    if (!games.length) {
      dom.catalogTableBody.innerHTML = '<tr><td colspan="6" class="muted">No games in catalog yet.</td></tr>';
      return;
    }

    dom.catalogTableBody.innerHTML = games.map((g) => {
      const editions = (g.variants || []).map((v) => `<span class="badge-mini">${escapeHtml(v.resolution.replace('x', '×'))}</span>`).join(' ');
      return `
        <tr>
          <td>
            <div class="tbl-game">
              <img src="${escapeHtml(rawAssetUrl(g.iconUrl) || PLACEHOLDER_ICON)}" alt="" />
              <div>
                <strong>${escapeHtml(g.title)}</strong>
                <span>${escapeHtml(g.vendor || '')}</span>
              </div>
            </div>
          </td>
          <td>${escapeHtml(g.category || 'Action')}</td>
          <td>${editions || '—'}</td>
          <td>★ ${Number(g.rating || 4.8).toFixed(1)}</td>
          <td><span class="status-badge${g.featured ? ' featured' : ''}">${g.featured ? 'Featured' : 'Standard'}</span></td>
          <td class="align-right">
            <div class="tbl-actions">
              <button type="button" class="btn secondary small" data-edit="${escapeHtml(g.id)}">Edit</button>
              <button type="button" class="btn danger small" data-delete="${escapeHtml(g.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    dom.catalogTableBody.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = state.catalog.games.find((x) => x.id === btn.dataset.edit);
        if (g) loadGameIntoEditor(g);
      });
    });

    dom.catalogTableBody.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delete;
        const g = state.catalog.games.find((x) => x.id === id);
        if (!g) return;
        if (!confirm(`Remove “${g.title}” from catalog.json?`)) return;
        state.catalog.games = state.catalog.games.filter((x) => x.id !== id);
        state.catalog.updatedAt = new Date().toISOString();
        if (state.connected && state.token) {
          try {
            await putRepoFile(
              'catalog.json',
              textToBase64(JSON.stringify(state.catalog, null, 2) + '\n'),
              `Remove ${g.title} from store catalog`
            );
            showToast(`Removed ${g.title} from KafeME-DB`);
          } catch (err) {
            showToast(`Delete failed: ${err.message}`);
          }
        } else {
          showToast(`Removed ${g.title} locally — Export catalog.json or Connect to push`);
        }
        renderCatalogTable();
      });
    });
  }

  /* --------------------------------------------------------------------------
     Publish Workflow
     -------------------------------------------------------------------------- */
  function setProgress(pct, text) {
    dom.progressWrap.classList.remove('hidden');
    dom.progressFill.style.width = `${pct}%`;
    dom.progressText.textContent = text;
  }

  async function publishGame(e) {
    e.preventDefault();
    const id = slugify(dom.fId.value.trim() || dom.fTitle.value.trim());
    const title = dom.fTitle.value.trim();
    if (!id || !title) {
      showToast('Game title and ID are required.');
      return;
    }

    const existing = state.editingId
      ? state.catalog.games.find((g) => g.id === state.editingId)
      : null;

    const variants = existing ? [...(existing.variants || [])] : [];
    const uploadTasks = [];

    if (state.portraitJar) {
      const path = `Roms/Portrait/${state.portraitJar.fileName}`;
      uploadTasks.push({
        label: `Uploading Portrait JAR (${state.portraitJar.fileName})…`,
        path,
        base64: bytesToBase64(state.portraitJar.bytes),
      });
      const entry = {
        resolution: '240x320',
        orientation: 'portrait',
        path,
        fileName: state.portraitJar.fileName,
        version: state.portraitJar.version,
        midletClass: state.portraitJar.midletClass,
        sizeBytes: state.portraitJar.sizeBytes,
        sha256: state.portraitJar.sha256,
      };
      const idx = variants.findIndex((v) => v.orientation === 'portrait');
      if (idx >= 0) variants[idx] = entry;
      else variants.unshift(entry);
    }

    if (state.landscapeJar) {
      const path = `Roms/Landscape/${state.landscapeJar.fileName}`;
      uploadTasks.push({
        label: `Uploading Landscape JAR (${state.landscapeJar.fileName})…`,
        path,
        base64: bytesToBase64(state.landscapeJar.bytes),
      });
      const entry = {
        resolution: '320x240',
        orientation: 'landscape',
        path,
        fileName: state.landscapeJar.fileName,
        version: state.landscapeJar.version,
        midletClass: state.landscapeJar.midletClass,
        sizeBytes: state.landscapeJar.sizeBytes,
        sha256: state.landscapeJar.sha256,
      };
      const idx = variants.findIndex((v) => v.orientation === 'landscape');
      if (idx >= 0) variants[idx] = entry;
      else variants.push(entry);
    }

    if (!variants.length) {
      showToast('Drop at least one Portrait or Landscape .jar file.');
      return;
    }

    // Icon resolution: custom uploaded icon > extracted JAR icon > existing icon
    let iconUrl = state.existingIconUrl;
    if (state.customIcon) {
      iconUrl = `assets/icons/${id}.${state.customIcon.ext}`;
      uploadTasks.push({
        label: 'Uploading custom icon…',
        path: iconUrl,
        base64: bytesToBase64(state.customIcon.bytes),
      });
    } else if (state.landscapeJar?.iconBytes || state.portraitJar?.iconBytes) {
      const iconBytes = state.landscapeJar?.iconBytes || state.portraitJar?.iconBytes;
      iconUrl = `assets/icons/${id}.png`;
      uploadTasks.push({
        label: 'Uploading extracted JAR icon…',
        path: iconUrl,
        base64: bytesToBase64(iconBytes),
      });
    }

    let bannerUrl = state.existingBannerUrl;
    if (state.customBanner) {
      bannerUrl = `assets/banners/${id}.${state.customBanner.ext}`;
      uploadTasks.push({
        label: 'Uploading hero banner…',
        path: bannerUrl,
        base64: bytesToBase64(state.customBanner.bytes),
      });
    }

    const screenshots = [...state.existingScreenshots];
    state.newScreenshots.forEach((shot, i) => {
      const shotPath = `assets/screenshots/${id}-${Date.now()}-${i}.${shot.ext}`;
      uploadTasks.push({
        label: `Uploading screenshot ${i + 1}…`,
        path: shotPath,
        base64: bytesToBase64(shot.bytes),
      });
      screenshots.push(shotPath);
    });
    if (!screenshots.length && bannerUrl) screenshots.push(bannerUrl);

    const newGameObj = {
      id,
      title,
      subtitle: dom.fSubtitle.value.trim(),
      vendor: dom.fVendor.value.trim() || 'Unknown Studio',
      category: dom.fCategory.value,
      ageRating: dom.fAgeRating.value,
      rating: Number(dom.fRating.value) || 4.8,
      ratingCount: Number(dom.fRatingCount.value) || 0,
      releaseYear: Number(dom.fYear.value) || new Date().getFullYear(),
      language: dom.fLanguage.value.trim() || 'EN',
      featured: dom.fFeatured.checked,
      featuredTag: dom.fFeaturedTag.value.trim() || 'FEATURED',
      featuredHeadline: dom.fFeaturedHeadline.value.trim() || dom.fSubtitle.value.trim(),
      accentColor: dom.fAccentHex.value.trim() || '#0a84ff',
      description: dom.fDescription.value.trim(),
      whatsNew: dom.fWhatsNew.value.trim(),
      iconUrl,
      bannerUrl,
      screenshots,
      variants,
    };

    const existingIdx = state.catalog.games.findIndex((g) => g.id === (state.editingId || id));
    if (existingIdx >= 0) state.catalog.games[existingIdx] = newGameObj;
    else state.catalog.games.push(newGameObj);
    state.catalog.updatedAt = new Date().toISOString();

    if (!state.connected || !state.token) {
      renderCatalogTable();
      showToast('Saved locally! Connect GitHub token above to upload, or click Export catalog.json.');
      return;
    }

    try {
      dom.publishBtn.disabled = true;
      const totalSteps = uploadTasks.length + 1;
      for (let i = 0; i < uploadTasks.length; i++) {
        const t = uploadTasks[i];
        setProgress(Math.round((i / totalSteps) * 100), `${t.label} (${i + 1}/${totalSteps})`);
        await putRepoFile(t.path, t.base64, `${existing ? 'Update' : 'Add'} ${title}: ${t.path}`);
      }
      setProgress(Math.round((uploadTasks.length / totalSteps) * 100), 'Updating catalog.json…');
      await putRepoFile(
        'catalog.json',
        textToBase64(JSON.stringify(state.catalog, null, 2) + '\n'),
        `${existing ? 'Update' : 'Publish'} ${title} in store catalog`
      );
      setProgress(100, `Published “${title}” to ${state.owner}/${state.repo}!`);
      showToast(`Published ${title} to KafeME-DB`);
      renderCatalogTable();
      setTimeout(() => {
        dom.progressWrap.classList.add('hidden');
        resetEditor();
      }, 1600);
    } catch (err) {
      setProgress(0, `Error: ${err.message}`);
      showToast(`Publish failed: ${err.message}`);
    } finally {
      dom.publishBtn.disabled = false;
    }
  }

  function exportCatalogJson() {
    const blob = new Blob([JSON.stringify(state.catalog, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'catalog.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded catalog.json');
  }

  /* --------------------------------------------------------------------------
     Event Wiring & Boot
     -------------------------------------------------------------------------- */
  function wireEvents() {
    dom.themeToggleBtn.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', cur);
      localStorage.setItem('kafeme_admin_theme', cur);
    });

    dom.toggleAuthBtn.addEventListener('click', () => {
      const hidden = dom.authBody.classList.toggle('hidden');
      dom.toggleAuthBtn.textContent = hidden ? 'Show' : 'Hide';
    });

    dom.connectBtn.addEventListener('click', connectGitHub);
    dom.disconnectBtn.addEventListener('click', disconnectGitHub);
    dom.refreshCatalogBtn.addEventListener('click', async () => {
      await loadCatalogFromRemoteOrLocal();
      showToast('Catalog refreshed');
    });

    wireDropzone(dom.dropPortrait, dom.filePortrait, 'portrait');
    wireDropzone(dom.dropLandscape, dom.fileLandscape, 'landscape');

    dom.customIconFile.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      state.customIcon = await readImageFile(f);
      updatePreview();
    });

    dom.customBannerFile.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      state.customBanner = await readImageFile(f);
      updatePreview();
    });

    dom.screenshotsInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        state.newScreenshots.push(await readImageFile(f));
      }
      e.target.value = '';
      renderShotsStrip();
    });

    dom.fTitle.addEventListener('input', () => {
      if (!state.editingId) dom.fId.value = slugify(dom.fTitle.value);
      updatePreview();
    });
    [dom.fSubtitle, dom.fVendor, dom.fCategory, dom.fRating, dom.fFeaturedTag, dom.fFeaturedHeadline, dom.fFeatured].forEach((el) => {
      el.addEventListener('input', updatePreview);
      el.addEventListener('change', updatePreview);
    });
    dom.fAccent.addEventListener('input', () => { dom.fAccentHex.value = dom.fAccent.value; });
    dom.fAccentHex.addEventListener('input', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(dom.fAccentHex.value)) dom.fAccent.value = dom.fAccentHex.value;
    });

    dom.cancelEditBtn.addEventListener('click', resetEditor);
    dom.gameForm.addEventListener('submit', publishGame);
    dom.exportJsonBtn.addEventListener('click', exportCatalogJson);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    cacheDom();
    const viewStoreLink = $('viewStoreLink');
    if (viewStoreLink && isStandaloneAdminHost()) {
      viewStoreLink.href = STORE_WEB_URL;
      viewStoreLink.target = '_blank';
      viewStoreLink.rel = 'noopener noreferrer';
    }
    const savedTheme = localStorage.getItem('kafeme_admin_theme');
    if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
    const savedToken = localStorage.getItem('kafeme_admin_token') || sessionStorage.getItem('kafeme_admin_token');
    if (savedToken) {
      dom.ghToken.value = savedToken;
      dom.rememberToken.checked = Boolean(localStorage.getItem('kafeme_admin_token'));
    }
    wireEvents();
    updatePreview();
    await loadCatalogFromRemoteOrLocal();
    if (savedToken) {
      connectGitHub();
    }
  });
})();
