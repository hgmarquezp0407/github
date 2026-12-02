const R2_BASE_URL = "https://pub-tu-dominio.r2.dev";
const detailCache = new Map();
const activeFilters = new Set();
let catalog = [];

const grid = document.querySelector("#card-grid");
const searchInput = document.querySelector("#catalog-search");
const resultCount = document.querySelector("#result-count");
const emptyState = document.querySelector("#empty-state");
const dialog = document.querySelector("#detail-dialog");
const dialogContent = document.querySelector("#dialog-content");

const cloudFallback = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M8 23h16a5 5 0 0 0 .4-10A8.5 8.5 0 0 0 8 11a6 6 0 0 0 0 12Z" fill="none" stroke="#00f0ff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
)}`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function safeId(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]*$/.test(value);
}

function truncateSummary(summary) {
  const text = String(summary ?? "");
  const characters = Array.from(text);
  return characters.length > 100 ? `${characters.slice(0, 97).join("")}...` : text;
}

function imageURL(filename) {
  return `${R2_BASE_URL}/publicaciones/detalle/imagenes/${encodeURIComponent(filename)}`;
}

function renderCard(item) {
  const tags = Array.isArray(item.etiquetas) ? item.etiquetas : [];
  const markers = [
    item.always_free ? '<span class="tag is-free">Always Free</span>' : "",
    item.sin_tarjeta ? '<span class="tag is-free">Sin tarjeta</span>' : ""
  ].join("");

  return `
    <button class="service-card" type="button" data-item-id="${escapeHTML(item.id)}" aria-label="Ver detalle de ${escapeHTML(item.nombre)}">
      <span class="card-top">
        <img class="service-logo" src="${escapeHTML(imageURL(item.imagen_svg || ""))}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${cloudFallback}'">
        <span class="provider-meta">
          <span class="meta-chip provider">${escapeHTML(item.proveedor)}</span>
          <span class="meta-chip">${escapeHTML(item.categoria)}</span>
        </span>
      </span>
      <span class="card-title">${escapeHTML(item.nombre)}</span>
      <span class="card-summary">${escapeHTML(truncateSummary(item.resumen))}</span>
      <span class="tag-list">${markers}${tags.map((tag) => `<span class="tag">${escapeHTML(tag)}</span>`).join("")}</span>
      <span class="card-footer">
        <span class="poc-count">ϟ ${escapeHTML(item.poc_adjuntas ?? 0)} POCs adjuntas</span>
        <time class="card-date" datetime="${escapeHTML(item.fecha_verificacion)}">${escapeHTML(item.fecha_verificacion)}</time>
      </span>
    </button>`;
}

function matchesFilters(item, query) {
  const searchable = [
    item.nombre,
    item.proveedor,
    item.categoria,
    item.resumen,
    ...(Array.isArray(item.etiquetas) ? item.etiquetas : [])
  ].join(" ").toLocaleLowerCase();

  return searchable.includes(query)
    && (!activeFilters.has("always_free") || item.always_free === true)
    && (!activeFilters.has("sin_tarjeta") || item.sin_tarjeta === true)
    && (!activeFilters.has("creditos") || item.creditos === true);
}

function renderCatalog() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const results = catalog.filter((item) => matchesFilters(item, query));

  grid.innerHTML = results.map(renderCard).join("");
  resultCount.textContent = `${results.length} ${results.length === 1 ? "SERVICIO" : "SERVICIOS"} ENCONTRADOS`;
  emptyState.hidden = results.length !== 0;
  grid.hidden = results.length === 0;
}

async function loadCatalog() {
  try {
    const data = await fetchJSON(`${R2_BASE_URL}/publicaciones/catalogo.json`);
    if (!Array.isArray(data)) throw new Error("El catálogo R2 no contiene una lista válida");
    catalog = data.filter((item) => item && safeId(item.id));
  } catch (error) {
    console.warn("No se pudo cargar el catálogo de R2; se intentará usar el JSON local.", error);
    try {
      const localCatalogURL = new URL("publicaciones/catalogo.json", document.baseURI);
      const data = await fetchJSON(localCatalogURL);
      if (!Array.isArray(data)) throw new Error("El catálogo local no contiene una lista válida");
      catalog = data.filter((item) => item && safeId(item.id));
    } catch (localError) {
      console.error("No se pudo cargar el catálogo de R2 ni el JSON local.", localError);
      resultCount.textContent = "NO SE PUDO CARGAR EL CATÁLOGO";
      catalog = [];
    }
  }
  renderCatalog();
  openDetailFromURL();
}

async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`La solicitud respondió ${response.status}: ${url}`);
  return response.json();
}

function setLoading() {
  dialogContent.innerHTML = '<div class="loading-state" role="status"><span class="spinner" aria-hidden="true"></span><span>Cargando detalle y pruebas de concepto…</span></div>';
}

function getDetail(id) {
  if (!detailCache.has(id)) {
    const detailPath = `publicaciones/detalle/${encodeURIComponent(id)}.json`;
    const request = fetchJSON(`${R2_BASE_URL}/${detailPath}`)
      .catch((error) => {
        console.warn(`No se pudo cargar el detalle ${id} desde R2; se intentará usar el JSON local.`, error);
        return fetchJSON(new URL(detailPath, document.baseURI));
      });
    detailCache.set(id, request);
  }
  return detailCache.get(id);
}

function renderDetail(detail) {
  const limits = Array.isArray(detail.limites_clave) ? detail.limites_clave : [];
  const pocs = Array.isArray(detail.pocs) ? detail.pocs : [];
  const pocMarkup = pocs.length
    ? pocs.map((poc) => `
      <article class="poc-item">
        <h4>${escapeHTML(poc.titulo)}</h4>
        <p>${escapeHTML(poc.descripcion)}</p>
        <div class="poc-meta">
          <time datetime="${escapeHTML(poc.fecha)}">${escapeHTML(poc.fecha)}</time>
          <a class="github-link" href="${escapeHTML(poc.github_url)}" target="_blank" rel="noopener noreferrer">Ver POC en GitHub ↗</a>
        </div>
      </article>`).join("")
    : '<p class="detail-description">No hay pruebas de concepto publicadas todavía.</p>';

  dialogContent.innerHTML = `
    <p class="detail-kicker">DETALLE DEL SERVICIO · ${escapeHTML(detail.proveedor)}</p>
    <h2 class="detail-title" id="dialog-title">${escapeHTML(detail.nombre)}</h2>
    <p class="detail-provider">Información técnica y pruebas verificadas</p>
    <p class="detail-description">${escapeHTML(detail.descripcion_completa)}</p>
    <section class="detail-block">
      <h3>Límites clave</h3>
      <ul class="limit-list">${limits.map((limit) => `<li>${escapeHTML(limit)}</li>`).join("")}</ul>
    </section>
    <section class="detail-block">
      <h3>Pruebas de concepto <span class="muted-heading">(${pocs.length})</span></h3>
      <div class="poc-list">${pocMarkup}</div>
    </section>
    <div class="detail-actions">
      <button class="share-button" id="share-link" type="button">
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3A5 5 0 0 0 13 2.93l-1.72 1.72M14 11a5 5 0 0 0-7.07 0l-3 3A5 5 0 0 0 11 21.07l1.72-1.72" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        Copiar enlace para LinkedIn
      </button>
      <a class="official-link" href="${escapeHTML(detail.url_oficial)}" target="_blank" rel="noopener noreferrer">Documentación oficial ↗</a>
    </div>`;

  document.querySelector("#share-link").addEventListener("click", copyShareLink);
}

async function copyShareLink(event) {
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText(window.location.href);
    button.textContent = "✓ ¡Enlace copiado para LinkedIn!";
    button.classList.add("copied");
    window.setTimeout(() => {
      if (button.isConnected) {
        button.textContent = "Copiar enlace para LinkedIn";
        button.classList.remove("copied");
      }
    }, 2500);
  } catch (error) {
    console.error("No se pudo copiar el enlace al portapapeles.", error);
    button.textContent = "No se pudo copiar; copia la URL del navegador";
  }
}

async function showDetail(id) {
  if (!safeId(id)) {
    showDetailError(new Error("El identificador del servicio no es válido."));
    return;
  }
  setLoading();
  if (!dialog.open) dialog.showModal();

  try {
    const detail = await getDetail(id);
    if (!dialog.open || new URLSearchParams(window.location.search).get("poc") !== id) return;
    renderDetail(detail);
  } catch (error) {
    showDetailError(error);
  }
}

function showDetailError(error) {
  console.error("No se pudo cargar el detalle del servicio.", error);
  dialogContent.innerHTML = `
    <div class="detail-error" role="alert">
      <strong>No se pudo cargar el detalle</strong>
      <span>Comprueba la conexión o inténtalo de nuevo más tarde.</span>
      <button class="text-button" id="retry-detail" type="button">Reintentar</button>
    </div>`;
  const retryButton = document.querySelector("#retry-detail");
  if (retryButton) retryButton.addEventListener("click", () => {
    const id = new URLSearchParams(window.location.search).get("poc");
    if (id) {
      detailCache.delete(id);
      showDetail(id);
    }
  });
}

function openDetailFromURL() {
  const id = new URLSearchParams(window.location.search).get("poc");
  if (id) showDetail(id);
}

function closeDetail() {
  if (dialog.open) dialog.close();
}

function cleanDetailURL() {
  const url = new URL(window.location.href);
  url.searchParams.delete("poc");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

document.querySelectorAll(".filter-switch").forEach((button) => {
  button.addEventListener("click", () => {
    const filter = button.dataset.filter;
    if (activeFilters.has(filter)) activeFilters.delete(filter);
    else activeFilters.add(filter);
    button.setAttribute("aria-pressed", String(activeFilters.has(filter)));
    renderCatalog();
  });
});

searchInput.addEventListener("input", renderCatalog);
grid.addEventListener("click", (event) => {
  const card = event.target.closest("[data-item-id]");
  if (!card) return;
  const id = card.dataset.itemId;
  window.history.pushState({}, "", `?poc=${encodeURIComponent(id)}`);
  showDetail(id);
});

document.querySelector("#dialog-close").addEventListener("click", closeDetail);
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) closeDetail();
});
dialog.addEventListener("close", cleanDetailURL);
window.addEventListener("popstate", () => {
  const id = new URLSearchParams(window.location.search).get("poc");
  if (id) showDetail(id);
  else if (dialog.open) dialog.close();
});

document.querySelector("#clear-filters").addEventListener("click", () => {
  searchInput.value = "";
  activeFilters.clear();
  document.querySelectorAll(".filter-switch").forEach((button) => button.setAttribute("aria-pressed", "false"));
  renderCatalog();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    event.preventDefault();
    searchInput.focus();
  }
});

document.querySelector("#current-year").textContent = String(new Date().getFullYear());
loadCatalog();
