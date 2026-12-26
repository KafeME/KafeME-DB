/* ==========================================================================
   KafeME Store Admin — Direct GitHub API Publisher & Pure-JS JAR Inspector
   Supports Single Upload/Edit, Bulk Multi-JAR Upload (auto-pairing Portrait &
   Landscape editions), Bulk Edit (multi-select batch updates/delete), and
   mobile-optimized management directly against KafeME/KafeME-DB.
   ========================================================================== */

(() => {
  'use strict';

  const PLACEHOLDER_ICON =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="22" fill="#282c38"/><path d="M30 62l10-28h8l10 28h-7l-2-6H39l-2 6h-7zm11-12h6l-3-9-3 9z" fill="#6f7791"/></svg>');

  const PLACEHOLDER_BANNER =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e293b"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/></svg>');

  const CATEGORIES = ['Action', 'Adventure', 'Stealth', 'Racing', 'RPG', 'Puzzle', 'Arcade', 'Strategy', 'Sports'];
  const STORE_WEB_URL = 'https://kafeme.github.io/KafeME-DB/';

  const state = {
    owner: 'KafeME',
    repo: 'KafeME-DB',
    branch: 'main',
    token: '',
    connected: false,
    activeMode: 'single', // 'single' | 'bulk' | 'catalog'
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
    editingLinkedSymbianId: null,
    portraitJar: null,
    landscapeJar: null,
    symbianPortraitRom: null,
    symbianLandscapeRom: null,
    customIcon: null,
    customBanner: null,
    existingIconUrl: '',
    existingBannerUrl: '',
    existingScreenshots: [],
    newScreenshots: [],
    // Bulk upload queue: [{ uid, id, title, vendor, category, ageRating, year, featured, status, errorMsg, portrait, landscape }]
    bulkQueue: [],
    // Bulk edit selection
    selectedIds: new Set(),
    catalogSearch: '',
    catalogFilterCategory: 'all',
    catalogFilterStatus: 'all',
  };

  const $ = (id) => document.getElementById(id);
  const dom = {};

  function cacheDom() {
    [
      'connPill', 'connLabel', 'themeToggleBtn', 'toggleAuthBtn', 'authBody',
      'ghOwner', 'ghRepo', 'ghBranch', 'ghToken', 'rememberToken',
      'connectBtn', 'disconnectBtn',
      'singleSection', 'bulkUploadSection', 'catalogSection', 'tabCatalogCount',
      'editorHeading', 'editorSubheading', 'cancelEditBtn',
      'uploadModeBar', 'releaseModePill', 'releaseModeHint', 'allRomDropzones',
      'dropPortrait', 'filePortrait', 'portraitStatus',
      'dropLandscape', 'fileLandscape', 'landscapeStatus',
      'dropSymbianPortrait', 'fileSymbianPortrait', 'symbianPortraitStatus',
      'dropSymbianLandscape', 'fileSymbianLandscape', 'symbianLandscapeStatus',
      'symbianNameWrap', 'symbianRomName', 'clearLinkedSymbianBtn',
      'iconPreviewImg', 'customIconFile', 'bannerPreviewImg', 'customBannerFile',
      'gameForm', 'fTitle', 'fId', 'fSubtitle', 'fVendor', 'fCategory',
      'fAgeRating', 'fNsfw', 'fRating', 'fYear', 'fRatingCount', 'fLanguage',
      'fAccent', 'fAccentHex', 'fDescription', 'fWhatsNew',
      'fFeatured', 'featuredFields', 'fFeaturedTag', 'fFeaturedHeadline',
      'screenshotsInput', 'shotsStrip', 'progressWrap', 'progressFill', 'progressText',
      'exportJsonBtn', 'publishBtn',
      'prevBanner', 'prevTag', 'prevHeadline', 'prevHeroIcon', 'prevTitle', 'prevSub',
      'prevRowIcon', 'prevRowTitle', 'prevRowSub', 'prevBadges',
      'manifestSummary', 'manifestDetails',
      // Bulk Upload
      'bulkOrientationMode', 'bulkDefaultCategory', 'bulkDefaultAge', 'bulkDefaultYear',
      'bulkAutoGroup', 'bulkDefaultFeatured', 'bulkDropzone', 'bulkFilesInput', 'bulkFilesAddMore',
      'bulkDropStatus', 'bulkQueueWrap', 'bulkQueueSummary', 'bulkQueueList', 'bulkClearBtn',
      'bulkProgressWrap', 'bulkProgressFill', 'bulkProgressText', 'bulkExportBtn', 'bulkPublishBtn',
      // Catalog & Bulk Edit
      'catalogCount', 'catalogExportBtn', 'refreshCatalogBtn',
      'catalogSearch', 'catalogFilterCategory', 'catalogFilterStatus',
      'bulkEditPanel', 'bulkSelectedCount', 'bulkSelectVisibleBtn', 'bulkClearSelBtn', 'bulkDeleteBtn',
      'beCategory', 'beVendor', 'beAgeRating', 'beNsfw', 'beFeatured', 'beFeaturedTag',
      'beRating', 'beYear', 'beLanguage', 'beApplyAccent', 'beAccent', 'bulkApplyBtn',
      'selectAllCheckbox', 'catalogShowingLabel', 'catalogTableBody', 'adminToast',
    ].forEach((id) => { dom[id] = $(id); });
  }

  /* --------------------------------------------------------------------------
     Utilities: Toast, Base64, SHA-256, Slugs, URLs
     -------------------------------------------------------------------------- */
  let toastTimer = null;
  function showToast(msg) {
    dom.adminToast.textContent = msg;
    dom.adminToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.adminToast.classList.add('hidden'), 3400);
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

  function isStandaloneAdminHost() {
    const h = location.hostname;
    const isLocal = h === 'localhost' || h === '127.0.0.1' || location.protocol === 'file:';
    const isInAdminSubpath = /\/admin(\/|$)/.test(location.pathname);
    return !isLocal && !isInAdminSubpath;
  }

  function rawAssetUrl(relPath) {
    if (!relPath) return '';
    if (relPath.startsWith('data:')) return relPath;
    const base = /^https?:\/\//i.test(relPath)
      ? relPath
      : (state.connected || location.protocol === 'file:' || isStandaloneAdminHost())
        ? `https://raw.githubusercontent.com/${state.owner}/${state.repo}/${state.branch}/${relPath.replace(/^\//, '')}`
        : `../${relPath.replace(/^\//, '')}`;
    const ver = state.catalog?.updatedAt;
    if (!ver) return base;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}v=${encodeURIComponent(ver)}`;
  }

  function setMode(mode) {
    state.activeMode = mode;
    document.querySelectorAll('.mode-tab').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    dom.singleSection.classList.toggle('hidden', mode !== 'single');
    dom.bulkUploadSection.classList.toggle('hidden', mode !== 'bulk');
    // Keep catalog visible under single on desktop, or dedicated on catalog tab (always visible when mode === 'catalog')
    dom.catalogSection.classList.toggle('hidden', mode === 'bulk');
  }

  /* --------------------------------------------------------------------------
     Pure-JS ZIP + J2ME MANIFEST.MF + Icon Extractor + Orientation Detector
     -------------------------------------------------------------------------- */
  async function extractZipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);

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

  function detectOrientationHint(fileName, manifest) {
    const hay = `${fileName} ${Object.entries(manifest).map(([k, v]) => `${k}:${v}`).join(' ')}`.toLowerCase();
    if (/320\s*[x×*,_-]\s*240|landscape/.test(hay)) return 'landscape';
    if (/240\s*[x×*,_-]\s*320|portrait/.test(hay)) return 'portrait';
    return 'portrait';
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
      detectedOrientation: detectOrientationHint(file.name, manifest),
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
    const body = { message, content: base64Content, branch: state.branch };
    if (sha) body.sha = sha;
    return ghRequest(`/repos/${state.owner}/${state.repo}/contents/${repoPath}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function commitCatalogJson(message) {
    state.catalog.updatedAt = new Date().toISOString();
    await putRepoFile(
      'catalog.json',
      textToBase64(JSON.stringify(state.catalog, null, 2) + '\n'),
      message
    );
  }

  async function loadCatalogFromRemoteOrLocal() {
    if (state.token) {
      try {
        const data = await ghRequest(`/repos/${state.owner}/${state.repo}/contents/catalog.json?ref=${encodeURIComponent(state.branch)}`);
        state.catalogSha = data.sha;
        const decoded = new TextDecoder('utf-8').decode(
          Uint8Array.from(atob(data.content.replace(/\n/g, '')), (c) => c.charCodeAt(0))
        );
        state.catalog = JSON.parse(decoded);
        pruneSelection();
        renderCatalogTable();
        return true;
      } catch (err) {
        if (!String(err.message).includes('404')) throw err;
      }
    }

    const bust = `t=${Date.now()}`;
    const rawUrl = `https://raw.githubusercontent.com/${state.owner}/${state.repo}/${state.branch}/catalog.json?${bust}`;
    const urls = isStandaloneAdminHost() ? [rawUrl] : [`../catalog.json?${bust}`, rawUrl];
    for (const url of urls) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok) {
          state.catalog = await res.json();
          pruneSelection();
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
      showToast('Enter a GitHub token to publish changes.');
      return;
    }

    try {
      dom.connectBtn.disabled = true;
      dom.connectBtn.textContent = 'Connecting…';
      await ghRequest(`/repos/${state.owner}/${state.repo}`);
      state.connected = true;
      if (dom.rememberToken.checked) {
        localStorage.setItem('kafeme_admin_token', state.token);
      } else {
        sessionStorage.setItem('kafeme_admin_token', state.token);
        localStorage.removeItem('kafeme_admin_token');
      }
      dom.connPill.classList.add('connected');
      dom.connLabel.textContent = `${state.repo}`;
      // Auto-collapse auth box once connected so phones have more room
      dom.authBody.classList.add('hidden');
      dom.toggleAuthBtn.textContent = 'Show';
      await loadCatalogFromRemoteOrLocal();
      showToast(`Connected to ${state.owner}/${state.repo}`);
    } catch (err) {
      state.connected = false;
      dom.connPill.classList.remove('connected');
      dom.connLabel.textContent = 'Error';
      showToast(`GitHub error: ${err.message}`);
    } finally {
      dom.connectBtn.disabled = false;
      dom.connectBtn.textContent = 'Connect';
    }
  }

  function disconnectGitHub() {
    state.token = '';
    state.connected = false;
    dom.ghToken.value = '';
    localStorage.removeItem('kafeme_admin_token');
    sessionStorage.removeItem('kafeme_admin_token');
    dom.connPill.classList.remove('connected');
    dom.connLabel.textContent = 'Offline';
    dom.authBody.classList.remove('hidden');
    dom.toggleAuthBtn.textContent = 'Hide';
    showToast('Disconnected from GitHub');
  }

  /* --------------------------------------------------------------------------
     Single Game Uploader / Editor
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
      showToast(`Parsed ${info.fileName}`);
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

  function wireSingleDropzone(el, input, orientation) {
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

  function isNsfwEntry(g) {
    return Boolean(g?.nsfw) || String(g?.ageRating || '').trim() === '18+';
  }

  function currentReleaseContext() {
    const existing = state.editingId ? state.catalog.games.find((g) => g.id === state.editingId) : null;
    const existingIsSymbian = existing && String(existing.platform || '').toLowerCase() === 'symbian';
    const existingLinkedSym = (!existingIsSymbian && state.editingLinkedSymbianId)
      ? state.catalog.games.find((g) => g.id === state.editingLinkedSymbianId)
      : null;

    const hasNewJ2me = Boolean(state.portraitJar || state.landscapeJar);
    const hasExistingJ2me = Boolean(existing && !existingIsSymbian);
    const hasJ2me = hasNewJ2me || hasExistingJ2me;

    const hasNewSymbian = Boolean(state.symbianPortraitRom || state.symbianLandscapeRom);
    const hasExistingSymbian = Boolean(existingIsSymbian || existingLinkedSym);
    const hasSymbian = hasNewSymbian || hasExistingSymbian;

    let mode = 'empty'; // 'empty' | 'j2me_standalone' | 'j2me_linked_symbian' | 'symbian_standalone'
    if (hasJ2me && hasSymbian) mode = 'j2me_linked_symbian';
    else if (hasJ2me) mode = 'j2me_standalone';
    else if (hasSymbian) mode = 'symbian_standalone';

    return { existing, existingIsSymbian, existingLinkedSym, hasJ2me, hasSymbian, hasNewSymbian, mode };
  }

  function refreshUploadModeUI() {
    const ctx = currentReleaseContext();
    if (dom.releaseModePill) {
      dom.releaseModePill.className = 'release-mode-pill';
      if (ctx.mode === 'j2me_standalone') {
        dom.releaseModePill.textContent = 'Standalone J2ME';
        dom.releaseModePill.classList.add('j2me');
      } else if (ctx.mode === 'j2me_linked_symbian') {
        dom.releaseModePill.textContent = 'J2ME + Linked Symbian';
        dom.releaseModePill.classList.add('linked');
      } else if (ctx.mode === 'symbian_standalone') {
        dom.releaseModePill.textContent = ctx.existing?.linkedJ2meId ? 'Linked Symbian' : 'Standalone Symbian';
        dom.releaseModePill.classList.add('symbian');
      } else {
        dom.releaseModePill.textContent = 'Waiting for ROM';
      }
    }
    if (dom.releaseModeHint) {
      if (ctx.mode === 'j2me_standalone') {
        dom.releaseModeHint.textContent = 'Leave Symbian slots empty for a standalone J2ME release, or drop a Symbian ROM to link a High Res version.';
      } else if (ctx.mode === 'j2me_linked_symbian') {
        dom.releaseModeHint.textContent = 'Enter the linked Symbian game name below — all other details & artwork sync automatically.';
      } else if (ctx.mode === 'symbian_standalone') {
        dom.releaseModeHint.textContent = 'Fill in the Symbian game details below. Portrait uses Nokia N95; Landscape uses Nokia E71.';
      } else {
        dom.releaseModeHint.textContent = 'Upload a J2ME ROM first for standalone or linked Symbian, or a Symbian ROM first for standalone Symbian.';
      }
    }
    if (dom.symbianNameWrap) {
      const showLinkedName = ctx.mode === 'j2me_linked_symbian';
      dom.symbianNameWrap.classList.toggle('hidden', !showLinkedName);
      if (showLinkedName && !dom.symbianRomName.value.trim()) {
        const autoName = ctx.existingLinkedSym?.title ||
          state.symbianPortraitRom?.cleanName ||
          state.symbianLandscapeRom?.cleanName ||
          (dom.fTitle.value.trim() ? `${dom.fTitle.value.trim()} HD` : '');
        if (autoName) dom.symbianRomName.value = autoName;
      }
    }
  }

  function updatePreview() {
    refreshUploadModeUI();
    const ctx = currentReleaseContext();
    const iconUrl = currentIconPreviewUrl();
    const bannerUrl = currentBannerPreviewUrl();
    const title = dom.fTitle.value.trim() || 'Game Title';
    const sub = dom.fSubtitle.value.trim() || (ctx.mode === 'symbian_standalone' ? 'Symbian S60v3 Classic' : 'Classic J2ME Adventure');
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
    if (state.portraitJar || (!ctx.existingIsSymbian && ctx.existing?.variants?.some((v) => v.orientation === 'portrait'))) {
      badges.push('<span class="badge-mini">240×320</span>');
    }
    if (state.landscapeJar || (!ctx.existingIsSymbian && ctx.existing?.variants?.some((v) => v.orientation === 'landscape'))) {
      badges.push('<span class="badge-mini">320×240</span>');
    }
    const symP = state.symbianPortraitRom || (ctx.existingIsSymbian ? ctx.existing?.variants?.find((v) => v.orientation === 'portrait') : ctx.existingLinkedSym?.variants?.find((v) => v.orientation === 'portrait'));
    const symL = state.symbianLandscapeRom || (ctx.existingIsSymbian ? ctx.existing?.variants?.find((v) => v.orientation === 'landscape') : ctx.existingLinkedSym?.variants?.find((v) => v.orientation === 'landscape'));
    if (symP) badges.push('<span class="badge-mini badge-symbian">N95</span>');
    if (symL) badges.push('<span class="badge-mini badge-symbian">E71</span>');
    if (dom.fNsfw?.checked || dom.fAgeRating.value === '18+') {
      badges.push('<span class="badge-mini badge-nsfw">18+</span>');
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
    state.editingLinkedSymbianId = null;
    state.portraitJar = null;
    state.landscapeJar = null;
    state.symbianPortraitRom = null;
    state.symbianLandscapeRom = null;
    state.customIcon = null;
    state.customBanner = null;
    state.existingIconUrl = '';
    state.existingBannerUrl = '';
    state.existingScreenshots = [];
    state.newScreenshots = [];
    dom.gameForm.reset();
    dom.fAgeRating.value = '12+';
    if (dom.fNsfw) dom.fNsfw.checked = false;
    dom.fRating.value = '4.8';
    dom.fYear.value = '2010';
    dom.fRatingCount.value = '500';
    dom.fLanguage.value = 'EN';
    dom.fAccent.value = '#0a84ff';
    dom.fAccentHex.value = '#0a84ff';
    dom.dropPortrait.classList.remove('loaded');
    dom.dropLandscape.classList.remove('loaded');
    dom.portraitStatus.textContent = 'Tap or drop .jar';
    dom.landscapeStatus.textContent = 'Tap or drop .jar';
    dom.filePortrait.value = '';
    dom.fileLandscape.value = '';
    if (dom.dropSymbianPortrait) dom.dropSymbianPortrait.classList.remove('loaded');
    if (dom.dropSymbianLandscape) dom.dropSymbianLandscape.classList.remove('loaded');
    if (dom.symbianPortraitStatus) dom.symbianPortraitStatus.textContent = 'Tap or drop .sis/.sisx/.n-gage';
    if (dom.symbianLandscapeStatus) dom.symbianLandscapeStatus.textContent = 'Tap or drop .sis/.sisx/.n-gage';
    if (dom.fileSymbianPortrait) dom.fileSymbianPortrait.value = '';
    if (dom.fileSymbianLandscape) dom.fileSymbianLandscape.value = '';
    if (dom.symbianRomName) dom.symbianRomName.value = '';
    if (dom.symbianNameWrap) dom.symbianNameWrap.classList.add('hidden');
    dom.manifestSummary.classList.add('hidden');
    dom.editorHeading.textContent = 'Add New Game';
    if (dom.editorSubheading) {
      dom.editorSubheading.innerHTML = 'Upload Portrait/Landscape J2ME (<code>.jar</code>) and/or Symbian (<code>.sis</code>/<code>.sisx</code>/<code>.n-gage</code>) ROMs.';
    }
    dom.cancelEditBtn.classList.add('hidden');
    dom.publishBtn.textContent = 'Publish to KafeME-DB';
    renderShotsStrip();
    updatePreview();
  }

  // No-op stub retained for any old callers
  function populateLinkedJ2meDropdown() {}

  async function handleSymbianRomFile(file, orientation) {
    const extMatch = file.name.match(/\.(sisx|sis|n-gage|ngage)$/i);
    if (!extMatch) {
      showToast('Please select a .sis, .sisx, or .n-gage file.');
      return;
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    const sha256 = await sha256Hex(buf);
    const cleanName = file.name.replace(/\.(sisx|sis|n-gage|ngage)$/i, '').replace(/[_]+/g, ' ').trim();
    const record = {
      fileName: file.name,
      cleanName,
      bytes: buf,
      sizeBytes: buf.length,
      sha256,
      orientation,
    };
    if (orientation === 'landscape') {
      state.symbianLandscapeRom = record;
      dom.dropSymbianLandscape?.classList.add('loaded');
      if (dom.symbianLandscapeStatus) dom.symbianLandscapeStatus.textContent = `${file.name} (${formatBytes(buf.length)})`;
    } else {
      state.symbianPortraitRom = record;
      dom.dropSymbianPortrait?.classList.add('loaded');
      if (dom.symbianPortraitStatus) dom.symbianPortraitStatus.textContent = `${file.name} (${formatBytes(buf.length)})`;
    }

    const ctx = currentReleaseContext();
    if (!ctx.hasJ2me) {
      // Symbian uploaded first -> standalone Symbian game, auto-fill main title if empty
      if (!dom.fTitle.value.trim()) {
        dom.fTitle.value = cleanName;
        if (!state.editingId) dom.fId.value = slugify(cleanName);
      }
    } else if (!dom.symbianRomName.value.trim()) {
      dom.symbianRomName.value = ctx.existingLinkedSym?.title || cleanName;
    }

    if (buf.length > 65 * 1024 * 1024) {
      showToast('Note: ROM exceeds ~65 MB; GitHub Contents API may reject files over ~70 MB.');
    }
    updatePreview();
  }

  function loadGameIntoEditor(game) {
    setMode('single');
    resetEditor();
    state.editingId = game.id;
    const isSym = String(game.platform || '').toLowerCase() === 'symbian';

    dom.editorHeading.textContent = `Edit: ${game.title}`;
    dom.cancelEditBtn.classList.remove('hidden');
    dom.publishBtn.textContent = 'Save & Publish Update';

    dom.fTitle.value = game.title || '';
    dom.fId.value = game.id || '';
    dom.fSubtitle.value = game.subtitle || '';
    dom.fVendor.value = game.vendor || '';
    dom.fCategory.value = game.category || 'Action';
    const isNsfw = isNsfwEntry(game);
    dom.fAgeRating.value = isNsfw ? '18+' : (game.ageRating || '12+');
    if (dom.fNsfw) dom.fNsfw.checked = isNsfw;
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

    if (isSym) {
      const sp = (game.variants || []).find((v) => v.orientation !== 'landscape');
      const sl = (game.variants || []).find((v) => v.orientation === 'landscape');
      if (sp && dom.symbianPortraitStatus) dom.symbianPortraitStatus.textContent = `Existing: ${sp.fileName} (N95)`;
      if (sl && dom.symbianLandscapeStatus) dom.symbianLandscapeStatus.textContent = `Existing: ${sl.fileName} (E71)`;
    } else {
      const pv = (game.variants || []).find((v) => v.orientation === 'portrait');
      const lv = (game.variants || []).find((v) => v.orientation === 'landscape');
      if (pv) dom.portraitStatus.textContent = `Existing: ${pv.fileName} (v${pv.version})`;
      if (lv) dom.landscapeStatus.textContent = `Existing: ${lv.fileName} (v${lv.version})`;

      const linkedSym = state.catalog.games.find(
        (g) => String(g.platform || '').toLowerCase() === 'symbian' && g.linkedJ2meId === game.id
      );
      if (linkedSym) {
        state.editingLinkedSymbianId = linkedSym.id;
        if (dom.symbianRomName) dom.symbianRomName.value = linkedSym.title || '';
        const sp = (linkedSym.variants || []).find((v) => v.orientation !== 'landscape');
        const sl = (linkedSym.variants || []).find((v) => v.orientation === 'landscape');
        if (sp && dom.symbianPortraitStatus) dom.symbianPortraitStatus.textContent = `Existing: ${sp.fileName} (N95)`;
        if (sl && dom.symbianLandscapeStatus) dom.symbianLandscapeStatus.textContent = `Existing: ${sl.fileName} (E71)`;
      }
    }

    renderShotsStrip();
    updatePreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setSingleProgress(pct, text) {
    dom.progressWrap.classList.remove('hidden');
    dom.progressFill.style.width = `${pct}%`;
    dom.progressText.textContent = text;
  }

  function buildSymbianVariants(existingVariants, uploadTasks) {
    const out = Array.isArray(existingVariants) ? [...existingVariants] : [];
    if (state.symbianPortraitRom) {
      const r = state.symbianPortraitRom;
      const path = `Roms/Symbian/${r.fileName}`;
      uploadTasks.push({
        label: `Uploading Portrait Symbian ROM (${r.fileName})…`,
        path,
        base64: bytesToBase64(r.bytes),
      });
      const entry = {
        resolution: '240x320',
        orientation: 'portrait',
        path,
        fileName: r.fileName,
        version: 'N95',
        midletClass: 'SYMBIAN',
        sizeBytes: r.sizeBytes,
        sha256: r.sha256,
      };
      const idx = out.findIndex((v) => v.orientation !== 'landscape');
      if (idx >= 0) out[idx] = entry;
      else out.unshift(entry);
    }
    if (state.symbianLandscapeRom) {
      const r = state.symbianLandscapeRom;
      const path = `Roms/Symbian/${r.fileName}`;
      uploadTasks.push({
        label: `Uploading Landscape Symbian ROM (${r.fileName})…`,
        path,
        base64: bytesToBase64(r.bytes),
      });
      const entry = {
        resolution: '320x240',
        orientation: 'landscape',
        path,
        fileName: r.fileName,
        version: 'E71',
        midletClass: 'SYMBIAN',
        sizeBytes: r.sizeBytes,
        sha256: r.sha256,
      };
      const idx = out.findIndex((v) => v.orientation === 'landscape');
      if (idx >= 0) out[idx] = entry;
      else out.push(entry);
    }
    return out;
  }

  async function publishGame(e) {
    e.preventDefault();
    const ctx = currentReleaseContext();
    if (ctx.mode === 'empty') {
      showToast('Upload at least one Portrait or Landscape J2ME or Symbian ROM.');
      return;
    }

    const title = dom.fTitle.value.trim();
    const id = slugify(dom.fId.value.trim() || title);
    if (!id || !title) {
      showToast('Game title and ID are required.');
      return;
    }

    const isNsfw = Boolean(dom.fNsfw?.checked) || dom.fAgeRating.value === '18+';
    const ageRating = isNsfw ? '18+' : dom.fAgeRating.value;

    const uploadTasks = [];

    let iconUrl = state.existingIconUrl;
    if (state.customIcon) {
      iconUrl = `assets/icons/${id}.${state.customIcon.ext}`;
      uploadTasks.push({ label: 'Uploading custom icon…', path: iconUrl, base64: bytesToBase64(state.customIcon.bytes) });
    } else if (ctx.hasJ2me && (state.landscapeJar?.iconBytes || state.portraitJar?.iconBytes)) {
      const iconBytes = state.landscapeJar?.iconBytes || state.portraitJar?.iconBytes;
      iconUrl = `assets/icons/${id}.png`;
      uploadTasks.push({ label: 'Uploading extracted icon…', path: iconUrl, base64: bytesToBase64(iconBytes) });
    }

    let bannerUrl = state.existingBannerUrl;
    const oldBannerUrl = state.existingBannerUrl;
    if (state.customBanner) {
      bannerUrl = `assets/banners/${id}.${state.customBanner.ext}`;
      uploadTasks.push({ label: 'Uploading hero banner…', path: bannerUrl, base64: bytesToBase64(state.customBanner.bytes) });
    }

    const screenshots = state.existingScreenshots.map((s) => (
      state.customBanner && oldBannerUrl && s === oldBannerUrl ? bannerUrl : s
    ));
    state.newScreenshots.forEach((shot, i) => {
      const shotPath = `assets/screenshots/${id}-${Date.now()}-${i}.${shot.ext}`;
      uploadTasks.push({ label: `Uploading screenshot ${i + 1}…`, path: shotPath, base64: bytesToBase64(shot.bytes) });
      screenshots.push(shotPath);
    });
    if (!screenshots.length && bannerUrl) screenshots.push(bannerUrl);

    const sharedMeta = {
      subtitle: dom.fSubtitle.value.trim(),
      vendor: dom.fVendor.value.trim() || 'Unknown Studio',
      category: dom.fCategory.value,
      ageRating,
      nsfw: isNsfw,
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
    };

    if (ctx.mode === 'symbian_standalone') {
      const variants = buildSymbianVariants(ctx.existing?.variants || [], uploadTasks);
      if (!variants.length) {
        showToast('Upload a Portrait or Landscape Symbian ROM.');
        return;
      }
      const symObj = {
        id,
        title,
        platform: 'symbian',
        linkedJ2meId: ctx.existing?.linkedJ2meId || null,
        ...sharedMeta,
        variants,
      };
      const existingIdx = state.catalog.games.findIndex((g) => g.id === (state.editingId || id));
      if (existingIdx >= 0) state.catalog.games[existingIdx] = symObj;
      else state.catalog.games.push(symObj);
    } else {
      // J2ME standalone OR J2ME + Linked Symbian
      const j2meVariants = ctx.existing && !ctx.existingIsSymbian ? [...(ctx.existing.variants || [])] : [];
      if (state.portraitJar) {
        const path = `Roms/Portrait/${state.portraitJar.fileName}`;
        uploadTasks.push({ label: `Uploading Portrait J2ME (${state.portraitJar.fileName})…`, path, base64: bytesToBase64(state.portraitJar.bytes) });
        const entry = {
          resolution: '240x320', orientation: 'portrait', path,
          fileName: state.portraitJar.fileName, version: state.portraitJar.version,
          midletClass: state.portraitJar.midletClass, sizeBytes: state.portraitJar.sizeBytes, sha256: state.portraitJar.sha256,
        };
        const idx = j2meVariants.findIndex((v) => v.orientation === 'portrait');
        if (idx >= 0) j2meVariants[idx] = entry;
        else j2meVariants.unshift(entry);
      }
      if (state.landscapeJar) {
        const path = `Roms/Landscape/${state.landscapeJar.fileName}`;
        uploadTasks.push({ label: `Uploading Landscape J2ME (${state.landscapeJar.fileName})…`, path, base64: bytesToBase64(state.landscapeJar.bytes) });
        const entry = {
          resolution: '320x240', orientation: 'landscape', path,
          fileName: state.landscapeJar.fileName, version: state.landscapeJar.version,
          midletClass: state.landscapeJar.midletClass, sizeBytes: state.landscapeJar.sizeBytes, sha256: state.landscapeJar.sha256,
        };
        const idx = j2meVariants.findIndex((v) => v.orientation === 'landscape');
        if (idx >= 0) j2meVariants[idx] = entry;
        else j2meVariants.push(entry);
      }
      if (!j2meVariants.length) {
        showToast('Drop at least one Portrait or Landscape .jar file.');
        return;
      }

      const j2meObj = {
        id,
        title,
        platform: 'j2me',
        linkedJ2meId: null,
        ...sharedMeta,
        variants: j2meVariants,
      };
      const existingIdx = state.catalog.games.findIndex((g) => g.id === (state.editingId || id));
      if (existingIdx >= 0) state.catalog.games[existingIdx] = j2meObj;
      else state.catalog.games.push(j2meObj);

      if (ctx.mode === 'j2me_linked_symbian') {
        const symTitle = dom.symbianRomName?.value.trim() || ctx.existingLinkedSym?.title || `${title} HD`;
        const symId = ctx.existingLinkedSym?.id || slugify(symTitle) || `${id}-hd`;
        const symVariants = buildSymbianVariants(ctx.existingLinkedSym?.variants || [], uploadTasks);
        if (symVariants.length) {
          const symObj = {
            id: symId,
            title: symTitle,
            platform: 'symbian',
            linkedJ2meId: id,
            ...sharedMeta,
            featured: false,
            variants: symVariants,
          };
          const symIdx = state.catalog.games.findIndex((g) => g.id === symId);
          if (symIdx >= 0) state.catalog.games[symIdx] = symObj;
          else state.catalog.games.push(symObj);
        }
      }
    }

    if (!state.connected || !state.token) {
      renderCatalogTable();
      showToast('Saved locally! Connect GitHub token to publish or export catalog.json.');
      return;
    }

    try {
      dom.publishBtn.disabled = true;
      const totalSteps = uploadTasks.length + 1;
      for (let i = 0; i < uploadTasks.length; i++) {
        const t = uploadTasks[i];
        setSingleProgress(Math.round((i / totalSteps) * 100), `${t.label} (${i + 1}/${totalSteps})`);
        await putRepoFile(t.path, t.base64, `${ctx.existing ? 'Update' : 'Add'} ${title}: ${t.path}`);
      }
      setSingleProgress(Math.round((uploadTasks.length / totalSteps) * 100), 'Updating catalog.json…');
      await commitCatalogJson(`${ctx.existing ? 'Update' : 'Publish'} ${title} in store catalog`);
      setSingleProgress(100, `Published “${title}”!`);
      showToast(`Published ${title} to KafeME-DB`);
      renderCatalogTable();
      setTimeout(() => {
        dom.progressWrap.classList.add('hidden');
        resetEditor();
      }, 1500);
    } catch (err) {
      setSingleProgress(0, `Error: ${err.message}`);
      showToast(`Publish failed: ${err.message}`);
    } finally {
      dom.publishBtn.disabled = false;
    }
  }

  /* --------------------------------------------------------------------------
     Bulk Upload Queue (multi-JAR parse, auto-pairing, single catalog commit)
     -------------------------------------------------------------------------- */
  async function addFilesToBulkQueue(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.name.toLowerCase().endsWith('.jar'));
    if (!files.length) {
      showToast('Select one or more .jar files.');
      return;
    }

    const mode = dom.bulkOrientationMode.value;
    const autoGroup = dom.bulkAutoGroup.checked;
    const defaultCat = dom.bulkDefaultCategory.value;
    const defaultAge = dom.bulkDefaultAge.value;
    const defaultYear = Number(dom.bulkDefaultYear.value) || 2010;
    const defaultFeatured = dom.bulkDefaultFeatured.checked;

    dom.bulkDropStatus.textContent = `Parsing ${files.length} JAR file(s)…`;
    let added = 0;
    let failed = 0;

    for (const file of files) {
      try {
        const info = await inspectJarFile(file);
        const orientation = mode === 'auto' ? info.detectedOrientation : mode;
        const cleanSlug = slugify(info.title) || slugify(info.fileName.replace(/\.jar$/i, ''));

        let item = autoGroup ? state.bulkQueue.find((q) => q.id === cleanSlug && q.status === 'ready') : null;
        if (!item) {
          item = {
            uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            id: cleanSlug,
            title: info.title,
            vendor: info.vendor,
            category: defaultCat,
            ageRating: defaultAge,
            year: defaultYear,
            featured: defaultFeatured,
            description: info.description || '',
            status: 'ready',
            errorMsg: '',
            portrait: null,
            landscape: null,
          };
          state.bulkQueue.push(item);
        }

        if (orientation === 'landscape') item.landscape = info;
        else item.portrait = info;
        added++;
      } catch (err) {
        failed++;
        console.warn('Bulk JAR parse error:', file.name, err);
      }
    }

    dom.bulkDropStatus.textContent = failed
      ? `Parsed ${added} JAR(s), ${failed} skipped due to error`
      : `Added ${added} JAR(s) to queue`;
    renderBulkQueue();
    showToast(`Queued ${added} ROM file(s)`);
  }

  function renderBulkQueue() {
    const hasItems = state.bulkQueue.length > 0;
    dom.bulkQueueWrap.classList.toggle('hidden', !hasItems);
    dom.bulkClearBtn.classList.toggle('hidden', !hasItems);
    dom.bulkPublishBtn.disabled = !hasItems;

    const jarCount = state.bulkQueue.reduce((acc, q) => acc + (q.portrait ? 1 : 0) + (q.landscape ? 1 : 0), 0);
    dom.bulkQueueSummary.textContent = `${state.bulkQueue.length} game(s) · ${jarCount} JAR file(s) queued`;

    dom.bulkQueueList.innerHTML = state.bulkQueue.map((item) => {
      const iconSrc = item.landscape?.iconDataUrl || item.portrait?.iconDataUrl || PLACEHOLDER_ICON;
      const fileChips = [
        item.portrait ? `<span class="badge-mini">240×320 · ${escapeHtml(item.portrait.fileName)}</span>` : '',
        item.landscape ? `<span class="badge-mini">320×240 · ${escapeHtml(item.landscape.fileName)}</span>` : '',
      ].filter(Boolean).join('');

      const catOpts = CATEGORIES.map((c) => (
        `<option value="${c}"${item.category === c ? ' selected' : ''}>${c}</option>`
      )).join('');

      const canSwap = (item.portrait && !item.landscape) || (item.landscape && !item.portrait);
      const swapLabel = item.portrait ? 'Switch → 320×240' : 'Switch → 240×320';
      const statusLabel = item.status === 'done'
        ? 'Published'
        : item.status === 'uploading'
          ? 'Uploading…'
          : item.status === 'error'
            ? (item.errorMsg || 'Error')
            : 'Ready';

      return `
        <div class="bulk-item ${item.status}" data-uid="${escapeHtml(item.uid)}">
          <div class="bulk-item-top">
            <img class="bulk-item-icon" src="${iconSrc}" alt="" />
            <div class="bulk-item-head">
              <strong>${escapeHtml(item.title)}</strong>
              <div class="bulk-item-files">${fileChips}</div>
            </div>
            <span class="bulk-status ${item.status}">${escapeHtml(statusLabel)}</span>
          </div>
          <div class="bulk-row-controls">
            <input type="text" data-b-field="title" value="${escapeHtml(item.title)}" placeholder="Title" aria-label="Game title" />
            <input type="text" data-b-field="vendor" value="${escapeHtml(item.vendor)}" placeholder="Vendor" aria-label="Vendor" />
            <select data-b-field="category" aria-label="Category">${catOpts}</select>
            ${canSwap ? `<button type="button" class="btn secondary small" data-b-swap>${swapLabel}</button>` : `<label class="checkbox-inline"><input type="checkbox" data-b-field="featured"${item.featured ? ' checked' : ''} /><span>Featured</span></label>`}
            <button type="button" class="btn danger small" data-b-remove aria-label="Remove item">Remove</button>
          </div>
        </div>
      `;
    }).join('');

    dom.bulkQueueList.querySelectorAll('.bulk-item').forEach((row) => {
      const uid = row.dataset.uid;
      const item = state.bulkQueue.find((q) => q.uid === uid);
      if (!item) return;

      row.querySelectorAll('[data-b-field]').forEach((input) => {
        const evt = input.type === 'checkbox' || input.tagName === 'SELECT' ? 'change' : 'input';
        input.addEventListener(evt, () => {
          const f = input.dataset.bField;
          item[f] = input.type === 'checkbox' ? input.checked : input.value;
          if (f === 'title') {
            item.id = slugify(input.value) || item.id;
            row.querySelector('.bulk-item-head strong').textContent = input.value || 'Untitled';
          }
        });
      });

      const swapBtn = row.querySelector('[data-b-swap]');
      if (swapBtn) {
        swapBtn.addEventListener('click', () => {
          if (item.portrait && !item.landscape) {
            item.landscape = item.portrait;
            item.portrait = null;
          } else if (item.landscape && !item.portrait) {
            item.portrait = item.landscape;
            item.landscape = null;
          }
          renderBulkQueue();
        });
      }

      row.querySelector('[data-b-remove]').addEventListener('click', () => {
        state.bulkQueue = state.bulkQueue.filter((q) => q.uid !== uid);
        renderBulkQueue();
      });
    });
  }

  function setBulkProgress(pct, text) {
    dom.bulkProgressWrap.classList.remove('hidden');
    dom.bulkProgressFill.style.width = `${pct}%`;
    dom.bulkProgressText.textContent = text;
  }

  async function publishBulkQueue() {
    const pending = state.bulkQueue.filter((q) => q.status !== 'done' && (q.portrait || q.landscape));
    if (!pending.length) {
      showToast('No ready games in queue.');
      return;
    }

    const canPush = state.connected && state.token;
    dom.bulkPublishBtn.disabled = true;
    let totalFiles = 0;
    pending.forEach((item) => {
      if (item.portrait) totalFiles++;
      if (item.landscape) totalFiles++;
      if (item.landscape?.iconBytes || item.portrait?.iconBytes) totalFiles++;
    });
    const totalSteps = totalFiles + 1;
    let completedSteps = 0;
    let publishedCount = 0;

    for (const item of pending) {
      item.status = 'uploading';
      item.errorMsg = '';
      renderBulkQueue();

      try {
        const existing = state.catalog.games.find((g) => g.id === item.id);
        const variants = existing ? [...(existing.variants || [])] : [];

        if (item.portrait) {
          const path = `Roms/Portrait/${item.portrait.fileName}`;
          if (canPush) {
            setBulkProgress(Math.round((completedSteps / totalSteps) * 100), `Uploading ${item.portrait.fileName}…`);
            await putRepoFile(path, bytesToBase64(item.portrait.bytes), `Bulk upload ${item.title}: ${path}`);
            completedSteps++;
          }
          const entry = {
            resolution: '240x320', orientation: 'portrait', path,
            fileName: item.portrait.fileName, version: item.portrait.version,
            midletClass: item.portrait.midletClass, sizeBytes: item.portrait.sizeBytes, sha256: item.portrait.sha256,
          };
          const idx = variants.findIndex((v) => v.orientation === 'portrait');
          if (idx >= 0) variants[idx] = entry;
          else variants.unshift(entry);
        }

        if (item.landscape) {
          const path = `Roms/Landscape/${item.landscape.fileName}`;
          if (canPush) {
            setBulkProgress(Math.round((completedSteps / totalSteps) * 100), `Uploading ${item.landscape.fileName}…`);
            await putRepoFile(path, bytesToBase64(item.landscape.bytes), `Bulk upload ${item.title}: ${path}`);
            completedSteps++;
          }
          const entry = {
            resolution: '320x240', orientation: 'landscape', path,
            fileName: item.landscape.fileName, version: item.landscape.version,
            midletClass: item.landscape.midletClass, sizeBytes: item.landscape.sizeBytes, sha256: item.landscape.sha256,
          };
          const idx = variants.findIndex((v) => v.orientation === 'landscape');
          if (idx >= 0) variants[idx] = entry;
          else variants.push(entry);
        }

        let iconUrl = existing?.iconUrl || '';
        const iconBytes = item.landscape?.iconBytes || item.portrait?.iconBytes;
        if (iconBytes) {
          iconUrl = `assets/icons/${item.id}.png`;
          if (canPush) {
            setBulkProgress(Math.round((completedSteps / totalSteps) * 100), `Uploading icon for ${item.title}…`);
            await putRepoFile(iconUrl, bytesToBase64(iconBytes), `Add icon for ${item.title}`);
            completedSteps++;
          }
        }

        const gameObj = {
          ...(existing || {}),
          id: item.id,
          title: item.title.trim() || 'Untitled Game',
          subtitle: existing?.subtitle || `${item.category} Classic`,
          vendor: item.vendor.trim() || 'Unknown Studio',
          category: item.category,
          ageRating: item.ageRating,
          nsfw: item.ageRating === '18+',
          rating: existing?.rating ?? 4.8,
          ratingCount: existing?.ratingCount ?? 0,
          releaseYear: Number(item.year) || 2010,
          language: existing?.language || 'EN',
          featured: Boolean(item.featured),
          featuredTag: existing?.featuredTag || 'FEATURED',
          featuredHeadline: existing?.featuredHeadline || item.title.trim(),
          accentColor: existing?.accentColor || '#0a84ff',
          description: existing?.description || item.description || `Classic J2ME ${item.category.toLowerCase()} game verified for KafeME.`,
          whatsNew: existing?.whatsNew || 'Added via KafeME Bulk Uploader.',
          iconUrl,
          bannerUrl: existing?.bannerUrl || 'assets/banners/ac-hero.jpg',
          screenshots: existing?.screenshots?.length ? existing.screenshots : ['assets/banners/ac-hero.jpg'],
          variants,
        };

        const existingIdx = state.catalog.games.findIndex((g) => g.id === item.id);
        if (existingIdx >= 0) state.catalog.games[existingIdx] = gameObj;
        else state.catalog.games.push(gameObj);

        item.status = 'done';
        publishedCount++;
      } catch (err) {
        item.status = 'error';
        item.errorMsg = err.message.slice(0, 42);
      }
      renderBulkQueue();
    }

    if (canPush && publishedCount > 0) {
      try {
        setBulkProgress(Math.round((completedSteps / totalSteps) * 100), 'Committing catalog.json…');
        await commitCatalogJson(`Bulk publish ${publishedCount} game(s) to store catalog`);
        setBulkProgress(100, `Published ${publishedCount} game(s) to ${state.owner}/${state.repo}!`);
        showToast(`Bulk published ${publishedCount} game(s)!`);
      } catch (err) {
        setBulkProgress(0, `catalog.json commit failed: ${err.message}`);
        showToast(`Catalog commit failed: ${err.message}`);
      }
    } else if (publishedCount > 0) {
      setBulkProgress(100, `Added ${publishedCount} game(s) locally — Export catalog.json or Connect to push.`);
      showToast(`Added ${publishedCount} game(s) locally`);
    }

    renderCatalogTable();
    dom.bulkPublishBtn.disabled = false;
  }

  /* --------------------------------------------------------------------------
     Catalog Filtering, Mobile Card Table & Bulk Edit
     -------------------------------------------------------------------------- */
  function filteredCatalogGames() {
    const q = state.catalogSearch.trim().toLowerCase();
    return (state.catalog.games || []).filter((g) => {
      if (state.catalogFilterCategory !== 'all' && g.category !== state.catalogFilterCategory) return false;
      if (state.catalogFilterStatus === 'featured' && !g.featured) return false;
      if (state.catalogFilterStatus === 'standard' && g.featured) return false;
      if (state.catalogFilterStatus === 'nsfw' && !isNsfwEntry(g)) return false;
      if (state.catalogFilterStatus === 'sfw' && isNsfwEntry(g)) return false;
      if (q) {
        const hay = `${g.title} ${g.vendor} ${g.id} ${g.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function pruneSelection() {
    const existing = new Set((state.catalog.games || []).map((g) => g.id));
    for (const id of Array.from(state.selectedIds)) {
      if (!existing.has(id)) state.selectedIds.delete(id);
    }
  }

  function updateBulkEditUI(visibleGames) {
    const count = state.selectedIds.size;
    dom.bulkEditPanel.classList.toggle('hidden', count === 0);
    dom.bulkSelectedCount.textContent = `${count} selected`;

    const allVisSelected = visibleGames.length > 0 && visibleGames.every((g) => state.selectedIds.has(g.id));
    dom.selectAllCheckbox.checked = allVisSelected;
    dom.selectAllCheckbox.indeterminate = !allVisSelected && visibleGames.some((g) => state.selectedIds.has(g.id));
  }

  function renderCatalogTable() {
    const allGames = state.catalog.games || [];
    const visible = filteredCatalogGames();
    dom.catalogCount.textContent = String(allGames.length);
    dom.tabCatalogCount.textContent = String(allGames.length);
    dom.catalogShowingLabel.textContent = visible.length === allGames.length
      ? `${allGames.length} games`
      : `Showing ${visible.length} of ${allGames.length}`;

    updateBulkEditUI(visible);

    if (!visible.length) {
      dom.catalogTableBody.innerHTML = '<tr><td colspan="7" class="muted" style="padding:18px;">No matching games found.</td></tr>';
      return;
    }

    dom.catalogTableBody.innerHTML = visible.map((g) => {
      const checked = state.selectedIds.has(g.id);
      const isSym = String(g.platform || '').toLowerCase() === 'symbian';
      const linkedParent = isSym && g.linkedJ2meId
        ? state.catalog.games.find((x) => x.id === g.linkedJ2meId)
        : null;
      const linkedChild = !isSym
        ? state.catalog.games.find((x) => String(x.platform || '').toLowerCase() === 'symbian' && x.linkedJ2meId === g.id)
        : null;
      const symTag = (g.variants || []).map((v) => v.orientation === 'landscape' ? 'E71' : 'N95').join('/');
      const editions = isSym
        ? `<span class="badge-mini badge-symbian">SYMBIAN ${escapeHtml(symTag || 'N95')}</span>${linkedParent ? ` <span class="badge-mini badge-linked">→ ${escapeHtml(linkedParent.title)}</span>` : ''}`
        : (g.variants || []).map((v) => `<span class="badge-mini">${escapeHtml(v.resolution.replace('x', '×'))}</span>`).join(' ') +
          (linkedChild ? ` <span class="badge-mini badge-symbian">+ HD</span>` : '');
      const nsfwBadge = isNsfwEntry(g) ? ` <span class="badge-mini badge-nsfw">18+</span>` : '';
      const statusBadge = `<span class="status-badge${g.featured ? ' featured' : ''}">${g.featured ? 'Featured' : 'Standard'}</span>`;
      const ratingText = `★ ${Number(g.rating || 4.8).toFixed(1)}`;
      return `
        <tr class="${checked ? 'selected' : ''}" data-row-id="${escapeHtml(g.id)}">
          <td class="col-check">
            <input type="checkbox" class="row-checkbox" data-select="${escapeHtml(g.id)}" aria-label="Select ${escapeHtml(g.title)}"${checked ? ' checked' : ''} />
          </td>
          <td class="col-game">
            <div class="tbl-game">
              <img src="${escapeHtml(rawAssetUrl(g.iconUrl) || PLACEHOLDER_ICON)}" alt="" />
              <div>
                <strong>${escapeHtml(g.title)}</strong>
                <span>${escapeHtml(g.vendor || '')}</span>
              </div>
            </div>
          </td>
          <td class="col-meta-group">
            <span class="badge-mini">${escapeHtml(g.category || 'Action')}</span>
            ${editions}${nsfwBadge}
            <span class="badge-mini">${ratingText}</span>
            ${statusBadge}
          </td>
          <td class="col-category">${escapeHtml(g.category || 'Action')}</td>
          <td class="col-editions">${editions || '—'}${nsfwBadge}</td>
          <td class="col-rating">${ratingText}</td>
          <td class="col-status">${statusBadge}</td>
          <td class="col-actions align-right">
            <div class="tbl-actions">
              <button type="button" class="btn secondary small" data-edit="${escapeHtml(g.id)}">Edit</button>
              <button type="button" class="btn danger small" data-delete="${escapeHtml(g.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    dom.catalogTableBody.querySelectorAll('[data-select]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) state.selectedIds.add(cb.dataset.select);
        else state.selectedIds.delete(cb.dataset.select);
        cb.closest('tr')?.classList.toggle('selected', cb.checked);
        updateBulkEditUI(visible);
      });
    });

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
        state.selectedIds.delete(id);
        await saveCatalogAfterMutation(`Remove ${g.title} from store catalog`, `Removed ${g.title}`);
      });
    });
  }

  async function saveCatalogAfterMutation(commitMessage, successToast) {
    renderCatalogTable();
    if (state.connected && state.token) {
      try {
        await commitCatalogJson(commitMessage);
        showToast(`${successToast} (published)`);
      } catch (err) {
        showToast(`GitHub save failed: ${err.message}`);
      }
    } else {
      showToast(`${successToast} locally — Export JSON or Connect to push`);
    }
  }

  function resetBulkEditFields() {
    dom.beCategory.value = '';
    dom.beVendor.value = '';
    dom.beAgeRating.value = '';
    if (dom.beNsfw) dom.beNsfw.value = '';
    dom.beFeatured.value = '';
    dom.beFeaturedTag.value = '';
    dom.beRating.value = '';
    dom.beYear.value = '';
    dom.beLanguage.value = '';
    dom.beApplyAccent.checked = false;
  }

  async function applyBulkEdit() {
    const ids = Array.from(state.selectedIds);
    if (!ids.length) return;

    const patch = {};
    if (dom.beCategory.value) patch.category = dom.beCategory.value;
    if (dom.beVendor.value.trim()) patch.vendor = dom.beVendor.value.trim();
    if (dom.beAgeRating.value) {
      patch.ageRating = dom.beAgeRating.value;
      if (dom.beAgeRating.value === '18+') patch.nsfw = true;
    }
    if (dom.beNsfw?.value === 'true') {
      patch.nsfw = true;
      patch.ageRating = '18+';
    } else if (dom.beNsfw?.value === 'false') {
      patch.nsfw = false;
    }
    if (dom.beFeatured.value === 'true') patch.featured = true;
    if (dom.beFeatured.value === 'false') patch.featured = false;
    if (dom.beFeaturedTag.value.trim()) patch.featuredTag = dom.beFeaturedTag.value.trim();
    if (dom.beRating.value !== '') {
      const r = Number(dom.beRating.value);
      if (r >= 1 && r <= 5) patch.rating = r;
    }
    if (dom.beYear.value !== '') {
      const y = Number(dom.beYear.value);
      if (y >= 1999 && y <= 2030) patch.releaseYear = y;
    }
    if (dom.beLanguage.value.trim()) patch.language = dom.beLanguage.value.trim();
    if (dom.beApplyAccent.checked) patch.accentColor = dom.beAccent.value;

    if (!Object.keys(patch).length) {
      showToast('Choose at least one field to update.');
      return;
    }

    dom.bulkApplyBtn.disabled = true;
    let changed = 0;
    state.catalog.games = state.catalog.games.map((g) => {
      if (state.selectedIds.has(g.id)) {
        changed++;
        const next = { ...g, ...patch };
        if (patch.nsfw === false && next.ageRating === '18+') next.ageRating = '17+';
        return next;
      }
      return g;
    });

    await saveCatalogAfterMutation(
      `Bulk edit ${changed} game(s) (${Object.keys(patch).join(', ')})`,
      `Updated ${changed} game(s)`
    );
    resetBulkEditFields();
    state.selectedIds.clear();
    renderCatalogTable();
    dom.bulkApplyBtn.disabled = false;
  }

  async function deleteSelectedGames() {
    const count = state.selectedIds.size;
    if (!count) return;
    if (!confirm(`Remove ${count} selected game(s) from catalog.json?`)) return;
    state.catalog.games = state.catalog.games.filter((g) => !state.selectedIds.has(g.id));
    state.selectedIds.clear();
    await saveCatalogAfterMutation(`Bulk remove ${count} game(s) from store catalog`, `Removed ${count} game(s)`);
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

  function wireSymbianDropzone(zoneEl, inputEl, orientation) {
    if (!zoneEl || !inputEl) return;
    zoneEl.addEventListener('click', () => inputEl.click());
    inputEl.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleSymbianRomFile(e.target.files[0], orientation);
      e.target.value = '';
    });
    ['dragenter', 'dragover'].forEach((evt) => {
      zoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        zoneEl.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      zoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        zoneEl.classList.remove('dragover');
      });
    });
    zoneEl.addEventListener('drop', (e) => {
      if (e.dataTransfer?.files?.[0]) handleSymbianRomFile(e.dataTransfer.files[0], orientation);
    });
  }

  /* --------------------------------------------------------------------------
     Event Wiring & Boot
     -------------------------------------------------------------------------- */
  function wireEvents() {
    dom.themeToggleBtn.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', cur);
      localStorage.setItem('kafeme_admin_theme', cur);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', cur === 'light' ? '#f2f3f7' : '#0f1014');
    });

    dom.toggleAuthBtn.addEventListener('click', () => {
      const hidden = dom.authBody.classList.toggle('hidden');
      dom.toggleAuthBtn.textContent = hidden ? 'Show' : 'Hide';
    });

    document.querySelectorAll('.mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.dataset.mode));
    });

    dom.connectBtn.addEventListener('click', connectGitHub);
    dom.disconnectBtn.addEventListener('click', disconnectGitHub);
    dom.refreshCatalogBtn.addEventListener('click', async () => {
      await loadCatalogFromRemoteOrLocal();
      showToast('Catalog refreshed');
    });

    // Unified 4-slot dropzones (Portrait/Landscape J2ME + Portrait/Landscape Symbian)
    wireSingleDropzone(dom.dropPortrait, dom.filePortrait, 'portrait');
    wireSingleDropzone(dom.dropLandscape, dom.fileLandscape, 'landscape');
    wireSymbianDropzone(dom.dropSymbianPortrait, dom.fileSymbianPortrait, 'portrait');
    wireSymbianDropzone(dom.dropSymbianLandscape, dom.fileSymbianLandscape, 'landscape');

    if (dom.clearLinkedSymbianBtn) {
      dom.clearLinkedSymbianBtn.addEventListener('click', () => {
        state.symbianPortraitRom = null;
        state.symbianLandscapeRom = null;
        state.editingLinkedSymbianId = null;
        dom.dropSymbianPortrait?.classList.remove('loaded');
        dom.dropSymbianLandscape?.classList.remove('loaded');
        if (dom.symbianPortraitStatus) dom.symbianPortraitStatus.textContent = 'Tap or drop .sis/.sisx/.n-gage';
        if (dom.symbianLandscapeStatus) dom.symbianLandscapeStatus.textContent = 'Tap or drop .sis/.sisx/.n-gage';
        if (dom.symbianRomName) dom.symbianRomName.value = '';
        updatePreview();
      });
    }

    if (dom.fAgeRating && dom.fNsfw) {
      dom.fAgeRating.addEventListener('change', () => {
        if (dom.fAgeRating.value === '18+') dom.fNsfw.checked = true;
        else if (dom.fNsfw.checked) dom.fNsfw.checked = false;
        updatePreview();
      });
      dom.fNsfw.addEventListener('change', () => {
        if (dom.fNsfw.checked) dom.fAgeRating.value = '18+';
        else if (dom.fAgeRating.value === '18+') dom.fAgeRating.value = '17+';
        updatePreview();
      });
    }
    dom.customIconFile.addEventListener('change', async (e) => {
      if (e.target.files?.[0]) {
        state.customIcon = await readImageFile(e.target.files[0]);
        updatePreview();
      }
    });
    dom.customBannerFile.addEventListener('change', async (e) => {
      if (e.target.files?.[0]) {
        state.customBanner = await readImageFile(e.target.files[0]);
        updatePreview();
      }
    });
    dom.screenshotsInput.addEventListener('change', async (e) => {
      for (const f of Array.from(e.target.files || [])) {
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

    // Bulk upload
    dom.bulkDropzone.addEventListener('click', () => dom.bulkFilesInput.click());
    dom.bulkFilesInput.addEventListener('change', (e) => {
      if (e.target.files?.length) addFilesToBulkQueue(e.target.files);
      e.target.value = '';
    });
    dom.bulkFilesAddMore.addEventListener('change', (e) => {
      if (e.target.files?.length) addFilesToBulkQueue(e.target.files);
      e.target.value = '';
    });
    ['dragenter', 'dragover'].forEach((evt) => {
      dom.bulkDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dom.bulkDropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dom.bulkDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dom.bulkDropzone.classList.remove('dragover');
      });
    });
    dom.bulkDropzone.addEventListener('drop', (e) => {
      if (e.dataTransfer?.files?.length) addFilesToBulkQueue(e.dataTransfer.files);
    });
    dom.bulkClearBtn.addEventListener('click', () => {
      state.bulkQueue = [];
      dom.bulkDropStatus.textContent = 'Metadata, icons, and SHA-256 hashes are extracted right in your browser';
      dom.bulkProgressWrap.classList.add('hidden');
      renderBulkQueue();
    });
    dom.bulkPublishBtn.addEventListener('click', publishBulkQueue);
    dom.bulkExportBtn.addEventListener('click', exportCatalogJson);

    // Catalog search/filter & bulk edit
    dom.catalogExportBtn.addEventListener('click', exportCatalogJson);
    dom.catalogSearch.addEventListener('input', (e) => {
      state.catalogSearch = e.target.value;
      renderCatalogTable();
    });
    dom.catalogFilterCategory.addEventListener('change', (e) => {
      state.catalogFilterCategory = e.target.value;
      renderCatalogTable();
    });
    dom.catalogFilterStatus.addEventListener('change', (e) => {
      state.catalogFilterStatus = e.target.value;
      renderCatalogTable();
    });
    dom.selectAllCheckbox.addEventListener('change', (e) => {
      const visible = filteredCatalogGames();
      visible.forEach((g) => {
        if (e.target.checked) state.selectedIds.add(g.id);
        else state.selectedIds.delete(g.id);
      });
      renderCatalogTable();
    });
    dom.bulkSelectVisibleBtn.addEventListener('click', () => {
      filteredCatalogGames().forEach((g) => state.selectedIds.add(g.id));
      renderCatalogTable();
    });
    dom.bulkClearSelBtn.addEventListener('click', () => {
      state.selectedIds.clear();
      renderCatalogTable();
    });
    dom.bulkApplyBtn.addEventListener('click', applyBulkEdit);
    dom.bulkDeleteBtn.addEventListener('click', deleteSelectedGames);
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
    if (savedToken) connectGitHub();
  });
})();
