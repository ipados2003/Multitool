const { TOOL_DEFINITIONS } = globalThis.MultitoolShared;
const { getSiteState, setSiteField, resetSiteField } = globalThis.MultitoolStorage;

// Placeholders d'icônes et noms courts pour les onglets (remplaçables par tes propres images)
const TOOL_UI_META = {
  videoControl: {
    shortName: "Vidéo",
    icon: "▶",
    viewLabel: "Vue Vidéo active"
  },
  imageControl: {
    shortName: "Images",
    icon: "🖼",
    viewLabel: "Vue Images active"
  }
};

function getToolUiMeta(tool) {
  return (
    TOOL_UI_META[tool.id] || {
      shortName: tool.name,
      icon: "★",
      viewLabel: `Vue ${tool.name} active`
    }
  );
}

async function getCurrentSiteInfo() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const url = tab?.url || "";

  if (!url) return { host: "", favIconUrl: "" };

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { host: "", favIconUrl: "" };
    }
    return {
      host: parsed.hostname,
      favIconUrl: typeof tab?.favIconUrl === "string" ? tab.favIconUrl : ""
    };
  } catch {
    return { host: "", favIconUrl: "" };
  }
}

function renderSiteFavicon(favIconUrl) {
  const container = document.getElementById("siteFavicon");
  if (!container) return;

  const isSupportedUrl =
    typeof favIconUrl === "string" &&
    (favIconUrl.startsWith("https://") ||
      favIconUrl.startsWith("http://") ||
      favIconUrl.startsWith("data:image/"));

  if (!isSupportedUrl) {
    container.textContent = "🌐";
    return;
  }

  const img = document.createElement("img");
  img.src = favIconUrl;
  img.alt = "";
  img.addEventListener("error", () => {
    container.textContent = "🌐";
  });

  container.replaceChildren(img);
}

function setError(message) {
  const el = document.getElementById("error");
  if (!el) return;
  el.hidden = false;
  el.textContent = message;
}

function clearError() {
  const el = document.getElementById("error");
  if (!el) return;
  el.hidden = true;
  el.textContent = "";
}

let statusTimer = null;
function setStatus(message) {
  const el = document.getElementById("status");
  if (!el) return;
  el.textContent = message;
  clearTimeout(statusTimer);
  if (message) {
    statusTimer = setTimeout(() => {
      el.textContent = "";
    }, 2000);
  }
}

function updateFooterMeta(activeTool) {
  const metaEl = document.getElementById("footerMeta");
  if (!metaEl) return;
  const version = chrome.runtime?.getManifest?.()?.version || "1.0.0";
  if (!activeTool) {
    metaEl.textContent = `Multitool v${version}`;
    return;
  }
  const ui = getToolUiMeta(activeTool);
  metaEl.textContent = `Multitool v${version} • ${ui.viewLabel}`;
}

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

function createSourceBadge(source) {
  if (source !== "site-sync" && source !== "site-local") return null;
  const badge = document.createElement("span");
  badge.className = "source-badge" + (source === "site-local" ? " is-local" : "");
  badge.textContent = source === "site-local" ? "Ce PC" : "Site";
  badge.title =
    source === "site-local"
      ? "Personnalisé uniquement sur cet appareil"
      : "Personnalisé pour ce site (synchronisé)";
  return badge;
}

function createResetButton(scope, onReset) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-reset";
  btn.textContent = "↺";
  btn.title =
    scope === "local"
      ? "Supprimer le réglage local (revenir à Mon compte)"
      : "Revenir au réglage général";
  btn.setAttribute("aria-label", btn.title);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onReset();
  });
  return btn;
}

function createCommandListField(toolId, field, value, meta, onValueChange, onResetField) {
  const commands = Array.isArray(field.commands) ? field.commands : [];
  const commandsById = new Map(commands.map((cmd) => [cmd.id, cmd]));

  const items = Array.isArray(value)
    ? value.map((entry) => ({ ...entry }))
    : [];

  const block = document.createElement("div");
  block.className = "option-block";
  block.dataset.toolId = toolId;
  block.dataset.fieldKey = field.key;

  const blockHeader = document.createElement("div");
  blockHeader.className = "option-block-header";

  const labelWrap = document.createElement("span");
  labelWrap.className = "option-label-wrap";

  const label = document.createElement("span");
  label.className = "option-label";
  label.textContent = "Raccourcis actifs";
  labelWrap.appendChild(label);

  const badge = createSourceBadge(meta.source);
  if (badge) labelWrap.appendChild(badge);

  blockHeader.appendChild(labelWrap);
  if (meta.canReset) {
    blockHeader.appendChild(createResetButton(meta.scope, () => onResetField(field.key)));
  }

  const listEl = document.createElement("div");
  listEl.className = "bindings-list";

  const warningEl = document.createElement("p");
  warningEl.className = "bindings-warning";
  warningEl.hidden = true;

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "btn-add-full";
  addBtn.textContent = "+ Ajouter un raccourci";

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

  const groupCommandsByCategory = () => {
    const grouped = new Map();
    for (const cmd of commands) {
      const category = cmd.category || "Autres";
      if (!grouped.has(category)) {
        grouped.set(category, []);
      }
      grouped.get(category).push(cmd);
    }
    return grouped;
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
      empty.textContent = "Aucun raccourci configuré pour le moment.";
      listEl.appendChild(empty);
      return;
    }

    items.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "binding-row";

      // 1. Touche clavier (à gauche comme sur la maquette)
      const keyBtn = document.createElement("button");
      keyBtn.type = "button";
      keyBtn.className = "binding-key";
      keyBtn.setAttribute("aria-label", "Touche associée");

      const updateKeyButtonUI = (capturing) => {
        const isDuplicate = !capturing && duplicateKeys.has(normalizeCapturedKey(item.key));
        keyBtn.classList.toggle("is-capturing", capturing);
        keyBtn.classList.toggle("is-empty", !capturing && !item.key);
        keyBtn.classList.toggle("is-duplicate", isDuplicate);
        keyBtn.textContent = capturing ? "Appuyez…" : formatKeyLabel(item.key);
        if (capturing) {
          keyBtn.title = "Appuyez sur une touche (Échap pour annuler)";
        } else if (isDuplicate) {
          keyBtn.title = "Attention : cette touche est déjà utilisée";
        } else {
          keyBtn.title = "Cliquer puis appuyer sur une touche";
        }
      };

      updateKeyButtonUI(false);

      let captureCleanup = null;
      const stopCapture = () => {
        if (captureCleanup) {
          captureCleanup();
          captureCleanup = null;
        }
        updateKeyButtonUI(false);
      };

      keyBtn.addEventListener("click", () => {
        if (captureCleanup) {
          stopCapture();
          return;
        }
        updateKeyButtonUI(true);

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

      // 2. Sélecteur de commande
      const cmdSelect = document.createElement("select");
      cmdSelect.className = "option-input binding-command";
      cmdSelect.setAttribute("aria-label", "Action");

      const groupedCommands = groupCommandsByCategory();
      for (const [category, cmds] of groupedCommands) {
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

      // 3. Valeur numérique (si nécessaire)
      const floatInput = document.createElement("input");
      floatInput.type = "number";
      floatInput.step = "any";
      floatInput.className = "option-input binding-float";
      floatInput.setAttribute("aria-label", "Valeur");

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
      removeBtn.setAttribute("aria-label", "Supprimer ce raccourci");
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
    modalTitle.textContent = "Choisissez une action";
    modalTitle.className = "command-modal-title";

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
  block.append(blockHeader, listEl, warningEl, addBtn);
  return block;
}

function createFieldControl(toolId, field, value, meta, onValueChange, onResetField) {
  if (field.type === "commandList") {
    return createCommandListField(toolId, field, value, meta, onValueChange, onResetField);
  }

  if (field.type === "classPicker") {
    const block = document.createElement("div");
    block.className = "option-block";

    const header = document.createElement("div");
    header.className = "option-block-header";

    const labelWrap = document.createElement("span");
    labelWrap.className = "option-label-wrap";

    const label = document.createElement("span");
    label.className = "option-label";
    label.textContent = "Cibler un type d'image (vide = toutes)";
    labelWrap.appendChild(label);

    const badge = createSourceBadge(meta.source);
    if (badge) labelWrap.appendChild(badge);

    header.appendChild(labelWrap);
    if (meta.canReset) {
      header.appendChild(createResetButton(meta.scope, () => onResetField(field.key)));
    }

    const controls = document.createElement("div");
    controls.className = "picker-row";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "option-input picker-input";
    input.placeholder = "Toutes les images";
    input.value = String(value ?? "");

    input.addEventListener("input", () => {
      onValueChange(field.key, input.value.trim(), false);
    });
    input.addEventListener("change", () => {
      onValueChange(field.key, input.value.trim(), true);
    });

    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "btn-pick";
    pickBtn.textContent = "🎯 Choisir";
    pickBtn.title = "Cliquer sur une image de la page pour la cibler";

    pickBtn.addEventListener("click", async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab?.id) return;
        await chrome.tabs.sendMessage(tab.id, {
          type: "MULTITOOL_START_IMAGE_PICKER",
          scope: meta.scope
        });
        window.close();
      } catch {
        setError("Rechargez la page avant d'utiliser le sélecteur d'image.");
      }
    });

    controls.append(input, pickBtn);
    block.append(header, controls);
    return block;
  }

  const row = document.createElement("label");
  row.className = "option-row";

  const labelWrap = document.createElement("span");
  labelWrap.className = "option-label-wrap";

  const label = document.createElement("span");
  label.className = "option-label";
  label.textContent = field.label;
  labelWrap.appendChild(label);

  const badge = createSourceBadge(meta.source);
  if (badge) labelWrap.appendChild(badge);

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
    if (field.placeholder) control.placeholder = field.placeholder;
    control.value = String(value ?? "");

    let lastValid = value;
    const readValue = () => {
      if (field.type !== "number") return control.value;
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

  control.dataset.toolId = toolId;
  control.dataset.fieldKey = field.key;

  const controlWrap = document.createElement("span");
  controlWrap.className = "option-control-wrap";
  controlWrap.appendChild(control);

  if (meta.canReset) {
    controlWrap.appendChild(createResetButton(meta.scope, () => onResetField(field.key)));
  }

  row.append(labelWrap, controlWrap);
  return row;
}

function createScopeBar(currentScope, onScopeChange) {
  const bar = document.createElement("div");
  bar.className = "scope-bar";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Où enregistrer les réglages");

  const scopes = [
    { id: "sync", icon: "☁", label: "Mon compte", title: "Synchronisé sur tous vos appareils" },
    { id: "local", icon: "💻", label: "Juste ce PC", title: "Uniquement sur cet ordinateur (prioritaire)" }
  ];

  for (const s of scopes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "scope-btn" + (currentScope === s.id ? " is-active" : "");
    btn.dataset.scope = s.id;
    btn.title = s.title;

    const icon = document.createElement("span");
    icon.className = "img-placeholder";
    icon.textContent = s.icon;
    icon.setAttribute("aria-hidden", "true");

    const text = document.createElement("span");
    text.textContent = s.label;

    btn.append(icon, text);
    btn.addEventListener("click", () => {
      if (currentScope !== s.id) {
        onScopeChange(s.id);
      }
    });
    bar.appendChild(btn);
  }

  return bar;
}

function renderToolTabs(
  tabsBar,
  panelsContainer,
  siteState,
  currentScope,
  initialActiveToolId,
  handlers
) {
  tabsBar.replaceChildren();
  panelsContainer.replaceChildren();

  if (TOOL_DEFINITIONS.length === 0) return;

  const { config, sources, layers } = siteState;
  const activeLayer = currentScope === "local" ? layers.siteLocal : layers.siteSync;

  let activeToolId = initialActiveToolId;
  if (!activeToolId || !TOOL_DEFINITIONS.some((t) => t.id === activeToolId)) {
    activeToolId = TOOL_DEFINITIONS[0].id;
    for (const tool of TOOL_DEFINITIONS) {
      if (config[tool.id]?.enabled) {
        activeToolId = tool.id;
        break;
      }
    }
  }

  const tabEntries = [];

  const selectTab = (toolId, focusTab = false) => {
    activeToolId = toolId;
    handlers.onActiveToolChange(toolId);

    const activeTool = TOOL_DEFINITIONS.find((t) => t.id === activeToolId);
    updateFooterMeta(activeTool);

    for (const entry of tabEntries) {
      const isSelected = entry.id === activeToolId;
      entry.tab.classList.toggle("is-active", isSelected);
      entry.tab.setAttribute("aria-selected", String(isSelected));
      entry.tab.tabIndex = isSelected ? 0 : -1;
      entry.panel.hidden = !isSelected;
      if (isSelected && focusTab) {
        entry.tab.focus();
      }
    }
  };

  for (const tool of TOOL_DEFINITIONS) {
    const uiMeta = getToolUiMeta(tool);
    const toolConfig = config[tool.id];
    const toolSources = sources[tool.id] || {};
    const toolActiveLayer = activeLayer[tool.id] || {};
    const isInitialActive = tool.id === activeToolId;

    // Onglet
    const tabBtn = document.createElement("button");
    tabBtn.type = "button";
    tabBtn.id = `tab-${tool.id}`;
    tabBtn.className =
      "tab-btn" +
      (toolConfig.enabled ? " is-enabled" : "") +
      (isInitialActive ? " is-active" : "");
    tabBtn.setAttribute("role", "tab");
    tabBtn.setAttribute("aria-selected", String(isInitialActive));
    tabBtn.setAttribute("aria-controls", `panel-${tool.id}`);
    tabBtn.tabIndex = isInitialActive ? 0 : -1;

    const tabIcon = document.createElement("span");
    tabIcon.className = "img-placeholder tab-icon";
    tabIcon.textContent = uiMeta.icon;
    tabIcon.setAttribute("aria-hidden", "true");

    const tabLabel = document.createElement("span");
    tabLabel.textContent = uiMeta.shortName;

    const dot = document.createElement("span");
    dot.className = "tab-dot";
    dot.setAttribute("aria-hidden", "true");

    tabBtn.append(tabIcon, tabLabel, dot);

    // Panneau dédié (1 seul visible à la fois)
    const card = document.createElement("article");
    card.id = `panel-${tool.id}`;
    card.className = "tool-card" + (toolConfig.enabled ? " is-enabled" : "");
    card.setAttribute("role", "tabpanel");
    card.setAttribute("aria-labelledby", tabBtn.id);
    card.hidden = !isInitialActive;

    const header = document.createElement("div");
    header.className = "tool-header";

    const headerLeft = document.createElement("div");
    headerLeft.className = "tool-header-left";

    // Placeholder d'icône de l'outil
    const iconBox = document.createElement("span");
    iconBox.className = "img-placeholder tool-icon-box";
    iconBox.textContent = uiMeta.icon;
    iconBox.setAttribute("aria-hidden", "true");

    const info = document.createElement("div");
    info.className = "tool-info";

    const title = document.createElement("h2");
    title.className = "tool-title";
    title.textContent = tool.name;

    const desc = document.createElement("p");
    desc.className = "tool-desc";
    desc.textContent = tool.description;

    info.append(title, desc);
    headerLeft.append(iconBox, info);

    const headerActions = document.createElement("div");
    headerActions.className = "tool-header-actions";

    if (currentScope === "local" && "enabled" in toolActiveLayer) {
      headerActions.appendChild(
        createResetButton("local", () => handlers.onFieldReset(tool.id, "enabled"))
      );
    }

    const switchLabel = document.createElement("label");
    switchLabel.className = "switch";

    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = Boolean(toolConfig.enabled);
    toggle.setAttribute("aria-label", `Activer ${tool.name}`);

    const slider = document.createElement("span");
    slider.className = "switch-slider";
    slider.setAttribute("aria-hidden", "true");

    switchLabel.append(toggle, slider);
    headerActions.appendChild(switchLabel);
    header.append(headerLeft, headerActions);
    card.appendChild(header);

    const fields = Array.isArray(tool.fields) ? tool.fields : [];

    if (fields.length > 0) {
      const disabledHint = document.createElement("p");
      disabledHint.className = "tool-disabled-hint";
      disabledHint.textContent = "Désactivé sur ce site — activez l'interrupteur pour régler cet outil.";
      disabledHint.hidden = Boolean(toolConfig.enabled);

      const optionsBox = document.createElement("div");
      optionsBox.className = "tool-options";
      optionsBox.hidden = !toolConfig.enabled;

      for (const field of fields) {
        const meta = {
          scope: currentScope,
          source: toolSources[field.key] || "default",
          canReset: field.key in toolActiveLayer
        };

        const controlRow = createFieldControl(
          tool.id,
          field,
          toolConfig[field.key],
          meta,
          (key, nextValue, immediate) => {
            handlers.onFieldChange(tool.id, key, nextValue, immediate);
          },
          (key) => {
            handlers.onFieldReset(tool.id, key);
          }
        );
        optionsBox.appendChild(controlRow);
      }

      card.append(disabledHint, optionsBox);
    }

    toggle.addEventListener("change", () => {
      handlers.onFieldChange(tool.id, "enabled", toggle.checked, true);
    });

    tabBtn.addEventListener("click", () => {
      selectTab(tool.id);
    });

    tabBtn.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const currentIndex = tabEntries.findIndex((entry) => entry.id === tool.id);
      const delta = event.key === "ArrowRight" ? 1 : -1;
      const nextIndex = (currentIndex + delta + tabEntries.length) % tabEntries.length;
      selectTab(tabEntries[nextIndex].id, true);
    });

    tabsBar.appendChild(tabBtn);
    panelsContainer.appendChild(card);
    tabEntries.push({ id: tool.id, tab: tabBtn, panel: card });
  }

  const initialTool = TOOL_DEFINITIONS.find((t) => t.id === activeToolId);
  updateFooterMeta(initialTool);
}

(async () => {
  try {
    const manageSitesBtn = document.getElementById("manageSitesBtn");
    if (manageSitesBtn) {
      manageSitesBtn.addEventListener("click", () => {
        chrome.runtime.openOptionsPage();
      });
    }

    const { host: site, favIconUrl } = await getCurrentSiteInfo();
    const urlEl = document.getElementById("pageUrl");
    const sitePillEl = document.getElementById("sitePill");
    const scopeBarContainerEl = document.getElementById("scopeBarContainer");
    const toolsSectionEl = document.getElementById("toolsSection");
    const tabsBarEl = document.getElementById("tabsBar");
    const tabPanelsEl = document.getElementById("tabPanels");

    if (!site) {
      if (urlEl) urlEl.textContent = "Page non gérée";
      if (sitePillEl) sitePillEl.classList.add("is-invalid");
      updateFooterMeta(null);
      setError("Ouvrez un site web (http/https) pour utiliser Multitool.");
      return;
    }

    if (urlEl) {
      urlEl.textContent = site;
      renderSiteFavicon(favIconUrl);
    }

    let currentScope = "sync";
    let activeToolId = null;
    let siteState = await getSiteState(site);

    const pendingTimers = new Map();

    const rerender = () => {
      if (!tabsBarEl || !tabPanelsEl) return;
      renderToolTabs(tabsBarEl, tabPanelsEl, siteState, currentScope, activeToolId, {
        onActiveToolChange: (id) => {
          activeToolId = id;
        },
        onFieldChange: (toolId, fieldKey, nextValue, immediate) => {
          const timerKey = `${currentScope}:${toolId}:${fieldKey}`;
          clearTimeout(pendingTimers.get(timerKey));

          const doWrite = async () => {
            pendingTimers.delete(timerKey);
            clearError();
            try {
              await setSiteField(site, currentScope, toolId, fieldKey, nextValue);
              siteState = await getSiteState(site);
              if (immediate) {
                rerender();
              }
              setStatus(
                currentScope === "local"
                  ? "Enregistré uniquement sur ce PC"
                  : "Enregistré sur votre compte"
              );
            } catch (e) {
              setError(e?.message || String(e));
            }
          };

          if (immediate) {
            doWrite();
          } else {
            pendingTimers.set(timerKey, setTimeout(doWrite, 250));
          }
        },
        onFieldReset: async (toolId, fieldKey) => {
          clearError();
          try {
            await resetSiteField(site, currentScope, toolId, fieldKey);
            siteState = await getSiteState(site);
            rerender();
            setStatus("Réglage réinitialisé");
          } catch (e) {
            setError(e?.message || String(e));
          }
        }
      });
    };

    const mountScopeBar = () => {
      if (!scopeBarContainerEl) return;
      scopeBarContainerEl.replaceChildren(
        createScopeBar(currentScope, (nextScope) => {
          currentScope = nextScope;
          mountScopeBar();
          rerender();
        })
      );
    };

    mountScopeBar();

    if (toolsSectionEl && tabsBarEl && tabPanelsEl) {
      rerender();
      toolsSectionEl.hidden = false;
    }
  } catch (e) {
    setError("Erreur : " + (e && e.message ? e.message : String(e)));
  }
})();