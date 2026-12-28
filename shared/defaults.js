(() => {
  const TOOL_DEFINITIONS = [
    {
      id: "videoControl",
      name: "Contrôle vidéo",
      description: "Personnalise les raccourcis clavier et le contrôle des lecteurs vidéo.",
      defaultOptions: {
        enabled: false,
        bindings: []
      },
      fields: [
        {
          key: "bindings",
          label: "Raccourcis clavier",
          type: "commandList",
          addLabel: "+ Ajouter",
          commands: [
            {
              id: "togglePlay",
              label: "Lecture / Pause",
              category: "Lecture",
              needsFloat: false
            },
            {
              id: "seekForward",
              label: "Avancer",
              category: "Navigation",
              needsFloat: true,
              defaultValue: 5,
              min: 0.1,
              max: 3600,
              placeholder: "5"
            },
            {
              id: "seekBackward",
              label: "Reculer",
              category: "Navigation",
              needsFloat: true,
              defaultValue: 5,
              min: 0.1,
              max: 3600,
              placeholder: "5"
            },
            {
              id: "nextFrame",
              label: "Image suivante",
              category: "Navigation",
              needsFloat: false
            },
            {
              id: "prevFrame",
              label: "Image précédente",
              category: "Navigation",
              needsFloat: false
            },
            {
              id: "speedUp",
              label: "Accélérer",
              category: "Vitesse",
              needsFloat: true,
              defaultValue: 0.25,
              min: 0.05,
              max: 4,
              placeholder: "0.25"
            },
            {
              id: "speedDown",
              label: "Ralentir",
              category: "Vitesse",
              needsFloat: true,
              defaultValue: 0.25,
              min: 0.05,
              max: 4,
              placeholder: "0.25"
            },
            {
              id: "toggleSpeed",
              label: "Basculer vitesse",
              category: "Vitesse",
              needsFloat: true,
              defaultValue: 2,
              min: 0.1,
              max: 16,
              placeholder: "2"
            },
            {
              id: "resetSpeed",
              label: "Vitesse normale",
              category: "Vitesse",
              needsFloat: false
            },
            {
              id: "toggleMute",
              label: "Muet / Son",
              category: "Volume",
              needsFloat: false
            },
            {
              id: "volumeUp",
              label: "Volume +",
              category: "Volume",
              needsFloat: true,
              defaultValue: 10,
              min: 1,
              max: 100,
              placeholder: "10"
            },
            {
              id: "volumeDown",
              label: "Volume -",
              category: "Volume",
              needsFloat: true,
              defaultValue: 10,
              min: 1,
              max: 100,
              placeholder: "10"
            },
            {
              id: "setVolume",
              label: "Volume à",
              category: "Volume",
              needsFloat: true,
              defaultValue: 50,
              min: 0,
              max: 100,
              placeholder: "50"
            },
            {
              id: "toggleFullscreen",
              label: "Plein écran",
              category: "Affichage",
              needsFloat: false
            },
            {
              id: "togglePip",
              label: "Mini-lecteur",
              category: "Affichage",
              needsFloat: false
            }
          ]
        }
      ]
    },
    {
      id: "imageControl",
      name: "Contrôle des images",
      description: "Personnalise les interactions et le contrôle des images.",
      defaultOptions: {
        enabled: false,
        clickDirection: "leftUpRightDown",
        scrollDistance: 700,
        minImageSize: 150,
        targetClass: "",
        preventSiteClick: true
      },
      fields: [
        {
          key: "clickDirection",
          label: "Zones de clic",
          type: "select",
          options: [
            {
              value: "leftUpRightDown",
              label: "Gauche = Monter / Droite = Descendre"
            },
            {
              value: "leftDownRightUp",
              label: "Gauche = Descendre / Droite = Monter"
            },
            {
              value: "alwaysDown",
              label: "Tout clic = Descendre"
            },
            {
              value: "alwaysUp",
              label: "Tout clic = Monter"
            }
          ]
        },
        {
          key: "scrollDistance",
          label: "Distance de défilement (px)",
          type: "number",
          min: 50,
          max: 5000,
          step: 50,
          placeholder: "700"
        },
        {
          key: "minImageSize",
          label: "Taille minimale des images (px)",
          type: "number",
          min: 0,
          max: 2000,
          step: 10,
          placeholder: "150"
        },
        {
          key: "targetClass",
          label: "Classe CSS cible (vide = toutes)",
          type: "classPicker",
          maxLength: 500,
          placeholder: "ex: reader-img"
        },
        {
          key: "preventSiteClick",
          label: "Bloquer l'action native du site (liens, aperçu)",
          type: "checkbox"
        }
      ]
    }
  ];

  function getTopLevelHost() {
    try {
      const ancestorOrigins = window.location.ancestorOrigins;
      if (ancestorOrigins && ancestorOrigins.length > 0) {
        const topOrigin = ancestorOrigins[ancestorOrigins.length - 1];
        return new URL(topOrigin).hostname;
      }
    } catch {}
    return window.location.hostname || "";
  }

  function getGlobalConfigKey() {
    return "global:config";
  }

  function getSiteStorageKey(host) {
    return `site:${host}`;
  }

  function getLocalSiteStorageKey(host) {
    return `local_site:${host}`;
  }

  // Conservé pour la migration des anciens modèles globaux (v1 -> v2)
  function getGlobalStorageKey(toolId) {
    return `global_template:${toolId}`;
  }

  function cloneValue(value) {
    if (Array.isArray(value)) {
      return value.map((item) => (item && typeof item === "object" ? { ...item } : item));
    }
    if (value && typeof value === "object") {
      return { ...value };
    }
    return value;
  }

  function createDefaultSiteConfig() {
    const config = {};
    for (const tool of TOOL_DEFINITIONS) {
      const defaults = {};
      for (const [key, val] of Object.entries(tool.defaultOptions)) {
        defaults[key] = cloneValue(val);
      }
      config[tool.id] = defaults;
    }
    return config;
  }

  function clampNumber(value, min = -Infinity, max = Infinity) {
    return Math.min(max, Math.max(min, value));
  }

  function normalizeCommandList(rawList, field) {
    if (!Array.isArray(rawList)) return [];
    const commandsById = new Map((field.commands || []).map((cmd) => [cmd.id, cmd]));
    const normalized = [];

    for (const entry of rawList) {
      if (!entry || typeof entry !== "object") continue;
      const cmdDef = commandsById.get(entry.command);
      if (!cmdDef) continue;

      const key = typeof entry.key === "string" ? entry.key.slice(0, 32) : "";
      const item = { command: cmdDef.id, key };

      if (cmdDef.needsFloat) {
        const parsed = Number(entry.value);
        const fallback = typeof cmdDef.defaultValue === "number" ? cmdDef.defaultValue : 0;
        item.value = Number.isFinite(parsed)
          ? clampNumber(parsed, cmdDef.min, cmdDef.max)
          : fallback;
      }

      normalized.push(item);
    }

    return normalized;
  }

  function normalizeFieldValue(value, field) {
    if (value === undefined) return { valid: false };

    if (field.type === "commandList") {
      if (!Array.isArray(value)) return { valid: false };
      return { valid: true, value: normalizeCommandList(value, field) };
    }

    if (field.type === "number") {
      const num = Number(value);
      if (!Number.isFinite(num)) return { valid: false };
      return { valid: true, value: clampNumber(num, field.min, field.max) };
    }

    if (field.type === "checkbox") {
      if (typeof value !== "boolean") return { valid: false };
      return { valid: true, value };
    }

    if (field.type === "select") {
      const allowed = field.options.some((opt) => opt.value === value);
      if (!allowed) return { valid: false };
      return { valid: true, value };
    }

    if (typeof value === "string") {
      return { valid: true, value: value.slice(0, field.maxLength ?? 250) };
    }

    return { valid: false };
  }

  function isEqualFieldValue(a, b, fieldType) {
    if (fieldType === "commandList") {
      const listA = Array.isArray(a) ? a : [];
      const listB = Array.isArray(b) ? b : [];
      if (listA.length !== listB.length) return false;
      for (let i = 0; i < listA.length; i++) {
        if (
          listA[i]?.command !== listB[i]?.command ||
          listA[i]?.key !== listB[i]?.key ||
          listA[i]?.value !== listB[i]?.value
        ) {
          return false;
        }
      }
      return true;
    }

    if (fieldType === "checkbox") {
      return Boolean(a) === Boolean(b);
    }

    return a === b;
  }

  /**
   * Normalise une couche partielle (globalSync, siteSync ou siteLocal)
   * en ne gardant que les champs explicitement présents et valides.
   */
  function normalizeLayerConfig(rawLayer, { allowEnabled = true } = {}) {
    const normalized = {};
    if (!rawLayer || typeof rawLayer !== "object") return normalized;

    for (const tool of TOOL_DEFINITIONS) {
      const saved = rawLayer[tool.id];
      if (!saved || typeof saved !== "object") continue;

      const toolLayer = {};

      if (allowEnabled && typeof saved.enabled === "boolean") {
        toolLayer.enabled = saved.enabled;
      }

      for (const field of tool.fields || []) {
        if (!(field.key in saved)) continue;
        const result = normalizeFieldValue(saved[field.key], field);
        if (result.valid) {
          toolLayer[field.key] = result.value;
        }
      }

      if (Object.keys(toolLayer).length > 0) {
        normalized[tool.id] = toolLayer;
      }
    }

    return normalized;
  }

  /**
   * Résout la cascade champ par champ :
   * Défauts -> Global Sync -> Site Sync -> Site Local
   * Mode Opt-in : `enabled` ne vient jamais de Global Sync.
   */
  function resolveCascadeConfig(rawGlobalSync, rawSiteSync, rawSiteLocal) {
    const config = createDefaultSiteConfig();
    const sources = {};

    const globalSync = normalizeLayerConfig(rawGlobalSync, { allowEnabled: false });
    const siteSync = normalizeLayerConfig(rawSiteSync, { allowEnabled: true });
    const siteLocal = normalizeLayerConfig(rawSiteLocal, { allowEnabled: true });

    for (const tool of TOOL_DEFINITIONS) {
      const toolId = tool.id;
      const toolSources = { enabled: "default" };

      // 1. Activation (Opt-in : uniquement Site Sync puis Site Local)
      if (typeof siteSync[toolId]?.enabled === "boolean") {
        config[toolId].enabled = siteSync[toolId].enabled;
        toolSources.enabled = "site-sync";
      }
      if (typeof siteLocal[toolId]?.enabled === "boolean") {
        config[toolId].enabled = siteLocal[toolId].enabled;
        toolSources.enabled = "site-local";
      }

      // 2. Champs (cascade champ par champ)
      for (const field of tool.fields || []) {
        const key = field.key;
        toolSources[key] = "default";

        if (globalSync[toolId] && key in globalSync[toolId]) {
          config[toolId][key] = cloneValue(globalSync[toolId][key]);
          toolSources[key] = "global";
        }
        if (siteSync[toolId] && key in siteSync[toolId]) {
          config[toolId][key] = cloneValue(siteSync[toolId][key]);
          toolSources[key] = "site-sync";
        }
        if (siteLocal[toolId] && key in siteLocal[toolId]) {
          config[toolId][key] = cloneValue(siteLocal[toolId][key]);
          toolSources[key] = "site-local";
        }
      }

      sources[toolId] = toolSources;
    }

    return {
      config,
      sources,
      layers: {
        globalSync,
        siteSync,
        siteLocal
      }
    };
  }

  function mergeSiteConfig(rawConfig) {
    return resolveCascadeConfig(null, rawConfig, null).config;
  }

  function hasConfiguredOptions(toolOptions, toolDef) {
    if (!toolOptions || typeof toolOptions !== "object") return false;
    const defaults = toolDef.defaultOptions || {};
    for (const field of toolDef.fields || []) {
      const val = toolOptions[field.key];
      if (!isEqualFieldValue(val, defaults[field.key], field.type)) {
        return true;
      }
    }
    return false;
  }

  globalThis.MultitoolShared = {
    TOOL_DEFINITIONS,
    getTopLevelHost,
    getGlobalConfigKey,
    getSiteStorageKey,
    getLocalSiteStorageKey,
    getGlobalStorageKey,
    cloneValue,
    createDefaultSiteConfig,
    normalizeFieldValue,
    isEqualFieldValue,
    normalizeLayerConfig,
    resolveCascadeConfig,
    mergeSiteConfig,
    hasConfiguredOptions
  };
})();