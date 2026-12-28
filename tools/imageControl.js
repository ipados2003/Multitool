(() => {
  const registry = (globalThis.MultitoolRegistry = globalThis.MultitoolRegistry || {});

  let currentOptions = null;
  let listenersActive = false;
  let mouseDownInfo = null;
  let pickerActive = false;
  let pickerScope = "sync";

  // ===== DÉTECTION DU CONTENEUR SCROLLABLE =====

  function isScrollableElement(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    try {
      const style = window.getComputedStyle(el);
      const overflowY = style.overflowY;
      const canScroll = overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
      return canScroll && el.scrollHeight > el.clientHeight + 4;
    } catch {
      return false;
    }
  }

  function getScrollContainer(target) {
    let el = target?.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      if (isScrollableElement(el)) {
        return el;
      }
      el = el.parentElement;
    }

    return window;
  }

  // ===== DÉFILEMENT NATIF FLUIDE =====

  function smoothScroll(scroller, distance) {
    if (!scroller) return;
    try {
      scroller.scrollBy({ top: distance, behavior: "smooth" });
    } catch {
      window.scrollBy({ top: distance, behavior: "smooth" });
    }
  }

  // ===== DÉTECTION DES IMAGES / CANVAS =====

  function isValidTargetSize(el) {
    const minSize = Number(currentOptions?.minImageSize ?? 150);
    if (!Number.isFinite(minSize) || minSize <= 0) return true;
    const rect = el.getBoundingClientRect();
    return rect.width >= minSize && rect.height >= minSize;
  }

  function matchesTargetClass(el) {
    const raw = (currentOptions?.targetClass || "").trim();
    if (!raw) return true;

    const requiredClasses = raw
      .split(/\s+/)
      .map((c) => c.replace(/^\./, ""))
      .filter(Boolean);

    if (requiredClasses.length === 0) return true;
    return requiredClasses.every((cls) => el.classList?.contains(cls));
  }

  function findImageOrCanvas(e, ignoreFilters = false) {
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    for (const el of path) {
      if (!(el instanceof HTMLElement || el instanceof SVGElement)) continue;
      let candidate = null;
      if (el.tagName === "IMG" || el.tagName === "CANVAS" || el.getAttribute("role") === "img") {
        candidate = el;
      } else if (el.tagName === "PICTURE") {
        candidate = el.querySelector("img") || el;
      }
      if (candidate && (ignoreFilters || (isValidTargetSize(candidate) && matchesTargetClass(candidate)))) {
        return candidate;
      }
    }

    let t = e.target;
    while (t && t !== document.body && t !== document.documentElement) {
      if (t.tagName === "IMG" || t.tagName === "CANVAS" || t.getAttribute?.("role") === "img") {
        if (ignoreFilters || (isValidTargetSize(t) && matchesTargetClass(t))) return t;
      }
      t = t.parentElement;
    }
    return null;
  }

  // ===== DÉCLENCHEMENT DU SCROLL SELON LA ZONE =====

  function triggerScrollForElement(target, clientX) {
    const rect = target.getBoundingClientRect();
    const clickX = clientX - rect.left;
    const isLeftHalf = clickX < rect.width / 2;

    const mode = currentOptions?.clickDirection || "leftUpRightDown";
    let direction = 1; // 1 = descendre, -1 = monter

    if (mode === "leftUpRightDown") {
      direction = isLeftHalf ? -1 : 1;
    } else if (mode === "leftDownRightUp") {
      direction = isLeftHalf ? 1 : -1;
    } else if (mode === "alwaysDown") {
      direction = 1;
    } else if (mode === "alwaysUp") {
      direction = -1;
    }

    const distance = Number(currentOptions?.scrollDistance) || 700;
    const scroller = getScrollContainer(target);
    smoothScroll(scroller, direction * distance);
  }

  // ===== GESTION DES ÉVÉNEMENTS SOURIS & TACTILE =====

  let touchStartInfo = null;
  let lastTouchScrollTime = 0;

  function handleTouchStart(e) {
    if (pickerActive) return;
    if (e.touches.length !== 1) {
      touchStartInfo = null;
      return;
    }

    const target = findImageOrCanvas(e);
    if (!target) {
      touchStartInfo = null;
      return;
    }

    const t = e.touches[0];
    touchStartInfo = {
      target,
      x: t.clientX,
      y: t.clientY
    };
  }

  function handleTouchMove(e) {
    if (pickerActive || !touchStartInfo) return;

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const dist = Math.hypot(t.clientX - touchStartInfo.x, t.clientY - touchStartInfo.y);
      // Mouvement significatif (> 25px) : c'est un glisser/scroll manuel, pas un tap
      if (dist > 25) {
        touchStartInfo = null;
      }
    } else {
      touchStartInfo = null;
    }
  }

  function handleTouchEnd(e) {
    if (pickerActive || !touchStartInfo) return;
    const info = touchStartInfo;
    touchStartInfo = null;

    const t = e.changedTouches?.[0];
    if (!t) return;

    const dist = Math.hypot(t.clientX - info.x, t.clientY - info.y);
    if (dist > 25) return; // Glisser/scroll manuel, ignorer

    const target = findImageOrCanvas(e) || info.target;
    if (!target) return;

    lastTouchScrollTime = Date.now();
    triggerScrollForElement(target, t.clientX);

    if (currentOptions?.preventSiteClick !== false) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function handleMouseDown(e) {
    if (pickerActive) return;
    if (e.button !== 0) return;
    // Si c'est un événement de souris émulé juste après un tap tactile, on ignore
    if (Date.now() - lastTouchScrollTime < 700) return;

    const target = findImageOrCanvas(e);
    if (!target) return;

    mouseDownInfo = {
      target,
      x: e.clientX,
      y: e.clientY
    };
  }

  function handleMouseUp(e) {
    if (pickerActive) return;
    if (e.button !== 0 || !mouseDownInfo) return;
    const info = mouseDownInfo;
    mouseDownInfo = null;

    if (Date.now() - lastTouchScrollTime < 700) return;

    const target = findImageOrCanvas(e);
    if (!target || target !== info.target) return;

    // Si la souris a bougé de plus de 10px, c'est un glisser/sélection : on n'agit pas
    const moveDist = Math.hypot(e.clientX - info.x, e.clientY - info.y);
    if (moveDist > 10) return;

    triggerScrollForElement(target, e.clientX);

    if (currentOptions?.preventSiteClick !== false) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function handleClick(e) {
    if (pickerActive) return;
    if (e.button !== 0) return;
    const target = findImageOrCanvas(e);
    if (!target) return;

    if (currentOptions?.preventSiteClick !== false) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
  }

  // ===== ATTACHEMENT DES ÉCOUTEURS =====

  function startListeners() {
    if (listenersActive) return;
    document.addEventListener("mousedown", handleMouseDown, true);
    document.addEventListener("mouseup", handleMouseUp, true);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("dblclick", handleClick, true);
    document.addEventListener("touchstart", handleTouchStart, { passive: true, capture: true });
    document.addEventListener("touchmove", handleTouchMove, { passive: true, capture: true });
    document.addEventListener("touchend", handleTouchEnd, { passive: false, capture: true });
    listenersActive = true;
  }

  function stopListeners() {
    if (!listenersActive) return;
    document.removeEventListener("mousedown", handleMouseDown, true);
    document.removeEventListener("mouseup", handleMouseUp, true);
    document.removeEventListener("click", handleClick, true);
    document.removeEventListener("dblclick", handleClick, true);
    document.removeEventListener("touchstart", handleTouchStart, true);
    document.removeEventListener("touchmove", handleTouchMove, true);
    document.removeEventListener("touchend", handleTouchEnd, true);
    listenersActive = false;
  }

  // ===== REGISTRE DE L'OUTIL =====

  registry.imageControl = {
    id: "imageControl",
    enable(options) {
      currentOptions = { ...options };
      console.debug("[Multitool:imageControl] Activé", currentOptions);
      startListeners();
    },
    update(options) {
      currentOptions = { ...options };
      console.debug("[Multitool:imageControl] Options mises à jour", currentOptions);
      if (!listenersActive) {
        startListeners();
      }
    },
    disable() {
      currentOptions = null;
      console.debug("[Multitool:imageControl] Désactivé");
      stopListeners();
    }
  };

  // ===== SÉLECTEUR D'IMAGE INTERACTIF =====

  let hoveredEl = null;
  let pickerBanner = null;

  const DYNAMIC_CLASS_PATTERNS = [
    /^opacity-/,
    /^transition(-|$)/,
    /^duration-/,
    /^delay-/,
    /^ease-/,
    /^animate-/,
    /^motion-/,
    /^blur-/,
    /^(hover|focus|active|group-hover):/,
    /^(is-|has-)?(loading|loaded|lazy|lazyload|lazyloaded|fade|hidden|visible|active)$/i
  ];

  function extractStableClasses(el) {
    const all = Array.from(el.classList || []);
    if (all.length === 0) return "";

    const stable = all.filter(
      (cls) => !DYNAMIC_CLASS_PATTERNS.some((pattern) => pattern.test(cls))
    );

    return (stable.length > 0 ? stable : all).join(" ").trim();
  }

  function clearHoverHighlight() {
    if (hoveredEl) {
      hoveredEl.style.outline = hoveredEl.dataset.mtPrevOutline || "";
      hoveredEl.style.outlineOffset = hoveredEl.dataset.mtPrevOutlineOffset || "";
      delete hoveredEl.dataset.mtPrevOutline;
      delete hoveredEl.dataset.mtPrevOutlineOffset;
      hoveredEl = null;
    }
  }

  function showPickerBanner(text) {
    if (!pickerBanner) {
      pickerBanner = document.createElement("div");
      Object.assign(pickerBanner.style, {
        position: "fixed",
        top: "12px",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: "2147483647",
        background: "#1e293b",
        color: "#ffffff",
        padding: "8px 14px",
        borderRadius: "8px",
        fontSize: "13px",
        fontFamily: "Segoe UI, Roboto, sans-serif",
        boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
        pointerEvents: "none"
      });
      document.documentElement.appendChild(pickerBanner);
    }
    pickerBanner.textContent = text;
  }

  function stopImagePicker() {
    if (!pickerActive) return;
    pickerActive = false;
    clearHoverHighlight();
    if (pickerBanner) {
      pickerBanner.remove();
      pickerBanner = null;
    }
    document.removeEventListener("mousemove", onPickerMouseMove, true);
    document.removeEventListener("click", onPickerClick, true);
    document.removeEventListener("keydown", onPickerKeyDown, true);
  }

  function onPickerMouseMove(e) {
    const target = findImageOrCanvas(e, true);
    if (target === hoveredEl) return;
    clearHoverHighlight();
    if (target) {
      hoveredEl = target;
      target.dataset.mtPrevOutline = target.style.outline || "";
      target.dataset.mtPrevOutlineOffset = target.style.outlineOffset || "";
      target.style.outline = "3px solid #2563eb";
      target.style.outlineOffset = "-3px";
    }
  }

  async function onPickerClick(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = findImageOrCanvas(e, true);
    if (!target) return;

    const classes = extractStableClasses(target);
    if (!classes) {
      showPickerBanner("⚠️ Cette image n'a aucune classe CSS (Échap pour annuler)");
      return;
    }

    const scopeToSave = pickerScope;
    stopImagePicker();

    try {
      const { getTopLevelHost } = globalThis.MultitoolShared || {};
      const { setSiteField } = globalThis.MultitoolStorage || {};
      const host = getTopLevelHost?.();
      if (host && typeof setSiteField === "function") {
        await setSiteField(host, scopeToSave, "imageControl", "targetClass", classes);
      }
    } catch (err) {
      console.error("[Multitool:imageControl] Erreur sauvegarde classe cible :", err);
    }
  }

  function onPickerKeyDown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      stopImagePicker();
    }
  }

  function startImagePicker(scope = "sync") {
    if (pickerActive) return;
    pickerActive = true;
    pickerScope = scope === "local" ? "local" : "sync";
    mouseDownInfo = null;
    touchStartInfo = null;

    const scopeLabel = pickerScope === "local" ? "Local" : "Sync";
    showPickerBanner(`🎯 Cliquez sur une image (${scopeLabel}) pour récupérer sa classe (Échap pour annuler)`);

    document.addEventListener("mousemove", onPickerMouseMove, true);
    document.addEventListener("click", onPickerClick, true);
    document.addEventListener("keydown", onPickerKeyDown, true);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "MULTITOOL_START_IMAGE_PICKER") {
      startImagePicker(message.scope);
    }
  });
})();