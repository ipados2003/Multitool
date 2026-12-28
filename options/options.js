const { TOOL_DEFINITIONS, getGlobalConfigKey } = globalThis.MultitoolShared;
const {
  getGlobalConfig,
  saveGlobalConfig,
  getSyncStats,
  listSavedSites,
  removeSiteConfig
} = globalThis.MultitoolStorage;
const { getToolUiMeta, createCommandListField } = globalThis.MultitoolUI;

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
let hasPendingGlobalSave = false;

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

function createGlobalFieldControl(toolId, field, value, onValueChange) {
  if (field.type === "commandList") {
    return createCommandListField({
      toolId,
      field,
      value,
      labelText: "Raccourcis clavier par défaut",
      emptyText: "Aucun raccourci par défaut configuré.",
      onValueChange
    });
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

async function persistGlobalConfig() {
  clearTimeout(globalSaveTimer);
  globalSaveTimer = null;
  hasPendingGlobalSave = false;

  try {
    setError("");
    await saveGlobalConfig(globalConfig);
    setStatus("Réglages généraux enregistrés sur votre compte");
    await loadStatsAndSites();
  } catch (err) {
    setError(err?.message || String(err));
  }
}

function scheduleGlobalSave(immediate) {
  clearTimeout(globalSaveTimer);
  hasPendingGlobalSave = true;

  if (immediate) {
    persistGlobalConfig();
  } else {
    globalSaveTimer = setTimeout(persistGlobalConfig, 250);
  }
}

window.addEventListener("pagehide", () => {
  if (hasPendingGlobalSave && globalConfig) {
    persistGlobalConfig();
  }
});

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
      const row = createGlobalFieldControl(
        tool.id,
        field,
        toolConfig[field.key],
        (key, nextVal, immediate) => {
          toolConfig[key] = nextVal;
          scheduleGlobalSave(immediate);
        }
      );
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

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === "sync" && getGlobalConfigKey() in changes && !hasPendingGlobalSave) {
    try {
      const freshGlobal = await getGlobalConfig();
      if (JSON.stringify(freshGlobal) !== JSON.stringify(globalConfig)) {
        globalConfig = freshGlobal;
        renderToolViews();
        selectView(activeViewId);
      }
    } catch (err) {
      setError(err?.message || String(err));
    }
  }

  if (areaName === "sync" || areaName === "local") {
    loadStatsAndSites();
  }
});

loadAll();