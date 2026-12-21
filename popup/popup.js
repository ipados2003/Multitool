const {
  TOOL_DEFINITIONS,
  getSiteStorageKey,
  getGlobalStorageKey,
  hasConfiguredOptions,
  mergeSiteConfig
} = globalThis.MultitoolShared;

async function getCurrentSiteHost() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const url = tab?.url || "";

  if (!url) return "";

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.hostname;
  } catch {
    return "";
  }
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

async function loadSiteConfig(siteKey) {
  const result = await chrome.storage.sync.get(siteKey);
  const rawConfig = result[siteKey];
  return mergeSiteConfig(rawConfig);
}

function isDefaultSiteConfig(config) {
  return TOOL_DEFINITIONS.every((tool) => {
    const toolConfig = config?.[tool.id];
    if (!toolConfig) return true;
    return !toolConfig.enabled && !hasConfiguredOptions(toolConfig, tool);
  });
}

async function saveSiteConfig(siteKey, config) {
  if (isDefaultSiteConfig(config)) {
    await chrome.storage.sync.remove(siteKey);
    return;
  }

  if (config?.videoControl) {
    const latest = await chrome.storage.sync.get(siteKey);
    const latestVol = latest?.[siteKey]?.videoControl?.persistentVolume;
    if (Number.isFinite(latestVol)) {
      config.videoControl.persistentVolume = latestVol;
    }
  }
  await chrome.storage.sync.set({ [siteKey]: config });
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

function createCommandListField(toolId, field, value, onValueChange) {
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

  const label = document.createElement("span");
  label.className = "option-label";
  label.textContent = field.label;

  const headerActions = document.createElement("div");
  headerActions.className = "block-header-actions";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "btn-header-action";
  copyBtn.textContent = "📋 Copier";
  copyBtn.title = "Enregistrer ces raccourcis comme modèle global synchronisé";

  const pasteBtn = document.createElement("button");
  pasteBtn.type = "button";
  pasteBtn.className = "btn-header-action";
  pasteBtn.textContent = "📥 Coller";
  pasteBtn.title = "Coller les raccourcis depuis le modèle global synchronisé";

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "btn-add";
  addBtn.textContent = field.addLabel || "+ Ajouter";

  headerActions.append(copyBtn, pasteBtn, addBtn);
  blockHeader.append(label, headerActions);

  const listEl = document.createElement("div");
  listEl.className = "bindings-list";

  const warningEl = document.createElement("p");
  warningEl.className = "bindings-warning";
  warningEl.hidden = true;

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
      warningEl.textContent = `Attention : touche en double (${labels}) — seule la première commande sera exécutée.`;
      warningEl.hidden = false;
    } else {
      warningEl.textContent = "";
      warningEl.hidden = true;
    }

    if (items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "bindings-empty";
      empty.textContent = "Aucune commande configurée.";
      listEl.appendChild(empty);
      return;
    }

    items.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "binding-row";

      const cmdSelect = document.createElement("select");
      cmdSelect.className = "option-input binding-command";
      cmdSelect.setAttribute("aria-label", "Commande");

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
          keyBtn.title = "Attention : cette touche est déjà assignée à une autre commande";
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
          if (IGNORED_CAPTURE_KEYS.has(event.key)) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          item.key = normalizeCapturedKey(event.key);
          stopCapture();
          renderRows();
          commit(true);
        };

        const onBlur = () => {
          stopCapture();
        };

        keyBtn.addEventListener("keydown", onKeyDown);
        keyBtn.addEventListener("blur", onBlur);

        captureCleanup = () => {
          keyBtn.removeEventListener("keydown", onKeyDown);
          keyBtn.removeEventListener("blur", onBlur);
        };
      });

      const floatInput = document.createElement("input");
      floatInput.type = "number";
      floatInput.step = "any";
      floatInput.className = "option-input binding-float";
      floatInput.setAttribute("aria-label", "Valeur décimale");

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

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "binding-remove";
      removeBtn.textContent = "×";
      removeBtn.title = "Supprimer";
      removeBtn.setAttribute("aria-label", "Supprimer cette commande");
      removeBtn.addEventListener("click", () => {
        stopCapture();
        items.splice(index, 1);
        renderRows();
        commit(true);
      });

      row.append(cmdSelect, keyBtn, floatInput, removeBtn);
      listEl.appendChild(row);
    });
  };

  addBtn.addEventListener("click", () => {
    const groupedCommands = new Map();
    for (const cmd of commands) {
      const category = cmd.category || "Autres";
      if (!groupedCommands.has(category)) {
        groupedCommands.set(category, []);
      }
      groupedCommands.get(category).push(cmd);
    }

    const modal = document.createElement("div");
    modal.className = "command-modal-overlay";

    const closeModal = () => {
      document.removeEventListener("keydown", onModalKeyDown, true);
      if (modal.parentNode) {
        modal.parentNode.removeChild(modal);
      }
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
    modalTitle.textContent = "Sélectionnez une commande";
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
      if (e.target === modal) {
        closeModal();
      }
    });

    modalContent.append(modalTitle, categoryList, closeBtn);
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
  });

  copyBtn.addEventListener("click", async () => {
    try {
      const templateKey = getGlobalStorageKey(toolId);
      const toSave = items.map((item) => ({ ...item }));
      await chrome.storage.sync.set({ [templateKey]: toSave });
      setStatus("Raccourcis copiés dans le modèle synchronisé");
    } catch (e) {
      setError("Erreur lors de la copie : " + (e?.message || String(e)));
    }
  });

  pasteBtn.addEventListener("click", async () => {
    try {
      const templateKey = getGlobalStorageKey(toolId);
      const res = await chrome.storage.sync.get(templateKey);
      const saved = res[templateKey];

      if (!Array.isArray(saved) || saved.length === 0) {
        setStatus("Aucun modèle enregistré pour cet outil");
        return;
      }

      items.length = 0;
      for (const entry of saved) {
        if (entry && typeof entry === "object" && entry.command) {
          items.push({ ...entry });
        }
      }

      renderRows();
      commit(true);
      setStatus("Raccourcis collés depuis le modèle synchronisé");
    } catch (e) {
      setError("Erreur lors du collage : " + (e?.message || String(e)));
    }
  });

  renderRows();
  block.append(blockHeader, listEl, warningEl);
  return block;
}

function createFieldControl(toolId, field, value, onValueChange) {
  if (field.type === "commandList") {
    return createCommandListField(toolId, field, value, onValueChange);
  }
  if (field.type === "classPicker") {
    const block = document.createElement("div");
    block.className = "option-block";

    const label = document.createElement("span");
    label.className = "option-label";
    label.textContent = field.label;

    const controls = document.createElement("div");
    controls.className = "picker-row";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "option-input picker-input";
    input.placeholder = field.placeholder || "";
    input.value = String(value ?? "");

    input.addEventListener("input", () => {
      onValueChange(field.key, input.value.trim(), false);
    });
    input.addEventListener("change", () => {
      onValueChange(field.key, input.value.trim(), true);
    });

    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "btn-add";
    pickBtn.textContent = "🎯 Sélectionner";
    pickBtn.title = "Cliquer sur une image de la page pour récupérer sa classe";

    pickBtn.addEventListener("click", async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab?.id) return;
        await chrome.tabs.sendMessage(tab.id, { type: "MULTITOOL_START_IMAGE_PICKER" });
        window.close();
      } catch {
        setError("Rechargez la page avant d'utiliser le sélecteur d'image.");
      }
    });

    controls.append(input, pickBtn);
    block.append(label, controls);
    return block;
  }

  const row = document.createElement("label");
  row.className = "option-row";

  const label = document.createElement("span");
  label.className = "option-label";
  label.textContent = field.label;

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

  row.append(label, control);
  return row;
}

function renderToolTabs(tabsBar, panelsContainer, config, onConfigUpdate) {
  tabsBar.replaceChildren();
  panelsContainer.replaceChildren();

  if (TOOL_DEFINITIONS.length === 0) return;

  // Chercher le premier outil activé sur ce site
  let activeToolId = TOOL_DEFINITIONS[0].id;
  for (const tool of TOOL_DEFINITIONS) {
    if (config[tool.id]?.enabled) {
      activeToolId = tool.id;
      break;
    }
  }

  const tabEntries = [];

  const selectTab = (toolId, focusTab = false) => {
    activeToolId = toolId;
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
    const toolConfig = config[tool.id];
    const isInitialActive = tool.id === activeToolId;

    const tabBtn = document.createElement("button");
    tabBtn.type = "button";
    tabBtn.id = `tab-${tool.id}`;
    tabBtn.className = "tab-btn" + (toolConfig.enabled ? " is-enabled" : "") + (isInitialActive ? " is-active" : "");
    tabBtn.setAttribute("role", "tab");
    tabBtn.setAttribute("aria-selected", String(isInitialActive));
    tabBtn.setAttribute("aria-controls", `panel-${tool.id}`);
    tabBtn.tabIndex = isInitialActive ? 0 : -1;

    const dot = document.createElement("span");
    dot.className = "tab-dot";
    dot.setAttribute("aria-hidden", "true");

    const tabLabel = document.createElement("span");
    tabLabel.textContent = tool.name;

    tabBtn.append(dot, tabLabel);

    const card = document.createElement("article");
    card.id = `panel-${tool.id}`;
    card.className = "tool-card" + (toolConfig.enabled ? " is-enabled" : "");
    card.setAttribute("role", "tabpanel");
    card.setAttribute("aria-labelledby", tabBtn.id);
    card.hidden = !isInitialActive;

    const header = document.createElement("div");
    header.className = "tool-header";

    const info = document.createElement("div");
    info.className = "tool-info";

    const title = document.createElement("h2");
    title.className = "tool-title";
    title.textContent = tool.name;

    const desc = document.createElement("p");
    desc.className = "tool-desc";
    desc.textContent = tool.description;

    info.append(title, desc);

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
    header.append(info, switchLabel);
    card.appendChild(header);

    const fields = Array.isArray(tool.fields) ? tool.fields : [];
    let disabledHint = null;
    let optionsBox = null;

    const fieldControlHolders = [];

    if (fields.length > 0) {
      disabledHint = document.createElement("p");
      disabledHint.className = "tool-disabled-hint";
      disabledHint.textContent = "Activez cet outil pour configurer ses options sur ce site.";
      disabledHint.hidden = Boolean(toolConfig.enabled);

      optionsBox = document.createElement("div");
      optionsBox.className = "tool-options";
      optionsBox.hidden = !toolConfig.enabled;

      for (const field of fields) {
        const controlRow = createFieldControl(
          tool.id,
          field,
          toolConfig[field.key],
          (key, nextValue, immediate) => {
            toolConfig[key] = nextValue;
            onConfigUpdate(immediate);
          }
        );
        fieldControlHolders.push({ field, controlRow });
        optionsBox.appendChild(controlRow);
      }

      card.append(disabledHint, optionsBox);
    }

    toggle.addEventListener("change", async () => {
      toolConfig.enabled = toggle.checked;
      card.classList.toggle("is-enabled", toggle.checked);
      tabBtn.classList.toggle("is-enabled", toggle.checked);
      if (optionsBox) optionsBox.hidden = !toggle.checked;
      if (disabledHint) disabledHint.hidden = toggle.checked;

      // Lors de l'activation : si l'outil n'a aucune option configurée, on tente de récupérer le modèle synchronisé
      if (toggle.checked && !hasConfiguredOptions(toolConfig, tool)) {
        try {
          const globalKey = getGlobalStorageKey(tool.id);
          const res = await chrome.storage.sync.get(globalKey);
          const template = res[globalKey];

          if (Array.isArray(template) && template.length > 0) {
            const listField = (tool.fields || []).find((f) => f.type === "commandList");
            if (listField) {
              toolConfig[listField.key] = template.map((item) => ({ ...item }));

              // Rafraîchir l'affichage du champ de commandes
              const holder = fieldControlHolders.find((h) => h.field.key === listField.key);
              if (holder && optionsBox) {
                const newRow = createFieldControl(
                  tool.id,
                  listField,
                  toolConfig[listField.key],
                  (key, nextValue, immediate) => {
                    toolConfig[key] = nextValue;
                    onConfigUpdate(immediate);
                  }
                );
                optionsBox.replaceChild(newRow, holder.controlRow);
                holder.controlRow = newRow;
              }
              setStatus("Modèle synchronisé appliqué");
            }
          }
        } catch (err) {
          console.warn("[Multitool:popup] Erreur lors du chargement du modèle global :", err);
        }
      }

      onConfigUpdate(true);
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
}

(async () => {
  try {
    const site = await getCurrentSiteHost();
    const urlEl = document.getElementById("pageUrl");
    const toolsSectionEl = document.getElementById("toolsSection");
    const tabsBarEl = document.getElementById("tabsBar");
    const tabPanelsEl = document.getElementById("tabPanels");

    if (!site) {
      if (urlEl) {
        urlEl.textContent = "Page non prise en charge";
      }
      setError("Site indisponible : seules les pages http/https peuvent être configurées.");
      return;
    }

    if (urlEl) {
      urlEl.textContent = site;
    }

    const siteKey = getSiteStorageKey(site);
    const siteConfig = await loadSiteConfig(siteKey);

    let saveTimer = null;
    let hasPendingWrite = false;

    const persistNow = async () => {
      clearTimeout(saveTimer);
      saveTimer = null;
      hasPendingWrite = false;
      clearError();
      try {
        await saveSiteConfig(siteKey, siteConfig);
        setStatus("Configuration enregistrée");
      } catch (e) {
        setError("Erreur: " + (e && e.message ? e.message : String(e)));
      }
    };

    const scheduleSave = (immediate) => {
      if (immediate) {
        persistNow();
        return;
      }
      hasPendingWrite = true;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persistNow, 250);
    };

    window.addEventListener("pagehide", () => {
      if (hasPendingWrite) {
        persistNow();
      }
    });

    if (toolsSectionEl && tabsBarEl && tabPanelsEl) {
      renderToolTabs(tabsBarEl, tabPanelsEl, siteConfig, scheduleSave);
      toolsSectionEl.hidden = false;
    }
  } catch (e) {
    setError("Erreur: " + (e && e.message ? e.message : String(e)));
  }
})();