const {
  getSyncStats,
  listSavedSites,
  removeSiteConfig
} = globalThis.MultitoolStorage;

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
let statusTimer = null;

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
      : "Aucun site enregistré dans le stockage synchronisé.";
    sitesListEl.appendChild(empty);
    return;
  }

  for (const entry of filtered) {
    const row = document.createElement("div");
    row.className = "site-row";

    const info = document.createElement("div");
    const hostEl = document.createElement("div");
    hostEl.className = "site-host";
    hostEl.textContent = entry.host;

    const toolsEl = document.createElement("div");
    toolsEl.className = "site-tools";
    toolsEl.textContent = entry.enabledTools.length > 0
      ? `Actifs : ${entry.enabledTools.join(", ")}`
      : "Options enregistrées (aucun outil actif)";

    info.append(hostEl, toolsEl);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-danger";
    delBtn.textContent = "Supprimer";
    delBtn.addEventListener("click", async () => {
      try {
        setError("");
        await removeSiteConfig(entry.host);
        setStatus(`Configuration supprimée pour ${entry.host}`);
        await loadAll();
      } catch (err) {
        setError(err?.message || String(err));
      }
    });

    row.append(info, delBtn);
    sitesListEl.appendChild(row);
  }
}

async function loadAll() {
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

searchInputEl.addEventListener("input", renderSites);
refreshBtnEl.addEventListener("click", loadAll);

chrome.storage.onChanged.addListener((_, areaName) => {
  if (areaName === "sync") {
    loadAll();
  }
});

loadAll();