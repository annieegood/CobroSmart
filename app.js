//es para lo del conectar con el api y no se que 
const CONFIG = {
  USE_MOCK: false,
  API_BASE_URL: "/api",
  ENDPOINTS: {
    CREATE_QR: "/pagos/crear-qr",
    CHECK_STATUS: "/pagos/estado",
    CONFIRM_PAYMENT: "/pagos/confirmar",
    TRANSACTIONS: "/pagos",
    PRODUCTS: "/productos",
    AI_INSIGHTS: "/ia/recomendaciones",
    AI_MODELS: "/ia/modelos",
    RAG_DOCS: "/rag/documentos"
  }
};

// limpio
const savedByok = (() => {
  try {
    return JSON.parse(localStorage.getItem("cobrosmart_byok") || "{}");
  } catch {
    return {};
  }
})();

const state = {
  merchantName: savedByok.merchantName || "Mi negocio",
  peyApiKey: savedByok.peyApiKey || "",
  openaiBaseUrl: savedByok.openaiBaseUrl || "https://api.openai.com/v1",
  openaiApiKey: savedByok.openaiApiKey || "",
  openaiModel: savedByok.openaiModel || "gpt-4o-mini",
  currentTx: null,
  pollTimer: null,
  transactions: [],
  products: [],
  aiRecommendations: [],
  ragAnswer: "",
  ragSources: [],
  ragModeLabel: "RAG Local (BM25)",
  ragDocs: []
};

//naveg
const navButtons = document.querySelectorAll(".nav-btn");
const views = document.querySelectorAll(".view");

function switchView(targetId) {
  navButtons.forEach((b) => b.classList.toggle("active", b.dataset.target === targetId));
  views.forEach((v) => v.classList.toggle("active", v.id === targetId));
}

navButtons.forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.target));
});

//confi 

const configModal = document.getElementById("configModal");
const merchantNameInput = document.getElementById("merchantNameInput");
const peyApiKeyInput = document.getElementById("peyApiKeyInput");
const openaiBaseUrlInput = document.getElementById("openaiBaseUrlInput");
const openaiApiKeyInput = document.getElementById("openaiApiKeyInput");
const openaiModelSelect = document.getElementById("openaiModelSelect");
const modelStatusText = document.getElementById("modelStatusText");

let modelSelectControl = null;
if (window.TomSelect) {
  modelSelectControl = new TomSelect(openaiModelSelect, {
    create: true,
    sortField: { field: "text", direction: "asc" },
    placeholder: "Selecciona o escribe un modelo..."
  });
}

function setSelectedModel(modelId) {
  if (!modelId) return;
  if (modelSelectControl) {
    if (!modelSelectControl.options[modelId]) {
      modelSelectControl.addOption({ value: modelId, text: modelId });
    }
    modelSelectControl.setValue(modelId, true);
  } else {
    if (![...openaiModelSelect.options].some((o) => o.value === modelId)) {
      const opt = document.createElement("option");
      opt.value = modelId;
      opt.textContent = modelId;
      openaiModelSelect.appendChild(opt);
    }
    openaiModelSelect.value = modelId;
  }
}

function getSelectedModel() {
  return modelSelectControl ? modelSelectControl.getValue() : openaiModelSelect.value;
}

function syncHeaderConfigStatus() {
  document.getElementById("storeNameDisplay").textContent = `${state.merchantName} • Punto de venta`;
  const apiDot = document.getElementById("apiDot");
  const configBtnLabel = document.getElementById("configBtnLabel");

  if (state.peyApiKey || state.openaiApiKey) {
    apiDot.classList.add("configured");
    configBtnLabel.textContent = state.openaiApiKey ? "Pey + BYOK listos" : "API Key lista";
  } else {
    apiDot.classList.remove("configured");
    configBtnLabel.textContent = "Comercio / API Key";
  }
}

function openConfigModal() {
  merchantNameInput.value = state.merchantName;
  peyApiKeyInput.value = state.peyApiKey;
  openaiBaseUrlInput.value = state.openaiBaseUrl;
  openaiApiKeyInput.value = state.openaiApiKey;
  setSelectedModel(state.openaiModel);
  modelStatusText.textContent = "";
  configModal.classList.remove("hidden");
}

document.getElementById("openConfigBtn").addEventListener("click", openConfigModal);
document.getElementById("openAiConfigShortcutBtn").addEventListener("click", openConfigModal);

document.querySelectorAll(".preset-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    openaiBaseUrlInput.value = btn.dataset.url;
    setSelectedModel(btn.dataset.model);
    modelStatusText.textContent = `Preset ${btn.textContent} seleccionado. Presiona "Cargar modelos" si ya ingresaste tu API Key.`;
  });
});

document.getElementById("loadModelsBtn").addEventListener("click", async () => {
  const baseUrl = openaiBaseUrlInput.value.trim() || "https://api.openai.com/v1";
  const apiKey = openaiApiKeyInput.value.trim();
  const loadBtn = document.getElementById("loadModelsBtn");
  loadBtn.disabled = true;
  loadBtn.textContent = "Cargando...";
  modelStatusText.textContent = `Consultando ${baseUrl}/models...`;

  try {
    const res = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.AI_MODELS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl, apiKey })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || data.error || "Error cargando modelos");
    }

    const models = data.models || [];
    if (modelSelectControl) {
      modelSelectControl.clearOptions();
      models.forEach((m) => modelSelectControl.addOption({ value: m.id, text: m.id }));
      modelSelectControl.refreshOptions(false);
    } else {
      openaiModelSelect.innerHTML = "";
      models.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.id;
        openaiModelSelect.appendChild(opt);
      });
    }
    if (models.length > 0) {
      const current = getSelectedModel();
      const chosen = models.some((m) => m.id === current) ? current : models[0].id;
      setSelectedModel(chosen);
    }
    modelStatusText.textContent = `✓ ${models.length} modelos disponibles desde ${data.baseUrl}`;
  } catch (err) {
    modelStatusText.textContent = `Error: ${err.message}`;
  } finally {
    loadBtn.disabled = false;
    loadBtn.textContent = "Cargar modelos";
  }
});

document.getElementById("closeConfigBtn").addEventListener("click", () => {
  configModal.classList.add("hidden");
});

configModal.addEventListener("click", (e) => {
  if (e.target === configModal) configModal.classList.add("hidden");
});

document.getElementById("configForm").addEventListener("submit", (e) => {
  e.preventDefault();
  state.merchantName = merchantNameInput.value.trim() || "Mi negocio";
  state.peyApiKey = peyApiKeyInput.value.trim();
  state.openaiBaseUrl = openaiBaseUrlInput.value.trim() || "https://api.openai.com/v1";
  state.openaiApiKey = openaiApiKeyInput.value.trim();
  state.openaiModel = getSelectedModel().trim() || "gpt-4o-mini";

  try {
    localStorage.setItem(
      "cobrosmart_byok",
      JSON.stringify({
        merchantName: state.merchantName,
        peyApiKey: state.peyApiKey,
        openaiBaseUrl: state.openaiBaseUrl,
        openaiApiKey: state.openaiApiKey,
        openaiModel: state.openaiModel
      })
    );
  } catch {}

  syncHeaderConfigStatus();
  configModal.classList.add("hidden");
  fetchRagInsights();
});

//principal
const amountInput = document.getElementById("amountInput");
const conceptInput = document.getElementById("conceptInput");
const generateQrBtn = document.getElementById("generateQrBtn");
const qrPlaceholderState = document.getElementById("qrPlaceholderState");
const qrWaitingState = document.getElementById("qrWaitingState");
const qrSuccessState = document.getElementById("qrSuccessState");

function updateLivePreview() {
  const amount = parseFloat(amountInput.value) || 0;
  const concept = conceptInput.value.trim() || "Cobro CoDi";
  document.getElementById("previewAmountText").textContent = formatMoney(amount);
  document.getElementById("previewConceptText").textContent = concept;
}

amountInput.addEventListener("input", updateLivePreview);
conceptInput.addEventListener("input", updateLivePreview);

document.querySelectorAll(".chip[data-add]").forEach((chip) => {
  chip.addEventListener("click", () => {
    const current = parseFloat(amountInput.value) || 0;
    const add = parseFloat(chip.dataset.add);
    amountInput.value = (current + add).toFixed(2);
    updateLivePreview();
  });
});

document.getElementById("clearAmountBtn").addEventListener("click", () => {
  amountInput.value = "";
  conceptInput.value = "";
  updateLivePreview();
});

generateQrBtn.addEventListener("click", async () => {
  const amount = parseFloat(amountInput.value);
  if (!amount || amount <= 0) {
    alert("Ingresa un monto válido mayor a $0.");
    amountInput.focus();
    return;
  }

  const concept = conceptInput.value.trim() || "Cobro CoDi";
  generateQrBtn.disabled = true;
  generateQrBtn.textContent = "Generando QR...";

  try {
    let qrData;
    if (CONFIG.USE_MOCK) {
      const ref = "CODI-" + Math.floor(1000 + Math.random() * 9000);
      const payload = encodeURIComponent(`CODI|${ref}|${amount.toFixed(2)}`);
      qrData = {
        txId: ref,
        referencia: ref,
        qrUrl: `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${payload}`
      };
    } else {
      const headers = { "Content-Type": "application/json" };
      if (state.peyApiKey) headers["X-Pey-Api-Key"] = state.peyApiKey;

      const res = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.CREATE_QR}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ monto: amount, concepto: concept })
      });
      qrData = await res.json();
      if (!res.ok) {
        throw new Error(qrData.detail || qrData.error || "Error al generar QR");
      }
    }

    state.currentTx = { ...qrData, amount, concept };
    showQrWaiting(state.currentTx);
  } catch (err) {
    alert(err.message || "Error al generar el QR.");
    console.error(err);
  } finally {
    generateQrBtn.disabled = false;
    generateQrBtn.textContent = "Generar QR CoDi";
  }
});

function showQrWaiting(tx) {
  qrPlaceholderState.classList.add("hidden");
  qrWaitingState.classList.remove("hidden");
  qrSuccessState.classList.add("hidden");

  document.getElementById("qrAmountText").textContent = formatMoney(tx.amount);
  document.getElementById("qrConceptText").textContent = tx.concept;
  document.getElementById("qrImage").src = tx.qrUrl;
  document.getElementById("qrRefText").textContent = `Ref: ${tx.referencia}`;

  if (!CONFIG.USE_MOCK) {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(() => checkPaymentStatus(tx.txId), 3000);
  }
}

document.getElementById("copyRefBtn").addEventListener("click", async () => {
  if (!state.currentTx) return;
  try {
    await navigator.clipboard.writeText(state.currentTx.referencia);
    const btn = document.getElementById("copyRefBtn");
    btn.textContent = "¡Copiada!";
    setTimeout(() => (btn.textContent = "Copiar ref"), 1500);
  } catch (e) {
    console.error(e);
  }
});

async function checkPaymentStatus(txId) {
  try {
    const res = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.CHECK_STATUS}/${txId}`);
    const data = await res.json();
    if (data.pagado) {
      clearInterval(state.pollTimer);
      confirmPaymentReceived();
    }
  } catch (e) {
    console.error("Consultando estado de pago...", e);
  }
}

function confirmPaymentReceived() {
  if (!state.currentTx) return;
  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 5);

  qrPlaceholderState.classList.add("hidden");
  qrWaitingState.classList.add("hidden");
  qrSuccessState.classList.remove("hidden");

  document.getElementById("paidAmountText").textContent = formatMoney(state.currentTx.amount);
  document.getElementById("paidMetaText").textContent =
    `Confirmado vía CoDi • Folio ${state.currentTx.referencia}`;

  state.transactions.unshift({
    id: state.currentTx.referencia,
    concept: state.currentTx.concept,
    amount: state.currentTx.amount,
    time: timeStr
  });

  renderTransactions();
  updateDashboardFromTransactions();
}

function resetQrPanelToPlaceholder() {
  clearInterval(state.pollTimer);
  qrPlaceholderState.classList.remove("hidden");
  qrWaitingState.classList.add("hidden");
  qrSuccessState.classList.add("hidden");
  state.currentTx = null;
}

document.getElementById("simulatePaidBtn").addEventListener("click", async () => {
  if (!CONFIG.USE_MOCK && state.currentTx) {
    const headers = { "Content-Type": "application/json" };
    if (state.peyApiKey) headers["X-Pey-Api-Key"] = state.peyApiKey;
    try {
      await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.CONFIRM_PAYMENT}/${state.currentTx.txId}`, {
        method: "POST",
        headers,
        body: "{}"
      });
    } catch (e) {
      console.error(e);
    }
  }
  confirmPaymentReceived();
  fetchRagInsights();
});
document.getElementById("cancelQrBtn").addEventListener("click", resetQrPanelToPlaceholder);

document.getElementById("newChargeBtn").addEventListener("click", () => {
  resetQrPanelToPlaceholder();
  amountInput.value = "";
  conceptInput.value = "";
  updateLivePreview();
});

//cobros panel ia
function renderTransactions() {
  const list = document.getElementById("recentTxList");
  list.innerHTML = "";
  let total = 0;

  if (state.transactions.length === 0) {
    list.innerHTML = `<li class="empty-box">Aún no hay cobros registrados hoy.</li>`;
    document.getElementById("todayTotalText").textContent = `Total: $0.00 MXN`;
    return;
  }

  state.transactions.forEach((tx) => {
    total += tx.amount;
    const li = document.createElement("li");
    li.className = "tx-item";
    li.innerHTML = `
      <div>
        <strong>${tx.concept}</strong>
        <small>${tx.id} • ${tx.time} hrs</small>
      </div>
      <span class="tx-price">+${formatMoney(tx.amount)}</span>
    `;
    list.appendChild(li);
  });

  document.getElementById("todayTotalText").textContent = `Total: ${formatMoney(total)}`;
}

document.getElementById("addProductForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nameInput = document.getElementById("productNameInput");
  const priceInput = document.getElementById("productPriceInput");
  const stockInput = document.getElementById("productStockInput");

  const name = nameInput.value.trim();
  const price = parseFloat(priceInput.value);
  const stock = parseInt(stockInput.value, 10);

  if (!name || Number.isNaN(price) || price < 0 || Number.isNaN(stock) || stock < 0) {
    return;
  }

  let savedId = Date.now();
  if (!CONFIG.USE_MOCK) {
    try {
      const headers = { "Content-Type": "application/json" };
      if (state.peyApiKey) headers["X-Pey-Api-Key"] = state.peyApiKey;
      const res = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.PRODUCTS}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ nombre: name, precio: price, stock })
      });
      if (res.ok) {
        const created = await res.json();
        savedId = created.id || savedId;
      }
    } catch (err) {
      console.error(err);
    }
  }

  state.products.push({
    id: savedId,
    name,
    price,
    stock
  });

  nameInput.value = "";
  priceInput.value = "";
  stockInput.value = "";

  renderStock(document.getElementById("searchStockInput").value);
  fetchRagInsights();
});

function renderStock(filter = "") {
  const list = document.getElementById("stockList");
  list.innerHTML = "";
  let lowCount = 0;

  const filtered = state.products.filter((p) =>
    p.name.toLowerCase().includes(filter.toLowerCase())
  );

  state.products.forEach((p) => {
    if (p.stock <= 5) lowCount++;
  });

  if (filtered.length === 0) {
    list.innerHTML = `<li class="empty-box">Aquí van los productos. Agrega uno a la izquierda para comenzar.</li>`;
    document.getElementById("lowStockCount").textContent = `${lowCount} bajos`;
    return;
  }

  filtered.forEach((product) => {
    const li = document.createElement("li");
    li.className = "stock-item";
    li.innerHTML = `
      <div>
        <strong>${product.name}</strong>
        <small>${formatMoney(product.price)} • <span class="${product.stock <= 5 ? "low-badge" : ""}">Stock: ${product.stock}</span></small>
      </div>
      <div class="stock-controls">
        <button type="button" class="qty-btn" onclick="updateStock(${product.id}, -1)">-</button>
        <strong>${product.stock}</strong>
        <button type="button" class="qty-btn" onclick="updateStock(${product.id}, 1)">+</button>
        <button type="button" class="btn-charge-item" onclick="addProductToCharge(${product.id})">+ Cobrar</button>
      </div>
    `;
    list.appendChild(li);
  });

  document.getElementById("lowStockCount").textContent = `${lowCount} bajos`;
}

window.updateStock = function (id, delta) {
  const item = state.products.find((p) => p.id === id);
  if (!item) return;
  item.stock = Math.max(0, item.stock + delta);
  renderStock(document.getElementById("searchStockInput").value);
};

window.addProductToCharge = function (id) {
  const item = state.products.find((p) => p.id === id);
  if (!item) return;

  const currentAmount = parseFloat(amountInput.value) || 0;
  amountInput.value = (currentAmount + item.price).toFixed(2);

  const currentConcept = conceptInput.value.trim();
  conceptInput.value = currentConcept ? `${currentConcept}, ${item.name}` : item.name;

  updateLivePreview();
  switchView("view-cobrar");
};

document.getElementById("searchStockInput").addEventListener("input", (e) => {
  renderStock(e.target.value);
});

function updateDashboardFromTransactions() {
  const salesEl = document.getElementById("kpiSales");
  const avgEl = document.getElementById("kpiAvgTicket");
  const peakEl = document.getElementById("kpiPeakHour");
  const topEl = document.getElementById("kpiTopProduct");

  if (state.transactions.length === 0) {
    salesEl.textContent = "$0.00 MXN";
    avgEl.textContent = "$0.00 MXN";
    if (peakEl) peakEl.textContent = "Sin datos aún";
    if (topEl) topEl.textContent = "Sin datos aún";
    return;
  }

  const total = state.transactions.reduce((acc, tx) => acc + tx.amount, 0);
  const avg = total / state.transactions.length;
  salesEl.textContent = formatMoney(total);
  avgEl.textContent = formatMoney(avg);

  const hourCounts = {};
  const conceptCounts = {};
  state.transactions.forEach((tx) => {
    const hour = (tx.time || "").slice(0, 2);
    if (hour && hour !== "--") hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    const concept = tx.concept || "Cobro CoDi";
    conceptCounts[concept] = (conceptCounts[concept] || 0) + 1;
  });

  const peakHour = Object.entries(hourCounts).sort((a, b) => b[1] - a[1])[0];
  const topConcept = Object.entries(conceptCounts).sort((a, b) => b[1] - a[1])[0];
  if (peakEl) peakEl.textContent = peakHour ? `${peakHour[0]}:00 hrs` : "Ahora";
  if (topEl) topEl.textContent = topConcept ? topConcept[0] : "Cobro CoDi";
}

function renderAI() {
  const container = document.getElementById("aiRecommendations");
  const badge = document.getElementById("ragProviderBadge");
  const answerBox = document.getElementById("ragAnswerBox");
  const answerText = document.getElementById("ragAnswerText");
  const sourcesList = document.getElementById("ragSourcesList");

  badge.textContent = state.ragModeLabel;
  container.innerHTML = "";

  if (state.ragAnswer) {
    answerText.textContent = state.ragAnswer;
    sourcesList.innerHTML = "";
    state.ragSources.forEach((src) => {
      const chip = document.createElement("span");
      chip.className = "rag-source-chip";
      chip.textContent = `${src.source}: ${src.title} (${src.score})`;
      sourcesList.appendChild(chip);
    });
    answerBox.classList.remove("hidden");
  } else {
    answerBox.classList.add("hidden");
  }

  if (state.aiRecommendations.length === 0) {
    container.innerHTML = `<div class="empty-box">Aún no hay recomendaciones de la IA. Se mostrarán cuando haya datos o conexión con el módulo de IA.</div>`;
    return;
  }

  state.aiRecommendations.forEach((rec) => {
    const div = document.createElement("div");
    div.className = "ai-tip";
    div.innerHTML = `
      ${rec.category ? `<span class="ai-category">${rec.category}</span>` : ""}
      <strong>${rec.title}</strong>
      <p>${rec.detail}</p>
    `;
    container.appendChild(div);
  });
}

function renderRagDocs() {
  const list = document.getElementById("ragDocsList");
  document.getElementById("ragDocCount").textContent = String(state.ragDocs.length);
  list.innerHTML = "";
  state.ragDocs.forEach((doc) => {
    const li = document.createElement("li");
    li.className = "rag-doc-item";
    li.innerHTML = `<strong>[${doc.category}] ${doc.title}</strong><span>${doc.content}</span>`;
    list.appendChild(li);
  });
}

async function fetchRagDocs() {
  if (CONFIG.USE_MOCK) return;
  try {
    const res = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.RAG_DOCS}`);
    if (!res.ok) return;
    const data = await res.json();
    state.ragDocs = data.documents || [];
    renderRagDocs();
  } catch (err) {
    console.error(err);
  }
}

async function fetchRagInsights(query = "") {
  if (CONFIG.USE_MOCK) return;
  const refreshBtn = document.getElementById("refreshAiBtn");
  const askBtn = document.getElementById("askRagBtn");
  refreshBtn.disabled = true;
  askBtn.disabled = true;
  refreshBtn.textContent = "Analizando...";

  try {
    const res = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.AI_INSIGHTS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        baseUrl: state.openaiBaseUrl,
        apiKey: state.openaiApiKey,
        model: state.openaiModel
      })
    });
    const data = await res.json();
    state.aiRecommendations = data.recommendations || [];
    state.ragAnswer = data.providerError
      ? `${data.answer} (Aviso BYOK: ${data.providerError})`
      : data.answer || "";
    state.ragSources = data.retrievedSources || [];
    state.ragModeLabel =
      data.mode === "rag_byok_llm"
        ? `BYOK • ${data.model}`
        : `RAG Local (${data.model || "BM25"})`;
    renderAI();
  } catch (err) {
    console.error("Error consultando RAG:", err);
  } finally {
    refreshBtn.disabled = false;
    askBtn.disabled = false;
    refreshBtn.textContent = "Actualizar";
  }
}

document.getElementById("refreshAiBtn").addEventListener("click", () => {
  const q = document.getElementById("ragQueryInput").value.trim();
  fetchRagInsights(q);
});

document.getElementById("ragQueryForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = document.getElementById("ragQueryInput").value.trim();
  fetchRagInsights(q);
});

document.getElementById("addRagDocForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const titleEl = document.getElementById("ragDocTitleInput");
  const catEl = document.getElementById("ragDocCategoryInput");
  const contentEl = document.getElementById("ragDocContentInput");

  const title = titleEl.value.trim();
  const category = catEl.value.trim() || "Negocio";
  const content = contentEl.value.trim();
  if (!title || !content) return;

  try {
    const res = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.RAG_DOCS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, category, content })
    });
    if (res.ok) {
      titleEl.value = "";
      contentEl.value = "";
      await fetchRagDocs();
      await fetchRagInsights(document.getElementById("ragQueryInput").value.trim());
    }
  } catch (err) {
    console.error(err);
  }
});

async function loadBackendInitialData() {
  if (CONFIG.USE_MOCK) return;
  try {
    const [txRes, prodRes] = await Promise.all([
      fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.TRANSACTIONS}`),
      fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.PRODUCTS}`)
    ]);
    if (txRes.ok) {
      const txData = await txRes.json();
      state.transactions = (txData.transactions || [])
        .filter((t) => t.pagado)
        .map((t) => ({
          id: t.referencia,
          concept: t.concepto,
          amount: t.monto,
          time: (t.paidAt || t.createdAt || "").slice(11, 16) || "--:--"
        }));
      renderTransactions();
      updateDashboardFromTransactions();
    }
    if (prodRes.ok) {
      const prodData = await prodRes.json();
      state.products = (prodData.products || []).map((p) => ({
        id: p.id,
        name: p.nombre,
        price: p.precio,
        stock: p.stock
      }));
      renderStock();
    }
  } catch (err) {
    console.error(err);
  }
  await Promise.all([fetchRagDocs(), fetchRagInsights()]);
}

function formatMoney(num) {
  return `$${Number(num).toFixed(2)} MXN`;
}

// Inicializar todo limpio
syncHeaderConfigStatus();
updateLivePreview();
renderTransactions();
renderStock();
updateDashboardFromTransactions();
renderAI();
loadBackendInitialData();