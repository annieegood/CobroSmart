//es para lo del conectar con el api y no se que 
const CONFIG = {
  USE_MOCK: true,
  API_BASE_URL: "https://tu-backend-pendiente.com/api",
  ENDPOINTS: {
    CREATE_QR: "/pagos/crear-qr",
    CHECK_STATUS: "/pagos/estado",
    PRODUCTS: "/productos",
    AI_INSIGHTS: "/ia/recomendaciones"
  }
};

// limpio
const state = {
  merchantName: "Mi negocio",
  peyApiKey: "",
  currentTx: null,
  pollTimer: null,
  transactions: [],
  products: [],
  aiRecommendations: []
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

document.getElementById("openConfigBtn").addEventListener("click", () => {
  merchantNameInput.value = state.merchantName;
  peyApiKeyInput.value = state.peyApiKey;
  configModal.classList.remove("hidden");
});

document.getElementById("closeConfigBtn").addEventListener("click", () => {
  configModal.classList.add("hidden");
});

configModal.addEventListener("click", (e) => {
  if (e.target === configModal) configModal.classList.add("hidden");
});

document.getElementById("configForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const newName = merchantNameInput.value.trim() || "Mi negocio";
  const newKey = peyApiKeyInput.value.trim();

  state.merchantName = newName;
  state.peyApiKey = newKey;

  document.getElementById("storeNameDisplay").textContent = `${newName} • Punto de venta`;
  const apiDot = document.getElementById("apiDot");
  const configBtnLabel = document.getElementById("configBtnLabel");

  if (newKey) {
    apiDot.classList.add("configured");
    configBtnLabel.textContent = "API Key lista";
  } else {
    apiDot.classList.remove("configured");
    configBtnLabel.textContent = "Comercio / API Key";
  }

  configModal.classList.add("hidden");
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
    }

    state.currentTx = { ...qrData, amount, concept };
    showQrWaiting(state.currentTx);
  } catch (err) {
    alert("Error al generar el QR.");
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

document.getElementById("simulatePaidBtn").addEventListener("click", confirmPaymentReceived);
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

document.getElementById("addProductForm").addEventListener("submit", (e) => {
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

  state.products.push({
    id: Date.now(),
    name,
    price,
    stock
  });

  nameInput.value = "";
  priceInput.value = "";
  stockInput.value = "";

  renderStock(document.getElementById("searchStockInput").value);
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

  if (state.transactions.length === 0) {
    salesEl.textContent = "$0.00 MXN";
    avgEl.textContent = "$0.00 MXN";
    return;
  }

  const total = state.transactions.reduce((acc, tx) => acc + tx.amount, 0);
  const avg = total / state.transactions.length;
  salesEl.textContent = formatMoney(total);
  avgEl.textContent = formatMoney(avg);
}

function renderAI() {
  const container = document.getElementById("aiRecommendations");
  container.innerHTML = "";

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

function formatMoney(num) {
  return `$${Number(num).toFixed(2)} MXN`;
}

// Inicializar todo limpio
updateLivePreview();
renderTransactions();
renderStock();
updateDashboardFromTransactions();
renderAI();