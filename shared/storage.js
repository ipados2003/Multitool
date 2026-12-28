(() => {
  const {
    TOOL_DEFINITIONS,
    getGlobalConfigKey,
    getSiteStorageKey,
    getLocalSiteStorageKey,
    getGlobalStorageKey,
    isEqualFieldValue,
    normalizeLayerConfig,
    resolveCascadeConfig
  } = globalThis.MultitoolShared;

  const CURRENT_SCHEMA_VERSION = 2;
  const MIGRATION_FLAG_KEY = "meta:v2_migrated";
  const SYNC_MAX_BYTES = chrome.storage.sync.QUOTA_BYTES || 102400;
  const SYNC_MAX_KEYS = chrome.storage.sync.MAX_ITEMS || 512;

  const hostWriteQueues = new Map();

  function getLocalVolumeKey(host) {
    return `vol:${host}`;
  }

  /**
   * Sérialise les écritures par domaine pour éviter qu'une écriture
   * simultanée n'écrase un autre champ modifié au même instant.
   */
  function enqueueHostWrite(host, task) {
    const prev = hostWriteQueues.get(host) || Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    const tracked = next.finally(() => {
      if (hostWriteQueues.get(host) === tracked) {
        hostWriteQueues.delete(host);
      }
    });
    hostWriteQueues.set(host, tracked);
    return next;
  }

  // ===== 1. VERSIONING & MIGRATION =====

  function migrateSiteLayer(rawLayer) {
    if (!rawLayer || typeof rawLayer !== "object") return {};

    const version = Number(rawLayer.v) || 0;
    const migrated = { ...rawLayer };

    if (version < 1) {
      if (migrated.videoControl && "persistentVolume" in migrated.videoControl) {
        const { persistentVolume, ...rest } = migrated.videoControl;
        migrated.videoControl = rest;
      }
    }

    return normalizeLayerConfig(migrated, { allowEnabled: true });
  }

  function migrateGlobalLayer(rawLayer) {
    if (!rawLayer || typeof rawLayer !== "object") return {};
    return normalizeLayerConfig(rawLayer, { allowEnabled: false });
  }

  /**
   * Migre une seule fois les anciens modèles `global_template:<toolId>` (v1)
   * vers `global:config` (v2) puis supprime les clés legacy pour libérer le quota.
   */
  async function migrateLegacyGlobalOnce() {
    const flagRes = await chrome.storage.local.get(MIGRATION_FLAG_KEY);
    if (flagRes[MIGRATION_FLAG_KEY]) return null;

    const legacyKeys = TOOL_DEFINITIONS.map((t) => getGlobalStorageKey(t.id));
    const legacyRes = await chrome.storage.sync.get(legacyKeys);
    const foundKeys = [];
    const migrated = {};

    for (const tool of TOOL_DEFINITIONS) {
      const key = getGlobalStorageKey(tool.id);
      if (!(key in legacyRes)) continue;
      foundKeys.push(key);

      const legacyVal = legacyRes[key];
      if (Array.isArray(legacyVal) && legacyVal.length > 0) {
        const listField = (tool.fields || []).find((f) => f.type === "commandList");
        if (listField) {
          migrated[tool.id] = { [listField.key]: legacyVal };
        }
      }
    }

    let migratedGlobal = null;
    if (foundKeys.length > 0) {
      const cleanGlobal = migrateGlobalLayer(migrated);
      if (Object.keys(cleanGlobal).length > 0) {
        await withSyncRetry(() =>
          chrome.storage.sync.set({
            [getGlobalConfigKey()]: { ...cleanGlobal, v: CURRENT_SCHEMA_VERSION }
          })
        );
        migratedGlobal = cleanGlobal;
      }
      await withSyncRetry(() => chrome.storage.sync.remove(foundKeys));
    }

    await chrome.storage.local.set({ [MIGRATION_FLAG_KEY]: true });
    return migratedGlobal;
  }

  async function readRawGlobalConfig() {
    const globalKey = getGlobalConfigKey();
    const res = await chrome.storage.sync.get(globalKey);
    if (res[globalKey]) {
      return res[globalKey];
    }
    return migrateLegacyGlobalOnce();
  }

  // ===== 2. GESTION DES ERREURS DE QUOTA & RETRY =====

  function formatStorageError(err) {
    const msg = err?.message || String(err);
    if (msg.includes("QUOTA_BYTES_PER_ITEM")) {
      return "Configuration trop volumineuse pour ce site (limite de 8 Ko atteinte).";
    }
    if (msg.includes("QUOTA_BYTES")) {
      return "Espace de synchronisation plein (100 Ko). Supprimez d'anciens sites.";
    }
    if (msg.includes("MAX_ITEMS")) {
      return "Limite de 512 clés synchronisées atteinte. Supprimez d'anciens sites.";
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

  // ===== 3. CONFIGURATION GLOBALE (SYNC) =====

  function buildGlobalDiff(config) {
    const diff = {};

    for (const tool of TOOL_DEFINITIONS) {
      const toolConfig = config?.[tool.id];
      if (!toolConfig) continue;

      const defaults = tool.defaultOptions || {};
      const toolDiff = {};

      for (const field of tool.fields || []) {
        if (!(field.key in toolConfig)) continue;
        const val = toolConfig[field.key];
        if (!isEqualFieldValue(val, defaults[field.key], field.type)) {
          toolDiff[field.key] = val;
        }
      }

      if (Object.keys(toolDiff).length > 0) {
        diff[tool.id] = toolDiff;
      }
    }

    return normalizeLayerConfig(diff, { allowEnabled: false });
  }

  async function getGlobalConfig() {
    const rawGlobal = await readRawGlobalConfig();
    const globalLayer = migrateGlobalLayer(rawGlobal);
    return resolveCascadeConfig(globalLayer, null, null).config;
  }

  async function saveGlobalConfig(config) {
    const globalKey = getGlobalConfigKey();
    const diff = buildGlobalDiff(config);

    if (Object.keys(diff).length === 0) {
      await withSyncRetry(() => chrome.storage.sync.remove(globalKey));
      return { removed: true };
    }

    await withSyncRetry(() =>
      chrome.storage.sync.set({
        [globalKey]: { ...diff, v: CURRENT_SCHEMA_VERSION }
      })
    );
    return { removed: false };
  }

  // ===== 4. CONFIGURATION PAR SITE (CASCADE SYNC + LOCAL) =====

  function cleanLayerForSave(rawLayer, scope) {
    const normalized = normalizeLayerConfig(rawLayer, { allowEnabled: true });
    const cleaned = {};

    for (const [toolId, toolLayer] of Object.entries(normalized)) {
      const nextTool = { ...toolLayer };

      // En mode Opt-in, `enabled: false` en sync est identique au défaut : inutile de le stocker.
      // En local, on conserve `enabled: false` car il peut désactiver un outil activé en sync.
      if (scope === "sync" && nextTool.enabled === false) {
        delete nextTool.enabled;
      }

      if (Object.keys(nextTool).length > 0) {
        cleaned[toolId] = nextTool;
      }
    }

    return cleaned;
  }

  async function getSiteState(host) {
    const globalKey = getGlobalConfigKey();
    const siteKey = getSiteStorageKey(host);
    const localKey = getLocalSiteStorageKey(host);

    const [syncRes, localRes] = await Promise.all([
      chrome.storage.sync.get([globalKey, siteKey]),
      chrome.storage.local.get(localKey)
    ]);

    const rawGlobal = syncRes[globalKey] ?? (await migrateLegacyGlobalOnce());
    const globalLayer = migrateGlobalLayer(rawGlobal);
    const siteSyncLayer = migrateSiteLayer(syncRes[siteKey]);
    const siteLocalLayer = migrateSiteLayer(localRes[localKey]);

    return resolveCascadeConfig(globalLayer, siteSyncLayer, siteLocalLayer);
  }

  async function getSiteConfig(host) {
    const state = await getSiteState(host);
    return state.config;
  }

  async function saveSiteLayerUnlocked(host, scope, rawLayer) {
    const cleaned = cleanLayerForSave(rawLayer, scope);
    const isEmpty = Object.keys(cleaned).length === 0;

    if (scope === "local") {
      const localKey = getLocalSiteStorageKey(host);
      if (isEmpty) {
        await chrome.storage.local.remove(localKey);
        return { removed: true };
      }
      await chrome.storage.local.set({
        [localKey]: { ...cleaned, v: CURRENT_SCHEMA_VERSION }
      });
      return { removed: false };
    }

    const siteKey = getSiteStorageKey(host);
    if (isEmpty) {
      await withSyncRetry(() => chrome.storage.sync.remove(siteKey));
      return { removed: true };
    }

    await withSyncRetry(() =>
      chrome.storage.sync.set({
        [siteKey]: { ...cleaned, v: CURRENT_SCHEMA_VERSION }
      })
    );
    return { removed: false };
  }

  function saveSiteLayer(host, scope, rawLayer) {
    return enqueueHostWrite(host, () => saveSiteLayerUnlocked(host, scope, rawLayer));
  }

  function setSiteField(host, scope, toolId, fieldKey, value) {
    return enqueueHostWrite(host, async () => {
      const state = await getSiteState(host);
      const targetLayer =
        scope === "local" ? { ...state.layers.siteLocal } : { ...state.layers.siteSync };

      targetLayer[toolId] = {
        ...(targetLayer[toolId] || {}),
        [fieldKey]: value
      };

      return saveSiteLayerUnlocked(host, scope, targetLayer);
    });
  }

  function resetSiteField(host, scope, toolId, fieldKey) {
    return enqueueHostWrite(host, async () => {
      const state = await getSiteState(host);
      const targetLayer =
        scope === "local" ? { ...state.layers.siteLocal } : { ...state.layers.siteSync };

      if (targetLayer[toolId] && fieldKey in targetLayer[toolId]) {
        const nextTool = { ...targetLayer[toolId] };
        delete nextTool[fieldKey];
        if (Object.keys(nextTool).length > 0) {
          targetLayer[toolId] = nextTool;
        } else {
          delete targetLayer[toolId];
        }
      }

      return saveSiteLayerUnlocked(host, scope, targetLayer);
    });
  }

  function removeSiteConfig(host) {
    return enqueueHostWrite(host, async () => {
      const siteKey = getSiteStorageKey(host);
      const localKey = getLocalSiteStorageKey(host);

      await Promise.all([
        withSyncRetry(() => chrome.storage.sync.remove(siteKey)),
        chrome.storage.local.remove([localKey, getLocalVolumeKey(host)])
      ]);
    });
  }

  function onSiteConfigChanged(host, callback) {
    const globalKey = getGlobalConfigKey();
    const siteKey = getSiteStorageKey(host);
    const localKey = getLocalSiteStorageKey(host);

    const listener = (changes, areaName) => {
      const syncChanged =
        areaName === "sync" && (globalKey in changes || siteKey in changes);
      const localChanged = areaName === "local" && localKey in changes;

      if (syncChanged || localChanged) {
        getSiteConfig(host)
          .then(callback)
          .catch((err) => {
            console.error("[Multitool:storage] Erreur rechargement config :", err);
          });
      }
    };

    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }

  // ===== 5. VOLUME VIDÉO PERSISTANT (LOCAL UNIQUEMENT) =====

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
    const [syncData, localData] = await Promise.all([
      chrome.storage.sync.get(null),
      chrome.storage.local.get(null)
    ]);

    const hostsMap = new Map();

    for (const [key, value] of Object.entries(syncData || {})) {
      if (!key.startsWith("site:")) continue;
      const host = key.slice(5);
      hostsMap.set(host, {
        host,
        hasSync: true,
        hasLocal: false,
        syncLayer: migrateSiteLayer(value),
        localLayer: {}
      });
    }

    for (const [key, value] of Object.entries(localData || {})) {
      if (!key.startsWith("local_site:")) continue;
      const host = key.slice(11);
      const existing = hostsMap.get(host) || {
        host,
        hasSync: false,
        hasLocal: false,
        syncLayer: {},
        localLayer: {}
      };
      existing.hasLocal = true;
      existing.localLayer = migrateSiteLayer(value);
      hostsMap.set(host, existing);
    }

    const sites = [];
    for (const entry of hostsMap.values()) {
      const resolved = resolveCascadeConfig(null, entry.syncLayer, entry.localLayer).config;
      const enabledTools = TOOL_DEFINITIONS
        .filter((tool) => Boolean(resolved[tool.id]?.enabled))
        .map((tool) => tool.name);

      sites.push({
        host: entry.host,
        hasSync: entry.hasSync,
        hasLocal: entry.hasLocal,
        enabledTools
      });
    }

    return sites.sort((a, b) => a.host.localeCompare(b.host));
  }

  globalThis.MultitoolStorage = {
    getGlobalConfig,
    saveGlobalConfig,
    getSiteState,
    getSiteConfig,
    saveSiteLayer,
    setSiteField,
    resetSiteField,
    removeSiteConfig,
    onSiteConfigChanged,
    getLocalVolume,
    saveLocalVolume,
    getSyncStats,
    listSavedSites
  };
})();