(() => {
  const TOOL_DEFINITIONS = [
    {
      id: "videoControl",
      name: "Contrôle vidéo",
      description: "Personnalise les raccourcis clavier et le contrôle des lecteurs vidéo.",
      defaultOptions: {
        enabled: false,
        persistentVolume: null,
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
          key: "targetClass",
          label: "Classe CSS cible (vide = toutes)",
          type: "classPicker",
          maxLength: 5000,
          placeholder: "ex: reader-img"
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

  function getSiteStorageKey(host) {
    return `site:${host}`;
  }

  function getGlobalStorageKey(toolId) {
    return `global_template:${toolId}`;
  }

  function cloneDefaultValue(value) {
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
        defaults[key] = cloneDefaultValue(val);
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

  function mergeSiteConfig(rawConfig) {
    const base = createDefaultSiteConfig();
    if (!rawConfig || typeof rawConfig !== "object") {
      return base;
    }

    for (const tool of TOOL_DEFINITIONS) {
      const saved = rawConfig[tool.id];
      if (!saved || typeof saved !== "object") continue;

      const merged = { ...base[tool.id] };
      merged.enabled = Boolean(saved.enabled);

      if (saved.persistentVolume === null) {
        merged.persistentVolume = null;
      } else if (saved.persistentVolume !== undefined) {
        const pv = Number(saved.persistentVolume);
        if (Number.isFinite(pv)) {
          merged.persistentVolume = clampNumber(pv, 0, 1);
        }
      }

      for (const field of tool.fields || []) {
        const value = saved[field.key];
        if (field.type === "commandList") {
          merged[field.key] = normalizeCommandList(value, field);
        } else if (field.type === "number") {
          const num = Number(value);
          if (Number.isFinite(num)) {
            merged[field.key] = clampNumber(num, field.min, field.max);
          }
        } else if (field.type === "checkbox") {
          if (typeof value === "boolean") {
            merged[field.key] = value;
          }
        } else if (field.type === "select") {
          const allowed = field.options.some((opt) => opt.value === value);
          if (allowed) {
            merged[field.key] = value;
          }
        } else if (typeof value === "string") {
          merged[field.key] = value.slice(0, field.maxLength ?? 250);
        }
      }

      base[tool.id] = merged;
    }

    return base;
  }

  function hasConfiguredOptions(toolOptions, toolDef) {
    if (!toolOptions || typeof toolOptions !== "object") return false;
    const defaults = toolDef.defaultOptions || {};
    for (const field of toolDef.fields || []) {
      const val = toolOptions[field.key];
      if (field.type === "commandList") {
        if (Array.isArray(val) && val.length > 0) return true;
      } else if (field.type === "checkbox") {
        if (Boolean(val) !== Boolean(defaults[field.key])) return true;
      } else if (val !== undefined && val !== null && val !== "" && val !== defaults[field.key]) {
        return true;
      }
    }
    return false;
  }

  globalThis.MultitoolShared = {
    TOOL_DEFINITIONS,
    getTopLevelHost,
    getSiteStorageKey,
    getGlobalStorageKey,
    hasConfiguredOptions,
    createDefaultSiteConfig,
    mergeSiteConfig
  };
})();