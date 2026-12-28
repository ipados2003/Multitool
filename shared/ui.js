(() => {
  // Placeholders d'icônes et noms courts (remplaçables par tes propres images)
  const TOOL_UI_META = {
    videoControl: {
      shortName: "Vidéo",
      icon: "▶",
      viewLabel: "Vue Vidéo active"
    },
    defilementImage: {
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

  function createCommandListField({
    toolId,
    field,
    value,
    labelText = "Raccourcis actifs",
    emptyText = "Aucun raccourci configuré pour le moment.",
    badgeEl = null,
    resetBtnEl = null,
    onValueChange
  }) {
    const commands = Array.isArray(field.commands) ? field.commands : [];
    const commandsById = new Map(commands.map((cmd) => [cmd.id, cmd]));
    const items = Array.isArray(value) ? value.map((entry) => ({ ...entry })) : [];

    const block = document.createElement("div");
    block.className = "option-block";
    if (toolId) block.dataset.toolId = toolId;
    block.dataset.fieldKey = field.key;

    const blockHeader = document.createElement("div");
    blockHeader.className = "option-block-header";

    const label = document.createElement("span");
    label.className = "option-label";
    label.textContent = labelText;

    if (badgeEl) {
      const labelWrap = document.createElement("span");
      labelWrap.className = "option-label-wrap";
      labelWrap.append(label, badgeEl);
      blockHeader.appendChild(labelWrap);
    } else {
      blockHeader.appendChild(label);
    }

    if (resetBtnEl) {
      blockHeader.appendChild(resetBtnEl);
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
        empty.textContent = emptyText;
        listEl.appendChild(empty);
        return;
      }

      items.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "binding-row";

        // 1. Touche clavier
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

        // 2. Action
        const cmdSelect = document.createElement("select");
        cmdSelect.className = "option-input binding-command";
        cmdSelect.setAttribute("aria-label", "Action");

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

  globalThis.MultitoolUI = {
    TOOL_UI_META,
    getToolUiMeta,
    normalizeCapturedKey,
    formatKeyLabel,
    createCommandListField
  };
})();