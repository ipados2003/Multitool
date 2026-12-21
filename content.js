(() => {
  const { getTopLevelHost } = globalThis.MultitoolShared;
  const { getSiteConfig, onSiteConfigChanged } = globalThis.MultitoolStorage;
  const registry = globalThis.MultitoolRegistry || {};
  const activeTools = new Set();

  const currentHost = getTopLevelHost();
  if (!currentHost) return;

  function applySiteConfig(config) {
    for (const [toolId, tool] of Object.entries(registry)) {
      const options = config[toolId];
      const isEnabled = Boolean(options?.enabled);
      const isRunning = activeTools.has(toolId);

      try {
        if (isEnabled && !isRunning) {
          tool.enable(options);
          activeTools.add(toolId);
        } else if (isEnabled && isRunning) {
          tool.update(options);
        } else if (!isEnabled && isRunning) {
          tool.disable();
          activeTools.delete(toolId);
        }
      } catch (error) {
        console.error(`[Multitool] Erreur sur l'outil "${toolId}" :`, error);
      }
    }
  }

  async function init() {
    try {
      const config = await getSiteConfig(currentHost);
      applySiteConfig(config);
    } catch (error) {
      console.error("[Multitool] Erreur lors du chargement de la configuration :", error);
    }
  }

  onSiteConfigChanged(currentHost, applySiteConfig);
  init();
})();