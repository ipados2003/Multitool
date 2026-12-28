const { TOOL_DEFINITIONS } = globalThis.MultitoolShared;
const {
  getGlobalConfig,
  saveGlobalConfig,
  getSyncStats,
  listSavedSites,
  removeSiteConfig
} = globalThis.MultitoolStorage;

// Placeholders d'icônes (identiques à popup.js, faciles à remplacer par tes images)
const TOOL_UI_META = {
  videoControl: {
    shortName: "Vidéo",
    icon: "▶"
  },
  imageControl: {
    shortName: "Images",
    icon: "🖼"
  }
};

function getToolUiMeta(tool) {
  return (
    TOOL_UI_META[tool.id] || {
      shortName: tool.name,
      icon: "★"
    }
  );
}

const versionTextEl = document.getElementById("versionText");
const sidebarNavEl = document.getElementById("sidebarNav");
const viewsContainerEl = document.getElementById("viewsContainer");
const sitesViewEl = document.getElementById("view-sites");

const bytesTextEl = document.getElementById("bytesText");
const bytesBarEl = document.getElementById("bytesBar");
const keysTextEl = document.getElementById("keysText");
const keysBarEl = document.getElementById("keysBar");
const sitesCountEl = document.getElementById("sitesCount");
const sitesListEl = document.getElementById("sitesList");
const searchInputEl = document.getElementById("searchInput");
const refreshBtnEl = document.getElementById("refreshBtn");
const statusEl = document.getElementById("status");
const errorEl = document.getElementById("error");

let allSites = [];
let globalConfig = null;
let activeViewId = TOOL_DEFINITIONS[0]?.id || "sites";
let statusTimer = null;
let globalSaveTimer = null;

if (versionTextEl) {
  const version = chrome.runtime?.getManifest?.()?.version || "1.0.0";
  versionTextEl.textContent = `v${version} • Réglages généraux`;
}

function setStatus(message) {
  statusEl.textContent = message;
  clearTimeout(statusTimer);
  if (message) {
    statusTimer = setTimeout(() => {
      statusEl.textContent = "";
    }, 2500);
  }
}

function setError(message) {
  errorEl.hidden = !message;
  errorEl.textContent = message || "";
}

function applyBarLevel(barEl, pct) {
  barEl.style.width = `${pct}%`;
  barEl.classList.toggle("is-warning", pct >= 70 && pct < 90);
  barEl.classList.toggle("is-danger", pct >= 90);
}

// ===== NAVIGATION ENTRE VUES SÉPARÉES =====

function selectView(viewId) {
  activeViewId = viewId;

  for (const btn of sidebarNavEl.querySelectorAll(".nav-btn")) {
    const isSelected = btn.dataset.viewId === activeViewId;
    btn.classList.toggle("is-active", isSelected);
    btn.setAttribute("aria-current", isSelected ? "page" : "false");
  }

  for (const section of viewsContainerEl.querySelectorAll(".view-section")) {
    section.hidden = section.dataset.viewId !== activeViewId;
  }

  if (sitesViewEl) {
    sitesViewEl.hidden = activeViewId !== "sites";
  }
}

function renderSidebarNav() {
  sidebarNavEl.replaceChildren();

  const defaultsLabel = document.createElement("p");
  defaultsLabel.className = "nav-section-label";
  defaultsLabel.textContent = "Réglages par défaut";
  sidebarNavEl.appendChild(defaultsLabel);

  for (const tool of TOOL_DEFINITIONS) {
    const meta = getToolUiMeta(tool);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "nav-btn";
    btn.dataset.viewId = tool.id;

    const icon = document.createElement("span");
    icon.className = "img-placeholder nav-icon";
    icon.textContent = meta.icon;
    icon.setAttribute("aria-hidden", "true");

    const text = document.createElement("span");
    text.textContent = meta.shortName;

    btn.append(icon, text);
    btn.addEventListener("click", () => selectView(tool.id));
    sidebarNavEl.appendChild(btn);
  }

  const manageLabel = document.createElement("p");
  manageLabel.className = "nav-section-label";
  manageLabel.textContent = "Gestion";
  sidebarNavEl.appendChild(manageLabel);

  const sitesBtn = document.createElement("button");
  sitesBtn.type = "button";
  sitesBtn.className = "nav-btn";
  sitesBtn.dataset.viewId = "sites";

  const sitesIcon = document.createElement("span");
  sitesIcon.className = "img-placeholder nav-icon";
  sitesIcon.textContent = "🌐";
  sitesIcon.setAttribute("aria-hidden", "true");

  const sitesText = document.createElement("span");
  sitesText.textContent = "Sites & Stockage";

  sitesBtn.append(sitesIcon, sitesText);
  sitesBtn.addEventListener("click", () => selectView("sites"));
  sidebarNavEl.appendChild(sitesBtn);
}

// ===== ÉDITEUR DE CONFIGURATION GLOBALE =====

const IGNORED_CAPTURE_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "NumLock",
  "ScrollLock",
  "Tab"
]);

function normalizeCapturedKey(key) {
  if (typeof key !== "string") return "";
  return key.length === 1 ? key.toLowerCase() : key;
}

function formatKeyLabel(key) {
  if (!key) return "Touche…";
  const specialLabels = {
    " ": "Espace",
    ArrowLeft: "←",
    ArrowRight: "→",
    ArrowUp: "↑",
    ArrowDown: "↓",
    Enter: "Entrée",
    Backspace: "Retour"
  };
  if (specialLabels[key]) return specialLabels[key];
  return key.length === 1 ? key.toUpperCase() : key;
}

function createGlobalCommandListField(field, value, onValueChange) {
  const commands = Array.isArray(field.commands) ? field.commands : [];
  const commandsById = new Map(commands.map((cmd) => [cmd.id, cmd]));
  const items = Array.isArray(value) ? value.map((e) => ({ ...e })) : [];

  const block = document.createElement("div");
  block.className = "option-block";

  const header = document.createElement("div");
  header.className = "option-block-header";

  const label = document.createElement("span");
  label.className = "option-label";
  label.textContent = "Raccourcis clavier par défaut";
  header.appendChild(label);

  const listEl = document.createElement("div");
  listEl.className = "bindings-list";

  const warningEl = document.createElement("p");
  warningEl.className = "bindings-warning";
  warningEl.hidden = true;

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "btn-add-full";
  addBtn.textContent = "+ Ajouter un raccourci";

  const groupCommandsByCategory = () => {
    const grouped = new Map();
    for (const cmd of commands) {
      const category = cmd.category || "Autres";
      if (!grouped.has(category)) grouped.set(category, []);
      grouped.get(category).push(cmd);
    }
    return grouped;
  };

  const getDuplicateKeys = () => {
    const counts = new Map();
    for (const entry of items) {
      const normalized = normalizeCapturedKey(entry.key);
      if (!normalized) continue;
      counts.set(normalized, (counts.get(normalized) || 0) + 1);
    }
    const duplicates = new Set();
    for (const [key, count] of counts) {
      if (count > 1) duplicates.add(key);
    }
    return duplicates;
  };

  const commit = (immediate) => {
    onValueChange(
      field.key,
      items.map((item) => ({ ...item })),
      immediate
    );
  };

  const renderRows = () => {
    listEl.replaceChildren();

    const duplicateKeys = getDuplicateKeys();
    if (duplicateKeys.size > 0) {
      const labels = Array.from(duplicateKeys).map(formatKeyLabel).join(", ");
      warningEl.textContent = `Attention : touche en double (${labels}) — seule la première action sera exécutée.`;
      warningEl.hidden = false;
    } else {
      warningEl.textContent = "";
      warningEl.hidden = true;
    }

    if (items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "bindings-empty";
      empty.textContent = "Aucun raccourci par défaut configuré.";
      listEl.appendChild(empty);
      return;
    }

    items.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "binding-row";

      // 1. Touche clavier (à gauche comme dans la popup)
      const keyBtn = document.createElement("button");
      keyBtn.type = "button";
      keyBtn.className = "binding-key";

      const updateKeyUI = (capturing) => {
        const isDup = !capturing && duplicateKeys.has(normalizeCapturedKey(item.key));
        keyBtn.classList.toggle("is-capturing", capturing);
        keyBtn.classList.toggle("is-empty", !capturing && !item.key);
        keyBtn.classList.toggle("is-duplicate", isDup);
        keyBtn.textContent = capturing ? "Appuyez…" : formatKeyLabel(item.key);
      };

      updateKeyUI(false);

      let captureCleanup = null;
      const stopCapture = () => {
        if (captureCleanup) {
          captureCleanup();
          captureCleanup = null;
        }
        updateKeyUI(false);
      };

      keyBtn.addEventListener("click", () => {
        if (captureCleanup) {
          stopCapture();
          return;
        }
        updateKeyUI(true);

        const onKeyDown = (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            stopCapture();
            return;
          }
          if (IGNORED_CAPTURE_KEYS.has(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          item.key = normalizeCapturedKey(event.key);
          stopCapture();
          renderRows();
          commit(true);
        };

        const onBlur = () => stopCapture();
        keyBtn.addEventListener("keydown", onKeyDown);
        keyBtn.addEventListener("blur", onBlur);

        captureCleanup = () => {
          keyBtn.removeEventListener("keydown", onKeyDown);
          keyBtn.removeEventListener("blur", onBlur);
        };
      });

      const arrow = document.createElement("span");
      arrow.className = "binding-arrow";
      arrow.textContent = "→";
      arrow.setAttribute("aria-hidden", "true");

      // 2. Action
      const cmdSelect = document.createElement("select");
      cmdSelect.className = "option-input binding-command";

      for (const [category, cmds] of groupCommandsByCategory()) {
        const optgroup = document.createElement("optgroup");
        optgroup.label = category;
        for (const cmd of cmds) {
          const opt = document.createElement("option");
          opt.value = cmd.id;
          opt.textContent = cmd.label;
          optgroup.appendChild(opt);
        }
        cmdSelect.appendChild(optgroup);
      }

      const initialCmd = commandsById.get(item.command) || commands[0];
      if (initialCmd) {
        item.command = initialCmd.id;
        cmdSelect.value = initialCmd.id;
      }

      // 3. Valeur numérique
      const floatInput = document.createElement("input");
      floatInput.type = "number";
      floatInput.step = "any";
      floatInput.className = "option-input binding-float";

      let lastValidFloat = 0;

      const syncFloatField = (cmdDef) => {
        const needsFloat = Boolean(cmdDef?.needsFloat);
        floatInput.hidden = !needsFloat;
        if (!needsFloat) {
          delete item.value;
          return;
        }
        if (cmdDef.min !== undefined) floatInput.min = String(cmdDef.min);
        else floatInput.removeAttribute("min");
        if (cmdDef.max !== undefined) floatInput.max = String(cmdDef.max);
        else floatInput.removeAttribute("max");
        if (cmdDef.placeholder) floatInput.placeholder = cmdDef.placeholder;

        const fallback = typeof cmdDef.defaultValue === "number" ? cmdDef.defaultValue : 0;
        const currentNum = Number(item.value);
        lastValidFloat = Number.isFinite(currentNum) ? currentNum : fallback;
        item.value = lastValidFloat;
        floatInput.value = String(lastValidFloat);
      };

      syncFloatField(initialCmd);

      const readFloatValue = () => {
        const cmdDef = commandsById.get(item.command);
        if (floatInput.value.trim() === "") return lastValidFloat;
        const parsed = Number(floatInput.value);
        if (!Number.isFinite(parsed)) return lastValidFloat;
        const min = cmdDef?.min ?? -Infinity;
        const max = cmdDef?.max ?? Infinity;
        lastValidFloat = Math.min(max, Math.max(min, parsed));
        return lastValidFloat;
      };

      floatInput.addEventListener("input", () => {
        item.value = readFloatValue();
        commit(false);
      });

      floatInput.addEventListener("change", () => {
        const normalized = readFloatValue();
        floatInput.value = String(normalized);
        item.value = normalized;
        commit(true);
      });

      cmdSelect.addEventListener("change", () => {
        const nextCmd = commandsById.get(cmdSelect.value);
        if (!nextCmd) return;
        item.command = nextCmd.id;
        syncFloatField(nextCmd);
        commit(true);
      });

      // 4. Supprimer
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "binding-remove";
      removeBtn.textContent = "×";
      removeBtn.title = "Supprimer";
      removeBtn.addEventListener("click", () => {
        stopCapture();
        items.splice(index, 1);
        renderRows();
        commit(true);
      });

      row.append(keyBtn, arrow, cmdSelect, floatInput, removeBtn);
      listEl.appendChild(row);
    });
  };

  addBtn.addEventListener("click", () => {
    const groupedCommands = groupCommandsByCategory();

    const modal = document.createElement("div");
    modal.className = "command-modal-overlay";

    const closeModal = () => {
      document.removeEventListener("keydown", onModalKeyDown, true);
      if (modal.parentNode) modal.parentNode.removeChild(modal);
    };

    const onModalKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      }
    };

    document.addEventListener("keydown", onModalKeyDown, true);

    const modalContent = document.createElement("div");
    modalContent.className = "command-modal";

    const modalTitle = document.createElement("h3");
    modalTitle.className = "command-modal-title";
    modalTitle.textContent = "Choisissez une action";

    const categoryList = document.createElement("div");
    categoryList.className = "command-category-list";

    const categoryOrder = ["Lecture", "Navigation", "Vitesse", "Volume", "Affichage", "Autres"];
    const sortedEntries = Array.from(groupedCommands.entries()).sort((a, b) => {
      const indexA = categoryOrder.indexOf(a[0]);
      const indexB = categoryOrder.indexOf(b[0]);
      return (indexA >= 0 ? indexA : 999) - (indexB >= 0 ? indexB : 999);
    });

    for (const [category, cmds] of sortedEntries) {
      const accordion = document.createElement("div");
      accordion.className = "command-accordion";

      const accordionBtn = document.createElement("button");
      accordionBtn.type = "button";
      accordionBtn.className = "accordion-btn";
      accordionBtn.textContent = `▶ ${category} (${cmds.length})`;

      const accordionContent = document.createElement("div");
      accordionContent.className = "accordion-content";
      accordionContent.style.display = "none";

      accordionBtn.addEventListener("click", () => {
        const isOpen = accordionContent.style.display !== "none";
        accordionContent.style.display = isOpen ? "none" : "block";
        accordionBtn.classList.toggle("is-open", !isOpen);
        accordionBtn.textContent = `${isOpen ? "▶" : "▼"} ${category} (${cmds.length})`;
      });

      for (const cmd of cmds) {
        const cmdBtn = document.createElement("button");
        cmdBtn.type = "button";
        cmdBtn.className = "command-option";
        cmdBtn.textContent = cmd.label;
        cmdBtn.addEventListener("click", () => {
          const nextItem = { command: cmd.id, key: "" };
          if (cmd.needsFloat) {
            nextItem.value = typeof cmd.defaultValue === "number" ? cmd.defaultValue : 0;
          }
          items.push(nextItem);
          renderRows();
          commit(true);
          closeModal();
        });
        accordionContent.appendChild(cmdBtn);
      }

      accordion.append(accordionBtn, accordionContent);
      categoryList.appendChild(accordion);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "command-modal-close";
    closeBtn.textContent = "Fermer";
    closeBtn.addEventListener("click", closeModal);

    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });

    modalContent.append(modalTitle, categoryList, closeBtn);
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
  });

  renderRows();
  block.append(header, listEl, warningEl, addBtn);
  return block;
}

function createGlobalFieldControl(field, value, onValueChange) {
  if (field.type === "commandList") {
    return createGlobalCommandListField(field, value, onValueChange);
  }

  const row = document.createElement("label");
  row.className = "option-row";

  const label = document.createElement("span");
  label.className = "option-label";
  label.textContent =
    field.type === "classPicker" ? "Cibler un type d'image (vide = toutes)" : field.label;

  let control;

  if (field.type === "checkbox") {
    control = document.createElement("input");
    control.type = "checkbox";
    control.className = "option-checkbox";
    control.checked = Boolean(value);
    control.addEventListener("change", () => {
      onValueChange(field.key, control.checked, true);
    });
  } else if (field.type === "select") {
    control = document.createElement("select");
    control.className = "option-input";
    for (const opt of field.options) {
      const optionEl = document.createElement("option");
      optionEl.value = opt.value;
      optionEl.textContent = opt.label;
      control.appendChild(optionEl);
    }
    control.value = String(value);
    control.addEventListener("change", () => {
      onValueChange(field.key, control.value, true);
    });
  } else {
    control = document.createElement("input");
    control.className = "option-input";
    control.type = field.type === "number" ? "number" : "text";
    if (field.min !== undefined) control.min = String(field.min);
    if (field.max !== undefined) control.max = String(field.max);
    if (field.step !== undefined) control.step = String(field.step);
    if (field.maxLength !== undefined) control.maxLength = field.maxLength;
    control.placeholder =
      field.type === "classPicker" ? "Toutes les images" : field.placeholder || "";
    control.value = String(value ?? "");

    let lastValid = value;
    const readValue = () => {
      if (field.type !== "number") return control.value.trim();
      if (control.value.trim() === "") return lastValid;
      const parsed = Number(control.value);
      if (!Number.isFinite(parsed)) return lastValid;
      const min = field.min ?? -Infinity;
      const max = field.max ?? Infinity;
      lastValid = Math.min(max, Math.max(min, parsed));
      return lastValid;
    };

    control.addEventListener("input", () => {
      onValueChange(field.key, readValue(), false);
    });
    control.addEventListener("change", () => {
      const normalized = readValue();
      control.value = String(normalized);
      onValueChange(field.key, normalized, true);
    });
  }

  row.append(label, control);
  return row;
}

function scheduleGlobalSave(immediate) {
  clearTimeout(globalSaveTimer);

  const persist = async () => {
    try {
      setError("");
      await saveGlobalConfig(globalConfig);
      setStatus("Réglages généraux enregistrés sur votre compte");
      await loadStatsAndSites();
    } catch (err) {
      setError(err?.message || String(err));
    }
  };

  if (immediate) {
    persist();
  } else {
    globalSaveTimer = setTimeout(persist, 250);
  }
}

function renderToolViews() {
  viewsContainerEl.replaceChildren();

  for (const tool of TOOL_DEFINITIONS) {
    const meta = getToolUiMeta(tool);
    const section = document.createElement("section");
    section.className = "view-section";
    section.dataset.viewId = tool.id;
    section.hidden = tool.id !== activeViewId;

    const header = document.createElement("header");
    header.className = "view-header";

    const headerLeft = document.createElement("div");
    headerLeft.className = "view-header-left";

    const icon = document.createElement("span");
    icon.className = "img-placeholder view-icon";
    icon.textContent = meta.icon;
    icon.setAttribute("aria-hidden", "true");

    const titleWrap = document.createElement("div");
    const title = document.createElement("h2");
    title.className = "view-title";
    title.textContent = tool.name;

    const desc = document.createElement("p");
    desc.className = "view-desc";
    desc.textContent = tool.description;

    titleWrap.append(title, desc);
    headerLeft.append(icon, titleWrap);
    header.appendChild(headerLeft);

    const banner = document.createElement("div");
    banner.className = "info-banner";
    banner.textContent =
      "☁ Ces réglages sont synchronisés sur votre compte et s'appliquent automatiquement à tous les sites où vous activez cet outil (sauf personnalisation sur un site précis).";

    const card = document.createElement("div");
    card.className = "card";

    const fieldsList = document.createElement("div");
    fieldsList.className = "fields-list";

    const toolConfig = globalConfig[tool.id];

    for (const field of tool.fields || []) {
      const row = createGlobalFieldControl(field, toolConfig[field.key], (key, nextVal, immediate) => {
        toolConfig[key] = nextVal;
        scheduleGlobalSave(immediate);
      });
      fieldsList.appendChild(row);
    }

    card.appendChild(fieldsList);
    section.append(header, banner, card);
    viewsContainerEl.appendChild(section);
  }
}

// ===== SITES & STOCKAGE =====

function renderSites() {
  const query = (searchInputEl.value || "").trim().toLowerCase();
  const filtered = query
    ? allSites.filter((s) => s.host.toLowerCase().includes(query))
    : allSites;

  sitesCountEl.textContent = String(allSites.length);
  sitesListEl.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = query
      ? "Aucun site ne correspond à votre recherche."
      : "Aucun site enregistré pour le moment.";
    sitesListEl.appendChild(empty);
    return;
  }

  for (const entry of filtered) {
    const row = document.createElement("div");
    row.className = "site-row";

    const info = document.createElement("div");

    const hostRow = document.createElement("div");
    hostRow.className = "site-host-row";

    const hostEl = document.createElement("span");
    hostEl.className = "site-host";
    hostEl.textContent = entry.host;
    hostRow.appendChild(hostEl);

    if (entry.hasSync) {
      const pill = document.createElement("span");
      pill.className = "scope-pill is-sync";
      pill.textContent = "☁ Mon compte";
      hostRow.appendChild(pill);
    }
    if (entry.hasLocal) {
      const pill = document.createElement("span");
      pill.className = "scope-pill is-local";
      pill.textContent = "💻 Juste ce PC";
      hostRow.appendChild(pill);
    }

    const toolsEl = document.createElement("div");
    toolsEl.className = "site-tools";
    toolsEl.textContent =
      entry.enabledTools.length > 0
        ? `Actifs : ${entry.enabledTools.join(", ")}`
        : "Réglages personnalisés enregistrés (aucun outil actif)";

    info.append(hostRow, toolsEl);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-danger";
    delBtn.textContent = "Supprimer";
    delBtn.addEventListener("click", async () => {
      try {
        setError("");
        await removeSiteConfig(entry.host);
        setStatus(`Réglages supprimés pour ${entry.host}`);
        await loadStatsAndSites();
      } catch (err) {
        setError(err?.message || String(err));
      }
    });

    row.append(info, delBtn);
    sitesListEl.appendChild(row);
  }
}

async function loadStatsAndSites() {
  try {
    setError("");
    const [stats, sites] = await Promise.all([getSyncStats(), listSavedSites()]);

    const kbUsed = (stats.bytesInUse / 1024).toFixed(1);
    const kbMax = (stats.maxBytes / 1024).toFixed(0);
    const bytesPct = Math.min(100, Math.round((stats.bytesInUse / stats.maxBytes) * 100));

    bytesTextEl.textContent = `${kbUsed} Ko / ${kbMax} Ko (${bytesPct}%)`;
    applyBarLevel(bytesBarEl, bytesPct);

    const keysPct = Math.min(100, Math.round((stats.keysCount / stats.maxKeys) * 100));
    keysTextEl.textContent = `${stats.keysCount} / ${stats.maxKeys} (${keysPct}%)`;
    applyBarLevel(keysBarEl, keysPct);

    allSites = sites;
    renderSites();
  } catch (err) {
    setError(err?.message || String(err));
  }
}

async function loadAll() {
  try {
    setError("");
    globalConfig = await getGlobalConfig();
    renderSidebarNav();
    renderToolViews();
    selectView(activeViewId);
    await loadStatsAndSites();
  } catch (err) {
    setError(err?.message || String(err));
  }
}

searchInputEl.addEventListener("input", renderSites);
refreshBtnEl.addEventListener("click", loadAll);

chrome.storage.onChanged.addListener((_, areaName) => {
  if (areaName === "sync" || areaName === "local") {
    loadStatsAndSites();
  }
});

loadAll();