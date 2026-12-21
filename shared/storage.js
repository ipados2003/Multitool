(() => {
  const {
    TOOL_DEFINITIONS,
    getSiteStorageKey,
    getGlobalStorageKey,
    mergeSiteConfig
  } = globalThis.MultitoolShared;

  const CURRENT_SCHEMA_VERSION = 1;
  const SYNC_MAX_BYTES = chrome.storage.sync.QUOTA_BYTES || 102400;
  const SYNC_MAX_KEYS = chrome.storage.sync.MAX_ITEMS || 512;

  function getLocalVolumeKey(host) {
    return `vol:${host}`;
  }

  // ===== 1. VERSIONING & MIGRATION =====

  function migrateConfig(rawConfig) {
    if (!rawConfig || typeof rawConfig !== "object") return rawConfig;

    const version = Number(rawConfig.v) || 0;
    const migrated = { ...rawConfig };

    if (version < 1) {
      // v0 -> v1 : suppression de l'ancien persistentVolume stocké en sync
      if (migrated.videoControl && "persistentVolume" in migrated.videoControl) {
        const { persistentVolume, ...rest } = migrated.videoControl;
        migrated.videoControl = rest;
      }
      migrated.v = 1;
    }

    return migrated;
  }

  // ===== 2. DIFF (NE SAUVEGARDER QUE LE NON-DÉFAUT) =====

  function isFieldDefault(value, defaultValue, fieldType) {
    if (fieldType === "commandList") {
      return !Array.isArray(value) || value.length === 0;
    }
    if (fieldType === "checkbox") {
      return Boolean(value) === Boolean(defaultValue);
    }
    return value === defaultValue;
  }

  function buildDiffConfig(config) {
    const diff = {};
    let hasChanges = false;

    for (const tool of TOOL_DEFINITIONS) {
      const toolConfig = config?.[tool.id];
      if (!toolConfig) continue;

      const defaults = tool.defaultOptions || {};
      const toolDiff = {};

      if (toolConfig.enabled) {
        toolDiff.enabled = true;
      }

      for (const field of tool.fields || []) {
        const val = toolConfig[field.key];
        if (!isFieldDefault(val, defaults[field.key], field.type)) {
          toolDiff[field.key] = val;
        }
      }

      if (Object.keys(toolDiff).length > 0) {
        diff[tool.id] = toolDiff;
        hasChanges = true;
      }
    }

    if (!hasChanges) return null;

    diff.v = CURRENT_SCHEMA_VERSION;
    return diff;
  }

  // ===== 3. GESTION DES ERREURS DE QUOTA & RETRY =====

  function formatStorageError(err) {
    const msg = err?.message || String(err);
    if (msg.includes("QUOTA_BYTES_PER_ITEM")) {
      return "Configuration trop volumineuse pour ce site (limite de 8 Ko atteinte).";
    }
    if (msg.includes("QUOTA_BYTES")) {
      return "Espace de synchronisation plein (100 Ko). Supprimez d'anciens sites.";
    }
    if (msg.includes("MAX_ITEMS")) {
      return "Limite de 512 sites synchronisés atteinte. Supprimez d'anciens sites.";
    }
    if (msg.includes("MAX_WRITE_OPERATIONS")) {
      return "Trop de sauvegardes rapides. Patientez quelques secondes.";
    }
    return `Erreur de stockage : ${msg}`;
  }

  async function withSyncRetry(operation, retries = 2, delayMs = 600) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await operation();
      } catch (err) {
        const msg = err?.message || "";
        const isRateLimit = msg.includes("MAX_WRITE_OPERATIONS");
        if (isRateLimit && attempt < retries) {
          await new Promise((r) => setTimeout(r, delayMs * (attempt + 1)));
          continue;
        }
        throw new Error(formatStorageError(err));
      }
    }
  }

  // ===== 4. API PUBLIQUE SYNC (CONFIG PAR SITE & MODÈLES) =====

  async function getSiteConfig(host) {
    const siteKey = getSiteStorageKey(host);
    const result = await chrome.storage.sync.get(siteKey);
    const migrated = migrateConfig(result[siteKey]);
    return mergeSiteConfig(migrated);
  }

  async function saveSiteConfig(host, config) {
    const siteKey = getSiteStorageKey(host);
    const diff = buildDiffConfig(config);

    if (!diff) {
      await withSyncRetry(() => chrome.storage.sync.remove(siteKey));
      return { removed: true };
    }

    await withSyncRetry(() => chrome.storage.sync.set({ [siteKey]: diff }));
    return { removed: false };
  }

  async function removeSiteConfig(host) {
    const siteKey = getSiteStorageKey(host);
    await withSyncRetry(() => chrome.storage.sync.remove(siteKey));
    await chrome.storage.local.remove(getLocalVolumeKey(host));
  }

  async function getGlobalTemplate(toolId) {
    const key = getGlobalStorageKey(toolId);
    const res = await chrome.storage.sync.get(key);
    return Array.isArray(res[key]) ? res[key] : [];
  }

  async function saveGlobalTemplate(toolId, items) {
    const key = getGlobalStorageKey(toolId);
    const clean = Array.isArray(items) ? items.map((item) => ({ ...item })) : [];
    if (clean.length === 0) {
      await withSyncRetry(() => chrome.storage.sync.remove(key));
      return;
    }
    await withSyncRetry(() => chrome.storage.sync.set({ [key]: clean }));
  }

  function onSiteConfigChanged(host, callback) {
    const siteKey = getSiteStorageKey(host);
    const listener = (changes, areaName) => {
      if (areaName === "sync" && siteKey in changes) {
        const migrated = migrateConfig(changes[siteKey].newValue);
        callback(mergeSiteConfig(migrated));
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }

  // ===== 5. API PUBLIQUE LOCAL (VOLUME VOLATILE) =====

  async function getLocalVolume(host) {
    if (!host) return null;
    const key = getLocalVolumeKey(host);
    const res = await chrome.storage.local.get(key);
    const vol = Number(res[key]);
    return Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : null;
  }

  async function saveLocalVolume(host, volume) {
    if (!host || !Number.isFinite(volume)) return;
    const clamped = Math.max(0, Math.min(1, volume));
    await chrome.storage.local.set({ [getLocalVolumeKey(host)]: clamped });
  }

  // ===== 6. MONITORING & GESTIONNAIRE DE SITES =====

  async function getSyncStats() {
    const [bytesInUse, allData] = await Promise.all([
      chrome.storage.sync.getBytesInUse(null),
      chrome.storage.sync.get(null)
    ]);
    const keysCount = Object.keys(allData || {}).length;
    return {
      bytesInUse,
      maxBytes: SYNC_MAX_BYTES,
      keysCount,
      maxKeys: SYNC_MAX_KEYS
    };
  }

  async function listSavedSites() {
    const allData = await chrome.storage.sync.get(null);
    const sites = [];

    for (const [key, value] of Object.entries(allData || {})) {
      if (!key.startsWith("site:")) continue;
      const host = key.slice(5);
      const enabledTools = TOOL_DEFINITIONS
        .filter((tool) => Boolean(value?.[tool.id]?.enabled))
        .map((tool) => tool.name);

      sites.push({ host, key, enabledTools });
    }

    return sites.sort((a, b) => a.host.localeCompare(b.host));
  }

  globalThis.MultitoolStorage = {
    CURRENT_SCHEMA_VERSION,
    getSiteConfig,
    saveSiteConfig,
    removeSiteConfig,
    getGlobalTemplate,
    saveGlobalTemplate,
    onSiteConfigChanged,
    getLocalVolume,
    saveLocalVolume,
    getSyncStats,
    listSavedSites
  };
})();