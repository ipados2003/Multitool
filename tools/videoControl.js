(() => {
  const registry = (globalThis.MultitoolRegistry = globalThis.MultitoolRegistry || {});

  let currentOptions = null;
  let currentHost = null;
  let localVolume = null;

  function getEffectiveHost() {
    if (currentHost) return currentHost;
    const { getTopLevelHost } = globalThis.MultitoolShared || {};
    if (typeof getTopLevelHost === "function") {
      currentHost = getTopLevelHost() || null;
    }
    return currentHost;
  }

  function applyVolumeToVideo(video, vol) {
    if (!video || !Number.isFinite(vol)) return;
    const clamped = Math.max(0, Math.min(1, vol));
    if (Math.abs(video.volume - clamped) < 0.005) return;
    try {
      video.volume = clamped;
    } catch (e) {
      console.warn("[Multitool:videoControl] Erreur lors de l'application du volume :", e);
    }
  }

  function applyPersistentVolumeToAllVideos(vol) {
    const targetVol = Number.isFinite(vol) ? vol : localVolume;
    if (!Number.isFinite(targetVol)) return;
    for (const v of getAllVideos()) {
      applyVolumeToVideo(v, targetVol);
    }
  }

  let saveVolumeTimeout = null;
  function savePersistentVolume(newVolume) {
    if (!currentOptions || !Number.isFinite(newVolume)) return;
    const clamped = Math.max(0, Math.min(1, newVolume));
    localVolume = clamped;

    const host = getEffectiveHost();
    const { saveLocalVolume } = globalThis.MultitoolStorage || {};
    if (!host || typeof saveLocalVolume !== "function") return;

    clearTimeout(saveVolumeTimeout);
    saveVolumeTimeout = setTimeout(() => {
      saveVolumeTimeout = null;
      saveLocalVolume(host, clamped).catch((err) => {
        console.warn("[Multitool:videoControl] Erreur sauvegarde volume local :", err);
      });
    }, 300);
  }

  // --- Gestion de l'observeur et des vidéos (y compris Shadow DOM) ---
  let currentVideo = null;
  let detectedVideos = new WeakSet();
  let observedRoots = new WeakSet();
  const videoInitUntil = new WeakMap();
  const allKnownVideos = new Set();
  let mutationObserver = null;
  let videoListenersController = null;
  let observerActive = false;

  function observeRoot(root) {
    if (!root || !mutationObserver || observedRoots.has(root)) return;
    observedRoots.add(root);
    try {
      mutationObserver.observe(root, { childList: true, subtree: true });
    } catch {}
  }

  function getAllVideos() {
    for (const v of allKnownVideos) {
      if (!v.isConnected) {
        allKnownVideos.delete(v);
      }
    }
    return Array.from(allKnownVideos);
  }

  function getCurrentVideo() {
    if (currentVideo && currentVideo.isConnected) {
      return currentVideo;
    }
    let all = getAllVideos();
    // Secours pour les lecteurs ayant attaché leur Shadow DOM tardivement
    if (all.length === 0) {
      scanForVideos(document);
      all = getAllVideos();
    }
    const playing = all.find((v) => !v.paused);
    return playing || all[0] || null;
  }

  function handleVideoPlay(video) {
    currentVideo = video;
  }

  function attachVideoListeners(video) {
    if (detectedVideos.has(video)) return;
    detectedVideos.add(video);
    allKnownVideos.add(video);
    videoInitUntil.set(video, Date.now() + 1000);

    if (Number.isFinite(localVolume)) {
      applyVolumeToVideo(video, localVolume);
    }

    if (!video.paused) {
      currentVideo = video;
    }

    const signal = videoListenersController?.signal;

    video.addEventListener("play", () => handleVideoPlay(video), { signal });
    video.addEventListener("volumechange", () => {
      if (!currentOptions || !Number.isFinite(localVolume)) return;
      if (Date.now() < (videoInitUntil.get(video) || 0)) return;
      if (Math.abs(video.volume - localVolume) < 0.005) {
        return;
      }
      savePersistentVolume(video.volume);
    }, { signal });
  }

  function scanForVideos(root = document) {
    if (!root) return;

    if (root.nodeType === Node.ELEMENT_NODE) {
      if (root.tagName && root.tagName.toUpperCase() === "VIDEO") {
        attachVideoListeners(root);
      }
      if (root.shadowRoot) {
        observeRoot(root.shadowRoot);
        scanForVideos(root.shadowRoot);
      }
    }

    if (typeof root.querySelectorAll === "function") {
      const elements = root.querySelectorAll("*");
      for (const el of elements) {
        if (el.tagName && el.tagName.toUpperCase() === "VIDEO") {
          attachVideoListeners(el);
        }
        if (el.shadowRoot) {
          observeRoot(el.shadowRoot);
          scanForVideos(el.shadowRoot);
        }
      }
    }
  }

  function onMutations(mutations) {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          scanForVideos(node);
        }
      }
    }
  }

  function startObserver() {
    if (observerActive) return;

    videoListenersController = new AbortController();
    mutationObserver = new MutationObserver(onMutations);

    const target = document.body || document.documentElement;
    if (target) {
      observeRoot(target);
    }

    scanForVideos(document);
    observerActive = true;
  }

  function stopObserver() {
    if (!observerActive) return;

    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    if (videoListenersController) {
      videoListenersController.abort();
      videoListenersController = null;
    }
    observerActive = false;
    currentVideo = null;
    allKnownVideos.clear();
    detectedVideos = new WeakSet();
    observedRoots = new WeakSet();
  }

  // --- Gestion des événements clavier ---
  let keyboardListenerActive = false;

  const NO_REPEAT_COMMANDS = new Set([
    "togglePlay",
    "toggleMute",
    "toggleFullscreen",
    "togglePip",
    "toggleSpeed",
    "resetSpeed",
    "setVolume"
  ]);

  function normalizeKey(key) {
    if (typeof key !== "string") return "";
    return key.length === 1 ? key.toLowerCase() : key;
  }

  function isEditableElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName ? el.tagName.toUpperCase() : "";
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      Boolean(el.isContentEditable)
    );
  }

  function isInputFocused(event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (path.length > 0 && isEditableElement(path[0])) {
      return true;
    }

    if (isEditableElement(event.target)) {
      return true;
    }

    try {
      let active = document.activeElement;
      while (active && active.shadowRoot && active.shadowRoot.activeElement) {
        active = active.shadowRoot.activeElement;
      }
      if (active && active !== document.body && isEditableElement(active)) {
        return true;
      }
    } catch {}

    return false;
  }

  function handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isInputFocused(event)) return;

    const pressedKey = normalizeKey(event.key);
    const bindings = currentOptions?.bindings || [];

    const matched = bindings.find((b) => normalizeKey(b.key) === pressedKey);
    if (!matched) return;

    const targetVideo = getCurrentVideo();
    if (!targetVideo) return;

    if (event.repeat && NO_REPEAT_COMMANDS.has(matched.command)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    registry.videoControl.executeCommand(matched.command, matched.value, targetVideo);

    event.preventDefault();
    event.stopPropagation();
  }

  function startKeyboardListener() {
    if (keyboardListenerActive) return;
    document.addEventListener("keydown", handleKeyDown, true);
    keyboardListenerActive = true;
  }

  function stopKeyboardListener() {
    if (!keyboardListenerActive) return;
    document.removeEventListener("keydown", handleKeyDown, true);
    keyboardListenerActive = false;
  }

  registry.videoControl = {
    id: "videoControl",
    enable(options) {
      currentOptions = { ...options };
      startObserver();
      startKeyboardListener();

      const host = getEffectiveHost();
      const { getLocalVolume } = globalThis.MultitoolStorage || {};
      if (host && typeof getLocalVolume === "function") {
        getLocalVolume(host).then((vol) => {
          if (Number.isFinite(vol)) {
            localVolume = vol;
            applyPersistentVolumeToAllVideos(vol);
          }
        }).catch(() => {});
      }
    },
    update(options) {
      currentOptions = { ...options };

      if (!observerActive) {
        startObserver();
      }
      if (!keyboardListenerActive) {
        startKeyboardListener();
      }
    },
    disable() {
      currentOptions = null;
      clearTimeout(saveVolumeTimeout);
      saveVolumeTimeout = null;
      console.debug("[Multitool:videoControl] Désactivé");

      stopObserver();
      stopKeyboardListener();
    },

    // ===== EXÉCUTION DES COMMANDES =====
    executeCommand(commandId, value, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      switch (commandId) {
        // Lecture
        case "togglePlay":
          this.togglePlay(target);
          break;

        // Navigation
        case "seekForward":
          this.seekForward(value, target);
          break;
        case "seekBackward":
          this.seekBackward(value, target);
          break;
        case "nextFrame":
          this.nextFrame(target);
          break;
        case "prevFrame":
          this.prevFrame(target);
          break;

        // Vitesse
        case "speedUp":
          this.speedUp(value, target);
          break;
        case "speedDown":
          this.speedDown(value, target);
          break;
        case "toggleSpeed":
          this.toggleSpeed(value, target);
          break;
        case "resetSpeed":
          this.resetSpeed(target);
          break;

        // Volume
        case "toggleMute":
          this.toggleMute(target);
          break;
        case "volumeUp":
          this.volumeUp(value, target);
          break;
        case "volumeDown":
          this.volumeDown(value, target);
          break;
        case "setVolume":
          this.setVolume(value, target);
          break;

        // Affichage
        case "toggleFullscreen":
          this.toggleFullscreen(target);
          break;
        case "togglePip":
          this.togglePip(target);
          break;

        default:
          console.warn(`[Multitool:videoControl] Commande inconnue : "${commandId}"`);
      }
    },

    // ===== COMMANDES LECTURE =====
    togglePlay(video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      if (target.paused || target.ended) {
        target.play().catch((err) => {
          console.warn("[Multitool:videoControl] Impossible de lancer la lecture :", err);
        });
      } else {
        target.pause();
      }
    },

    // ===== COMMANDES NAVIGATION =====
    seekForward(seconds, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const step = Number(seconds) > 0 ? Number(seconds) : 5;
      const duration = Number.isFinite(target.duration) ? target.duration : Infinity;
      target.currentTime = Math.min(duration, (target.currentTime || 0) + step);
    },

    seekBackward(seconds, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const step = Number(seconds) > 0 ? Number(seconds) : 5;
      target.currentTime = Math.max(0, (target.currentTime || 0) - step);
    },

    nextFrame(video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      if (!target.paused) {
        target.pause();
      }

      const frameDuration = 1 / 30;
      const duration = Number.isFinite(target.duration) ? target.duration : Infinity;
      target.currentTime = Math.min(duration, (target.currentTime || 0) + frameDuration);
    },

    prevFrame(video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      if (!target.paused) {
        target.pause();
      }

      const frameDuration = 1 / 30;
      target.currentTime = Math.max(0, (target.currentTime || 0) - frameDuration);
    },

    // ===== COMMANDES VITESSE =====
    speedUp(increment, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const step = Number(increment) > 0 ? Number(increment) : 0.25;
      const current = target.playbackRate || 1;
      target.playbackRate = Math.min(16, Math.round((current + step) * 100) / 100);
    },

    speedDown(increment, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const step = Number(increment) > 0 ? Number(increment) : 0.25;
      const current = target.playbackRate || 1;
      target.playbackRate = Math.max(0.1, Math.round((current - step) * 100) / 100);
    },

    toggleSpeed(targetRate, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const desired = Number(targetRate) > 0 ? Number(targetRate) : 2;
      const current = target.playbackRate || 1;
      target.playbackRate = Math.abs(current - desired) < 0.05 ? 1 : desired;
    },

    resetSpeed(video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      target.playbackRate = 1;
    },

    // ===== COMMANDES VOLUME =====
    toggleMute(video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      target.muted = !target.muted;
    },

    volumeUp(percentage, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const deltaPercent = Number(percentage) > 0 ? Number(percentage) : 10;
      const step = deltaPercent / 100;
      const newVolume = Math.min(1, Math.round((target.volume + step) * 100) / 100);

      target.volume = newVolume;
      if (target.muted && newVolume > 0) {
        target.muted = false;
      }

      savePersistentVolume(newVolume);
    },

    volumeDown(percentage, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const deltaPercent = Number(percentage) > 0 ? Number(percentage) : 10;
      const step = deltaPercent / 100;
      const newVolume = Math.max(0, Math.round((target.volume - step) * 100) / 100);

      target.volume = newVolume;
      savePersistentVolume(newVolume);
    },

    setVolume(percentage, video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const val = Number.isFinite(Number(percentage)) ? Number(percentage) : 50;
      const clamped = Math.max(0, Math.min(100, val));
      const newVolume = Math.round((clamped / 100) * 100) / 100;

      target.volume = newVolume;
      if (target.muted && newVolume > 0) {
        target.muted = false;
      }

      savePersistentVolume(newVolume);
    },

    // ===== COMMANDES AFFICHAGE =====
    toggleFullscreen(video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      const fullscreenElement = document.fullscreenElement || document.webkitFullscreenElement;

      if (!fullscreenElement) {
        const rootHost = target.getRootNode?.()?.host || null;
        const container =
          target.closest(".html5-video-player") || target.parentElement || rootHost || target;
        const request = container.requestFullscreen || container.webkitRequestFullscreen;
        if (request) {
          request.call(container).catch((err) => {
            if (target.requestFullscreen) {
              target.requestFullscreen().catch((e) => console.warn("[Multitool:videoControl] Erreur plein écran :", e));
            } else {
              console.warn("[Multitool:videoControl] Erreur plein écran :", err);
            }
          });
        }
      } else {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
          exit.call(document).catch((err) => {
            console.warn("[Multitool:videoControl] Erreur sortie plein écran :", err);
          });
        }
      }
    },

    async togglePip(video) {
      const target = video || getCurrentVideo();
      if (!target) return;

      if (!document.pictureInPictureEnabled) {
        console.warn("[Multitool:videoControl] Le mode Picture-in-Picture n'est pas supporté par ce navigateur.");
        return;
      }

      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await target.requestPictureInPicture();
        }
      } catch (err) {
        console.warn("[Multitool:videoControl] Erreur Picture-in-Picture :", err);
      }
    }
  };
})();