// Simple in-browser data store using localStorage
const STORAGE_KEYS = {
  USERS: "egadget_users",
  GADGETS: "egadget_gadgets",
  RENTALS: "egadget_rentals",
  SESSION: "egadget_currentUser",
};

function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveToStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function uid() {
  return "id-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/** Safe text for HTML (names, titles from storage). */
function escapeHtml(str) {
  if (str == null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function activateDashboardTab(panelId) {
  document.querySelectorAll("#dashboardView .tab").forEach((t) => {
    t.classList.toggle("active", t.getAttribute("data-tab") === panelId);
  });
  document.querySelectorAll("#dashboardView .tab-panel").forEach((p) => {
    p.classList.toggle("active-panel", p.id === panelId);
  });
}

function openTermsModal() {
  document.getElementById("termsModal")?.classList.remove("hidden");
}

function closeTermsModal() {
  document.getElementById("termsModal")?.classList.add("hidden");
}

function buildReceiptHtml(rental) {
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  const gadget = gadgets.find((g) => g.id === rental.gadgetId);
  const renter = users.find((u) => u.id === rental.userId) || getCurrentUser();
  const vendorName = getVendorLabel(rental.vendorId ?? gadget?.vendorId, users);
  const start = new Date(rental.startDate);
  const end = rental.endDate ? new Date(rental.endDate) : new Date(start.getTime() + rental.days * 24 * 60 * 60 * 1000);
  const dep = rental.depositAmount ?? 0;
  const rentFee = rental.totalPrice ?? 0;
  const grand = rentFee + dep;
  const ff = rental.fulfillment === "delivery" ? "Vendor delivery" : "Customer pickup";

  return `
    <div class="receipt-header">
      <p class="receipt-meta">Reference: <strong>${escapeHtml(rental.id)}</strong></p>
      <p class="receipt-meta">Booked: ${start.toLocaleString()}</p>
    </div>
    <table class="receipt-table">
      <tbody>
        <tr><td>Renter</td><td>${escapeHtml(renter?.name || renter?.email || "—")}</td></tr>
        <tr><td>Email</td><td>${escapeHtml(renter?.email || "—")}</td></tr>
        <tr><td>Item</td><td>${escapeHtml(gadget?.name || "Gadget")} ${rental.quantity > 1 ? `×${rental.quantity}` : ""}</td></tr>
        ${rental.quantity > 1 ? `<tr><td>Quantity</td><td>${rental.quantity}</td></tr>` : ""}
        <tr><td>Vendor</td><td>${escapeHtml(vendorName)}</td></tr>
        <tr><td>Rental period</td><td>${rental.days} day(s) · ${start.toLocaleDateString()} → ${end.toLocaleDateString()}</td></tr>
        <tr><td>Fulfillment</td><td>${ff}</td></tr>
        <tr><td>Government ID</td><td>${escapeHtml(rental.governmentDocumentName || "Uploaded")}</td></tr>
        <tr><td>Rental fee</td><td>₹${rentFee}</td></tr>
        <tr><td>Security deposit (held)</td><td>₹${dep}</td></tr>
        <tr class="receipt-total"><td><strong>Total due (demo)</strong></td><td><strong>₹${grand}</strong></td></tr>
      </tbody>
    </table>
    <p class="receipt-footnote">This is a demonstration booking. Payment processing is not connected. Deposit is released per return inspection and the rental terms you accepted.</p>
  `;
}

function openRentalReceiptModal(rental) {
  const body = document.getElementById("receiptModalBody");
  const modal = document.getElementById("receiptModal");
  if (!body || !modal) return;
  body.innerHTML = buildReceiptHtml(rental);
  modal.classList.remove("hidden");
}

function closeReceiptModal() {
  document.getElementById("receiptModal")?.classList.add("hidden");
}

function defaultDepositForGadget(pricePerDay) {
  const p = Number(pricePerDay) || 199;
  return Math.min(15000, Math.max(500, Math.round(p * 7)));
}

function getVendorLabel(vendorId, users) {
  if (!vendorId) return "Platform";
  const v = users.find((u) => u.id === vendorId);
  if (!v) return "Vendor";
  return v.businessName || v.name || "Vendor";
}

function migrateStoredData() {
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  let gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  let rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  let changed = false;

  gadgets = gadgets.map((g) => {
    const ng = { ...g };
    if (ng.deposit == null || ng.deposit === undefined) {
      ng.deposit = defaultDepositForGadget(ng.pricePerDay);
      changed = true;
    }
    if (ng.fulfillmentDelivery === undefined) {
      ng.fulfillmentDelivery = true;
      ng.fulfillmentPickup = true;
      changed = true;
    }
    if (ng.vendorId === undefined) {
      ng.vendorId = null;
      changed = true;
    }
    return ng;
  });

  rentals = rentals.map((r) => {
    const nr = { ...r };
    const g = gadgets.find((x) => x.id === nr.gadgetId);
    if ((nr.depositAmount == null || nr.depositAmount === undefined) && g) {
      nr.depositAmount = g.deposit ?? 0;
      changed = true;
    }
    if (!nr.fulfillment) {
      nr.fulfillment = "pickup";
      changed = true;
    }
    if (!nr.agreementAcceptedAt && nr.startDate) {
      nr.agreementAcceptedAt = nr.startDate;
      changed = true;
    }
    if (nr.returnCondition === undefined) {
      nr.returnCondition = nr.status === "returned" ? "good" : null;
      changed = true;
    }
    if (!nr.depositRefundStatus) {
      if (nr.status === "active") nr.depositRefundStatus = "held";
      else if (nr.status === "returned") nr.depositRefundStatus = "refunded";
      else nr.depositRefundStatus = "held";
      changed = true;
    }
    return nr;
  });

  if (changed) {
    saveToStorage(STORAGE_KEYS.GADGETS, gadgets);
    saveToStorage(STORAGE_KEYS.RENTALS, rentals);
  }
}

function seedDemoData() {
  const existingUsers = loadFromStorage(STORAGE_KEYS.USERS, []);
  const existingGadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);

  if (!existingUsers.some((u) => u.role === "admin")) {
    existingUsers.push({
      id: uid(),
      name: "Admin",
      email: "admin@gadgets.com",
      password: "admin123", // For demo only
      role: "admin",
    });
  }

  let demoVendorId = null;
  if (!existingUsers.some((u) => u.email === "vendor@demo.com")) {
    demoVendorId = uid();
    existingUsers.push({
      id: demoVendorId,
      name: "Demo Vendor",
      email: "vendor@demo.com",
      password: "vendor123",
      role: "vendor",
      businessName: "Campus Tech Rentals",
    });
  } else {
    demoVendorId = existingUsers.find((u) => u.email === "vendor@demo.com")?.id || null;
  }

  if (!existingGadgets.length) {
    const mk = (partial) => ({
      fulfillmentDelivery: true,
      fulfillmentPickup: true,
      deposit: defaultDepositForGadget(partial.pricePerDay),
      vendorId: null,
      ...partial,
    });
    existingGadgets.push(
      mk({
        id: uid(),
        name: "Lenovo Ideapad Slim 5",
        category: "laptop",
        pricePerDay: 299,
        quantity: 4,
        vendorId: demoVendorId,
        description: "Lightweight laptop ideal for coding, presentations, and online classes.",
        specs: ["Intel Core i5 12th Gen", "16GB RAM", "512GB SSD", '15.6" FHD'],
        image:
          "https://images.pexels.com/photos/1181249/pexels-photo-1181249.jpeg?auto=compress&cs=tinysrgb&w=1200",
      }),
      mk({
        id: uid(),
        name: "Canon EOS 80D DSLR",
        category: "camera",
        pricePerDay: 349,
        quantity: 3,
        vendorId: demoVendorId,
        description: "Versatile DSLR suited for campus events, photography clubs, and vlogging.",
        specs: ["24.2 MP", "Dual Pixel AF", "1080p 60fps video", "18-135mm lens"],
        image:
          "https://images.pexels.com/photos/51383/photo-camera-subject-photographer-51383.jpeg?auto=compress&cs=tinysrgb&w=1200",
      }),
      mk({
        id: uid(),
        name: "Apple iPad (9th Gen)",
        category: "tablet",
        pricePerDay: 149,
        quantity: 5,
        description: "Perfect for digital note-taking, e-books, and online exams.",
        specs: ['10.2" Retina display', "64GB Storage", "Apple Pencil support"],
        image:
          "https://images.pexels.com/photos/8092483/pexels-photo-8092483.jpeg?auto=compress&cs=tinysrgb&w=1200",
      }),
      mk({
        id: uid(),
        name: "Epson Full HD Projector",
        category: "projector",
        pricePerDay: 399,
        quantity: 2,
        description: "Bright projector for seminars, club activities, and movie nights.",
        specs: ["Full HD 1080p", "3000 lumens", "HDMI / VGA"],
        image:
          "https://images.pexels.com/photos/6898859/pexels-photo-6898859.jpeg?auto=compress&cs=tinysrgb&w=1200",
      })
    );
  }

  saveToStorage(STORAGE_KEYS.USERS, existingUsers);
  saveToStorage(STORAGE_KEYS.GADGETS, existingGadgets);
  if (!loadFromStorage(STORAGE_KEYS.RENTALS, null)) {
    saveToStorage(STORAGE_KEYS.RENTALS, []);
  }
}

function populateAdminVendorSelect() {
  const sel = document.getElementById("gadgetVendorId");
  if (!sel) return;
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  const vendors = users.filter((u) => u.role === "vendor");
  const current = sel.value;
  sel.innerHTML = '<option value="">Platform inventory</option>';
  vendors.forEach((v) => {
    const opt = document.createElement("option");
    opt.value = v.id;
    opt.textContent = v.businessName ? `${v.businessName} (${v.email})` : v.email;
    sel.appendChild(opt);
  });
  if (current) sel.value = current;
}

// Session helpers
function getCurrentUser() {
  return loadFromStorage(STORAGE_KEYS.SESSION, null);
}

function setCurrentUser(user) {
  saveToStorage(STORAGE_KEYS.SESSION, user);
}

function clearSession() {
  localStorage.removeItem(STORAGE_KEYS.SESSION);
}

function syncSessionWithUsers() {
  const s = getCurrentUser();
  if (!s?.id) return;
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  const full = users.find((u) => u.id === s.id);
  if (full) {
    setCurrentUser({
      id: full.id,
      name: full.name,
      email: full.email,
      role: full.role,
      businessName: full.businessName,
    });
  }
}

// UI helpers
function showToast(message, type = "success") {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.remove("hidden", "toast-success", "toast-error");
  toast.classList.add(type === "error" ? "toast-error" : "toast-success");
  setTimeout(() => {
    toast.classList.add("hidden");
  }, 2600);
}

function setView(viewId) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active-view"));
  const view = document.getElementById(viewId);
  if (view) view.classList.add("active-view");

  document.querySelectorAll(".nav-link").forEach((link) => {
    const id = link.getAttribute("data-view");
    link.classList.toggle("active", id === viewId);
  });

  const main = document.querySelector(".main-content");
  if (main) main.scrollTop = 0;
}

function requireAuth(callback) {
  const user = getCurrentUser();
  if (!user) {
    openAuthModal("login");
    showToast("Please log in to continue.", "error");
    return false;
  }
  if (typeof callback === "function") callback(user);
  return true;
}

// Auth modal
const authModal = document.getElementById("authModal");
const authError = document.getElementById("authError");
const authSuccess = document.getElementById("authSuccess");

function openAuthModal(tab = "login") {
  authModal.classList.remove("hidden");
  switchAuthTab(tab);
  authError.classList.add("hidden");
  authSuccess.classList.add("hidden");
}

function closeAuthModal() {
  authModal.classList.add("hidden");
}

function switchAuthTab(tab) {
  document.querySelectorAll(".modal-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-auth-tab") === tab);
  });
  document.querySelectorAll(".auth-form").forEach((form) => {
    form.classList.toggle("active-auth-form", form.id.startsWith(tab));
  });
}

// Rendering helpers
function renderFeatured() {
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  const container = document.getElementById("featuredGadgets");
  container.innerHTML = "";
  const featured = gadgets.slice(0, 3);

  featured.forEach((g) => {
    const dep = g.deposit != null ? g.deposit : defaultDepositForGadget(g.pricePerDay);
    const vendorLine = getVendorLabel(g.vendorId, users);
    const card = document.createElement("article");
    card.className = "gadget-card";
    card.innerHTML = `
      <div class="gadget-image" style="background-image:url('${g.image || ""}')">
        <span class="gadget-badge">${g.category.toUpperCase()}</span>
        <span class="gadget-status ${g.quantity > 0 ? "available" : "unavailable"}">
          ${g.quantity > 0 ? "Available" : "Out of stock"}
        </span>
      </div>
      <div class="gadget-title-row">
        <h3 class="gadget-title">${escapeHtml(g.name)}</h3>
        <div class="gadget-price">₹${g.pricePerDay}<span>/day</span></div>
      </div>
      <p class="small-text vendor-line">Sold by <strong>${escapeHtml(vendorLine)}</strong> · Deposit ₹${dep}</p>
      <p class="small-text" style="color:#9ca3af;margin:0 0 6px;">${escapeHtml(g.description)}</p>
      <div class="gadget-meta">
        <span>${g.specs?.[0] || ""}</span>
        <span>${g.quantity} in stock</span>
      </div>
      <div class="gadget-actions">
        <button class="btn btn-primary btn-small" data-action="rent" data-id="${g.id}" ${
      g.quantity <= 0 ? "disabled" : ""
    }>Quick rent</button>
        <button class="btn btn-outline btn-small" data-action="details" data-id="${g.id}">View details</button>
      </div>
    `;
    container.appendChild(card);
  });
}

function renderCatalog() {
  const catalog = document.getElementById("gadgetCatalog");
  const emptyState = document.getElementById("catalogEmptyState");
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);

  const categoryFilter = document.getElementById("filterCategory").value;
  const availabilityFilter = document.getElementById("filterAvailability").value;

  let filtered = [...gadgets];
  if (categoryFilter !== "all") {
    filtered = filtered.filter((g) => g.category === categoryFilter);
  }
  if (availabilityFilter === "available") {
    filtered = filtered.filter((g) => g.quantity > 0);
  }

  catalog.innerHTML = "";
  if (!filtered.length) {
    emptyState.classList.remove("hidden");
    return;
  }
  emptyState.classList.add("hidden");

  filtered.forEach((g) => {
    const dep = g.deposit != null ? g.deposit : defaultDepositForGadget(g.pricePerDay);
    const vendorLine = getVendorLabel(g.vendorId, users);
    const card = document.createElement("article");
    card.className = "gadget-card";
    card.innerHTML = `
      <div class="gadget-image" style="background-image:url('${g.image || ""}')">
        <span class="gadget-badge">${g.category.toUpperCase()}</span>
        <span class="gadget-status ${g.quantity > 0 ? "available" : "unavailable"}">
          ${g.quantity > 0 ? "Available" : "Out of stock"}
        </span>
      </div>
      <div class="gadget-title-row">
        <h3 class="gadget-title">${escapeHtml(g.name)}</h3>
        <div class="gadget-price">₹${g.pricePerDay}<span>/day</span></div>
      </div>
      <p class="small-text vendor-line">${escapeHtml(vendorLine)} · Refundable deposit ₹${dep}</p>
      <p class="small-text" style="color:#9ca3af;margin:0 0 6px;">${escapeHtml(g.description)}</p>
      <div class="gadget-meta">
        <span>${g.specs?.[0] || ""}</span>
        <span>${g.quantity} available</span>
      </div>
      <div class="gadget-actions">
        <button class="btn btn-primary btn-small" data-action="rent" data-id="${g.id}" ${
      g.quantity <= 0 ? "disabled" : ""
    }>Rent now</button>
        <button class="btn btn-outline btn-small" data-action="details" data-id="${g.id}">Details</button>
      </div>
    `;
    catalog.appendChild(card);
  });
}

function renderGadgetDetail(id) {
  const container = document.getElementById("gadgetDetailContent");
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  const gadget = gadgets.find((g) => g.id === id);
  if (!gadget) return;

  const available = gadget.quantity > 0;
  const deposit = gadget.deposit != null ? gadget.deposit : defaultDepositForGadget(gadget.pricePerDay);
  const vendorName = getVendorLabel(gadget.vendorId, users);
  const canDeliver = gadget.fulfillmentDelivery !== false;
  const canPickup = gadget.fulfillmentPickup !== false;
  let defaultFulfillment = "pickup";
  if (canDeliver && !canPickup) defaultFulfillment = "delivery";
  if (!canDeliver && canPickup) defaultFulfillment = "pickup";
  if (canDeliver && canPickup) defaultFulfillment = "delivery";

  const today = new Date();
  const startValue = today.toISOString().slice(0, 10);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const endValue = tomorrow.toISOString().slice(0, 10);

  container.innerHTML = `
    <div class="detail-hero">
      <div class="detail-hero-image" style="background-image:url('${gadget.image || ""}')">
        <span class="gadget-badge" style="top:10px;left:10px;">${gadget.category.toUpperCase()}</span>
        <span class="gadget-status ${available ? "available" : "unavailable"}" style="top:10px;right:10px;">
          ${available ? "Available" : "Out of stock"}
        </span>
      </div>
      <h2>${escapeHtml(gadget.name)}</h2>
      <p class="detail-description">${escapeHtml(gadget.description)}</p>
      <div class="chip-row">
        <span class="chip accent">₹${gadget.pricePerDay} / day</span>
        <span class="chip">Deposit ₹${deposit}</span>
        <span class="chip">${gadget.quantity} in stock</span>
        <span class="chip">Vendor: ${escapeHtml(vendorName)}</span>
      </div>
      <ul class="spec-list">
        ${(gadget.specs || [])
          .map(
            (s) => `
          <li class="spec-pill">${s}</li>
        `
          )
          .join("")}
      </ul>
    </div>
    <div class="detail-panel">
      <h3>Book this gadget</h3>
      <div class="detail-price-row">
        <div class="detail-price">
          ₹${gadget.pricePerDay} <span>per day</span>
        </div>
        <div class="detail-availability">
          <strong>${gadget.quantity} available</strong> · Refundable deposit <strong>₹${deposit}</strong>
        </div>
      </div>
      <form id="rentalForm" class="form">
        <div class="form-group">
          <label for="rentalQuantity">Quantity</label>
          <input type="number" id="rentalQuantity" min="1" max="${gadget.quantity}" value="1" required />
          <span class="field-hint">Choose how many units to rent, up to ${gadget.quantity} available.</span>
        </div>
        <div class="form-group">
          <label for="rentalStartDate">Start date</label>
          <input type="date" id="rentalStartDate" value="${startValue}" min="${startValue}" required />
        </div>
        <div class="form-group">
          <label for="rentalEndDate">End date</label>
          <input type="date" id="rentalEndDate" value="${endValue}" min="${endValue}" required />
        </div>
        <div class="form-group">
          <label for="rentalDays">Rental days</label>
          <input type="number" id="rentalDays" readonly value="1" />
          <span class="field-hint small-text">Days are calculated from the selected dates.</span>
        </div>
        <div class="form-group">
          <label for="governmentIdUpload">Upload government ID</label>
          <input type="file" id="governmentIdUpload" accept=".jpg,.jpeg,.png,.pdf" required />
          <span class="field-hint small-text">Accepted: JPG, PNG, PDF. This document is required to confirm your rental (demo only).</span>
        </div>
        <div class="form-group">
          <span class="label-inline">Handover (like Amazon / Flipkart)</span>
          <div class="fulfillment-options">
            <label class="radio-label ${canDeliver ? "" : "disabled"}">
              <input type="radio" name="fulfillment" value="delivery" ${defaultFulfillment === "delivery" ? "checked" : ""} ${
    canDeliver ? "" : "disabled"
  } />
              Vendor delivers to your address
            </label>
            <label class="radio-label ${canPickup ? "" : "disabled"}">
              <input type="radio" name="fulfillment" value="pickup" ${defaultFulfillment === "pickup" ? "checked" : ""} ${
    canPickup ? "" : "disabled"
  } />
              You pick up from the vendor
            </label>
          </div>
          <span class="field-hint small-text">The vendor sets which options are offered. Delivery details are coordinated after booking (demo).</span>
        </div>
        <div class="form-group agreement-box">
          <label class="checkbox-label">
            <input type="checkbox" id="rentalAgreementCheck" required />
            I agree to the <strong>rental terms</strong>: I will return the gadget in the same condition (normal wear excepted), pay rental fees for the booked days, and understand the security deposit may be adjusted if the item is damaged or missing.
          </label>
          <button type="button" class="btn btn-text btn-small terms-inline-btn" id="openTermsFromDetail">Read full terms</button>
        </div>
        <div class="form-group">
          <label>Payment summary (demo)</label>
          <div class="payment-summary">
            <div class="payment-row"><span>Rental subtotal</span><strong id="rentalSubtotal">₹${gadget.pricePerDay}</strong></div>
            <div class="payment-row"><span>Refundable security deposit (held)</span><strong id="rentalDepositLine">₹${deposit}</strong></div>
            <div class="payment-row total"><span>Total due at booking</span><strong id="rentalGrandTotal">₹${gadget.pricePerDay + deposit}</strong></div>
          </div>
        </div>
        <button type="submit" class="btn btn-primary full-width" ${!available ? "disabled" : ""}>
          ${available ? "Confirm rental & agreement" : "Currently out of stock"}
        </button>
      </form>
    </div>
  `;

  const quantityInput = container.querySelector("#rentalQuantity");
  const startDateInput = container.querySelector("#rentalStartDate");
  const endDateInput = container.querySelector("#rentalEndDate");
  const daysInput = container.querySelector("#rentalDays");
  const governmentIdInput = container.querySelector("#governmentIdUpload");
  const rentalSubtotal = container.querySelector("#rentalSubtotal");
  const rentalDepositLine = container.querySelector("#rentalDepositLine");
  const rentalGrandTotal = container.querySelector("#rentalGrandTotal");
  const rentalForm = container.querySelector("#rentalForm");

  function updateTotals() {
    let quantity = parseInt(quantityInput.value, 10);
    if (!Number.isFinite(quantity) || quantity < 1) quantity = 1;
    if (quantity > gadget.quantity) quantity = gadget.quantity;
    quantityInput.value = quantity;

    const start = new Date(startDateInput.value);
    const end = new Date(endDateInput.value);
    if (startDateInput.value) {
      endDateInput.min = startDateInput.value;
    }

    let days = 1;
    if (startDateInput.value && endDateInput.value) {
      days = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
      if (days < 1) days = 1;
    }
    if (days > 30) days = 30;
    daysInput.value = days;

    const rentalFee = days * gadget.pricePerDay * quantity;
    const totalDeposit = deposit * quantity;
    rentalSubtotal.textContent = `₹${rentalFee}`;
    rentalDepositLine.textContent = `₹${totalDeposit}`;
    rentalGrandTotal.textContent = `₹${rentalFee + totalDeposit}`;
  }

  quantityInput.addEventListener("input", updateTotals);
  startDateInput.addEventListener("change", updateTotals);
  endDateInput.addEventListener("change", updateTotals);

  updateTotals();

  const termsBtn = container.querySelector("#openTermsFromDetail");
  termsBtn?.addEventListener("click", () => openTermsModal());

  rentalForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const agreed = container.querySelector("#rentalAgreementCheck").checked;
    const fulfillmentRadio = container.querySelector('input[name="fulfillment"]:checked');
    const fulfillment = fulfillmentRadio ? fulfillmentRadio.value : "pickup";
    const quantity = parseInt(quantityInput.value, 10) || 1;
    const startDate = startDateInput.value;
    const endDate = endDateInput.value;
    const days = parseInt(daysInput.value, 10) || 1;
    const file = governmentIdInput.files[0];

    if (!startDate || !endDate) {
      showToast("Please select both start and end dates.", "error");
      return;
    }
    if (new Date(endDate) < new Date(startDate)) {
      showToast("End date must be the same day or after the start date.", "error");
      return;
    }
    if (quantity < 1 || quantity > gadget.quantity) {
      showToast("Please choose a quantity within available stock.", "error");
      return;
    }
    if (!file) {
      showToast("Upload a government document before checkout.", "error");
      return;
    }

    const governmentDocument = {
      name: file.name,
      type: file.type,
      size: file.size,
    };

    if (!requireAuth((user) =>
        performRental(user, gadget.id, days, quantity, startDate, endDate, fulfillment, agreed, governmentDocument)
      ))
      return;
  });
}

let pendingReturnRentalId = null;

function computeDepositOutcome(condition, depositAmount) {
  const d = Number(depositAmount) || 0;
  if (condition === "good") {
    return {
      depositRefundStatus: "refunded",
      depositRefundNote: `Deposit ₹${d} — full refund after inspection (demo).`,
    };
  }
  if (condition === "minor") {
    const withheld = Math.round(d * 0.35);
    const refunded = Math.max(0, d - withheld);
    return {
      depositRefundStatus: "partial",
      depositRefundAmount: refunded,
      depositWithheldAmount: withheld,
      depositRefundNote: `Minor wear: ₹${refunded} refunded; ₹${withheld} retained per policy (demo).`,
    };
  }
  return {
    depositRefundStatus: "forfeited",
    depositRefundNote: "Damage reported: deposit may cover repair/replacement. Vendor may escalate (demo).",
  };
}

// Rental logic
function performRental(user, gadgetId, days, quantity, startDate, endDate, fulfillment, agreementAccepted, governmentDocument) {
  if (!agreementAccepted) {
    showToast("Please accept the rental agreement to continue.", "error");
    return;
  }
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  const gadget = gadgets.find((g) => g.id === gadgetId);
  if (!gadget) {
    showToast("Gadget not found.", "error");
    return;
  }
  if (quantity < 1 || quantity > gadget.quantity) {
    showToast("Please choose a valid quantity within available stock.", "error");
    return;
  }
  if (new Date(endDate) < new Date(startDate)) {
    showToast("End date must be the same day or after the start date.", "error");
    return;
  }
  const depositPerUnit = gadget.deposit != null ? gadget.deposit : defaultDepositForGadget(gadget.pricePerDay);
  const totalDeposit = depositPerUnit * quantity;
  let ff = fulfillment === "delivery" ? "delivery" : "pickup";
  if (ff === "delivery" && gadget.fulfillmentDelivery === false) ff = "pickup";
  if (ff === "pickup" && gadget.fulfillmentPickup === false) ff = "delivery";

  const rental = {
    id: uid(),
    userId: user.id,
    gadgetId,
    vendorId: gadget.vendorId || null,
    startDate,
    endDate,
    days,
    quantity,
    totalPrice: days * gadget.pricePerDay * quantity,
    depositAmount: totalDeposit,
    fulfillment: ff,
    agreementAcceptedAt: new Date().toISOString(),
    governmentDocumentName: governmentDocument?.name || null,
    governmentDocumentType: governmentDocument?.type || null,
    returnCondition: null,
    returnNotes: null,
    depositRefundStatus: "held",
    status: "active",
  };
  gadget.quantity -= quantity;
  rentals.push(rental);
  saveToStorage(STORAGE_KEYS.GADGETS, gadgets);
  saveToStorage(STORAGE_KEYS.RENTALS, rentals);
  showToast("Rental confirmed! Opening your booking summary…");
  renderFeatured();
  renderCatalog();
  activateDashboardTab("currentRentals");
  setView("dashboardView");
  renderDashboard();
  renderAdmin();
  renderVendor();
  openRentalReceiptModal(rental);
}

function handleQuickRent(gadgetId) {
  requireAuth((user) => {
    setView("gadgetDetailView");
    renderGadgetDetail(gadgetId);
  });
}

function handleViewDetails(gadgetId) {
  requireAuth(() => {
    setView("gadgetDetailView");
    renderGadgetDetail(gadgetId);
  });
}

function renderDashboard() {
  const user = getCurrentUser();
  if (!user) return;

  const rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const myRentals = rentals.filter((r) => r.userId === user.id);

  const currentContainer = document.getElementById("currentRentalsList");
  const currentEmpty = document.getElementById("currentRentalsEmpty");
  const historyBody = document.querySelector("#historyTable tbody");
  const historyEmpty = document.getElementById("historyEmpty");

  const now = new Date();

  const current = myRentals.filter((r) => r.status === "active");
  const past = myRentals.filter((r) => r.status !== "active");

  currentContainer.innerHTML = "";
  if (current.length) {
    currentEmpty.classList.add("hidden");
  } else {
    currentEmpty.classList.remove("hidden");
  }

  current.forEach((r) => {
    const gadget = gadgets.find((g) => g.id === r.gadgetId);
    const start = new Date(r.startDate);
    const end = new Date(start);
    end.setDate(start.getDate() + r.days);
    const overdue = now > end;

    const card = document.createElement("article");
    card.className = "gadget-card";
    card.innerHTML = `
      <div class="gadget-image" style="background-image:url('${gadget?.image || ""}')">
        <span class="gadget-badge">ACTIVE</span>
        <span class="gadget-status ${overdue ? "unavailable" : "available"}">
          ${overdue ? "Overdue" : "In progress"}
        </span>
      </div>
      <div class="gadget-title-row">
        <h3 class="gadget-title">${escapeHtml(gadget?.name || "Gadget")}</h3>
        <div class="gadget-price">₹${r.totalPrice}<span> total</span></div>
      </div>
      <p class="small-text" style="color:#9ca3af;margin:0 0 4px;">
        Start: ${start.toLocaleDateString()} · Due: ${end.toLocaleDateString()}
      </p>
      <div class="gadget-meta">
        <span>${r.quantity ?? 1} unit${r.quantity === 1 ? "" : "s"} · ${r.days} days · ${r.fulfillment === "delivery" ? "Delivery" : "Pickup"}</span>
        <span>Deposit ₹${r.depositAmount ?? 0} (held)</span>
      </div>
      <div class="gadget-actions">
        <button class="btn btn-outline btn-small" data-action="return" data-id="${r.id}">
          Return &amp; settle deposit
        </button>
      </div>
    `;
    currentContainer.appendChild(card);
  });

  historyBody.innerHTML = "";
  if (!past.length) {
    historyEmpty.classList.remove("hidden");
  } else {
    historyEmpty.classList.add("hidden");
  }

  past.forEach((r) => {
    const gadget = gadgets.find((g) => g.id === r.gadgetId);
    const start = new Date(r.startDate);
    const dep = r.depositAmount ?? 0;
    const depNote =
      r.depositRefundStatus === "refunded"
        ? "Full refund"
        : r.depositRefundStatus === "partial"
          ? `Partial (₹${r.depositRefundAmount ?? 0})`
          : r.depositRefundStatus === "forfeited"
            ? "Held / forfeited"
            : "—";
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(gadget?.name || "Gadget")}${r.quantity && r.quantity > 1 ? ` ×${r.quantity}` : ""}</td>
      <td>${start.toLocaleDateString()}</td>
      <td>${r.days}</td>
      <td>${r.totalPrice}</td>
      <td title="${r.depositRefundNote || ""}">₹${dep} · ${depNote}</td>
      <td>
        <span class="status-pill ${r.status === "returned" ? "returned" : "overdue"}">
          ${r.status === "returned" ? "Returned" : "Completed"}
        </span>
      </td>
    `;
    historyBody.appendChild(row);
  });
}

function openReturnModal(rentalId) {
  const rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const rental = rentals.find((r) => r.id === rentalId);
  if (!rental || rental.status !== "active") return;
  const gadget = gadgets.find((g) => g.id === rental.gadgetId);
  pendingReturnRentalId = rentalId;
  document.getElementById("returnModal").classList.remove("hidden");
  document.getElementById("returnModalGadgetName").textContent = gadget?.name || "Gadget";
  document.getElementById("returnConditionSelect").value = "good";
  document.getElementById("returnNotes").value = "";
  const dep = rental.depositAmount ?? 0;
  const preview = document.getElementById("returnDepositPreview");
  preview.innerHTML = `<strong>Deposit on this rental:</strong> ₹${dep} (currently held). Outcome depends on condition you select below.`;
}

function closeReturnModal() {
  pendingReturnRentalId = null;
  document.getElementById("returnModal").classList.add("hidden");
}

function confirmReturnRental() {
  const rentalId = pendingReturnRentalId;
  if (!rentalId) return;
  const rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const rental = rentals.find((r) => r.id === rentalId);
  if (!rental || rental.status !== "active") {
    closeReturnModal();
    return;
  }
  const condition = document.getElementById("returnConditionSelect").value;
  const notes = document.getElementById("returnNotes").value.trim();
  const gadget = gadgets.find((g) => g.id === rental.gadgetId);
  if (gadget) {
    gadget.quantity += 1;
  }
  const outcome = computeDepositOutcome(condition, rental.depositAmount ?? 0);
  rental.status = "returned";
  rental.returnDate = new Date().toISOString();
  rental.returnCondition = condition;
  rental.returnNotes = notes || null;
  rental.depositRefundStatus = outcome.depositRefundStatus;
  rental.depositRefundNote = outcome.depositRefundNote;
  if (outcome.depositRefundAmount !== undefined) rental.depositRefundAmount = outcome.depositRefundAmount;
  if (outcome.depositWithheldAmount !== undefined) rental.depositWithheldAmount = outcome.depositWithheldAmount;
  saveToStorage(STORAGE_KEYS.RENTALS, rentals);
  saveToStorage(STORAGE_KEYS.GADGETS, gadgets);
  closeReturnModal();
  showToast(outcome.depositRefundNote || "Return recorded.");
  renderFeatured();
  renderDashboard();
  renderCatalog();
  renderAdmin();
  renderVendor();
}

function handleReturnRental(rentalId) {
  openReturnModal(rentalId);
}

// Admin
function renderAdmin() {
  const user = getCurrentUser();
  const adminView = document.getElementById("adminView");
  const adminLinks = document.querySelectorAll(".nav-admin-only");
  const isAdmin = user?.role === "admin";

  adminLinks.forEach((el) => (el.style.display = isAdmin ? "inline-flex" : "none"));

  if (!isAdmin) {
    if (adminView.classList.contains("active-view")) {
      setView("homeView");
    }
    return;
  }

  populateAdminVendorSelect();

  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);

  const gadgetsBody = document.querySelector("#adminGadgetsTable tbody");
  const gadgetsEmpty = document.getElementById("adminGadgetsEmpty");
  const rentalsBody = document.querySelector("#adminRentalsTable tbody");
  const rentalsEmpty = document.getElementById("adminRentalsEmpty");

  gadgetsBody.innerHTML = "";
  if (!gadgets.length) {
    gadgetsEmpty.classList.remove("hidden");
  } else {
    gadgetsEmpty.classList.add("hidden");
  }

  gadgets.forEach((g) => {
    const dep = g.deposit != null ? g.deposit : defaultDepositForGadget(g.pricePerDay);
    const vLabel = getVendorLabel(g.vendorId, users);
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(g.name)}</td>
      <td>${escapeHtml(vLabel)}</td>
      <td>₹${g.pricePerDay}</td>
      <td>₹${dep}</td>
      <td>${g.quantity}</td>
      <td>
        <button class="btn btn-outline btn-small" data-action="edit-gadget" data-id="${g.id}">Edit</button>
        <button class="btn btn-ghost btn-small" data-action="delete-gadget" data-id="${g.id}">Delete</button>
      </td>
    `;
    gadgetsBody.appendChild(row);
  });

  rentalsBody.innerHTML = "";
  if (!rentals.length) {
    rentalsEmpty.classList.remove("hidden");
  } else {
    rentalsEmpty.classList.add("hidden");
  }

  rentals
    .slice()
    .reverse()
    .slice(0, 10)
    .forEach((r) => {
      const gadget = gadgets.find((g) => g.id === r.gadgetId);
      const user = users.find((u) => u.id === r.userId);
      const start = new Date(r.startDate);
      const row = document.createElement("tr");
      const ff = r.fulfillment === "delivery" ? "Delivery" : "Pickup";
      const depSt = r.depositRefundStatus || "held";
      row.innerHTML = `
        <td>${escapeHtml(user?.name || user?.email || "User")}</td>
        <td>${escapeHtml(gadget?.name || "Gadget")}</td>
        <td>${start.toLocaleDateString()}</td>
        <td>${r.days}</td>
        <td>${ff}</td>
        <td title="${r.depositRefundNote || ""}">₹${r.depositAmount ?? 0} (${depSt})</td>
        <td>
          <span class="status-pill ${
            r.status === "active" ? "active" : r.status === "returned" ? "returned" : "overdue"
          }">
            ${r.status.charAt(0).toUpperCase() + r.status.slice(1)}
          </span>
        </td>
      `;
      rentalsBody.appendChild(row);
    });
}

function renderVendor() {
  const user = getCurrentUser();
  const vendorView = document.getElementById("vendorView");
  const vendorLinks = document.querySelectorAll(".nav-vendor-only");
  const isVendor = user?.role === "vendor";

  vendorLinks.forEach((el) => (el.style.display = isVendor ? "inline-flex" : "none"));

  if (!isVendor) {
    if (vendorView?.classList.contains("active-view")) {
      setView("homeView");
    }
    return;
  }

  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []).filter((g) => g.vendorId === user.id);
  const tbody = document.querySelector("#vendorGadgetsTable tbody");
  const empty = document.getElementById("vendorGadgetsEmpty");
  tbody.innerHTML = "";

  if (!gadgets.length) {
    empty.classList.remove("hidden");
  } else {
    empty.classList.add("hidden");
  }

  gadgets.forEach((g) => {
    const dep = g.deposit != null ? g.deposit : defaultDepositForGadget(g.pricePerDay);
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(g.name)}</td>
      <td>₹${g.pricePerDay}</td>
      <td>₹${dep}</td>
      <td>${g.quantity}</td>
      <td>
        <button type="button" class="btn btn-outline btn-small" data-action="vendor-edit-gadget" data-id="${g.id}">Edit</button>
        <button type="button" class="btn btn-ghost btn-small" data-action="vendor-delete-gadget" data-id="${g.id}">Delete</button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

function fillGadgetForm(id) {
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const gadget = gadgets.find((g) => g.id === id);
  if (!gadget) return;
  populateAdminVendorSelect();
  document.getElementById("gadgetFormTitle").textContent = "Edit gadget";
  document.getElementById("gadgetId").value = gadget.id;
  document.getElementById("gadgetName").value = gadget.name;
  document.getElementById("gadgetCategory").value = gadget.category;
  document.getElementById("gadgetPrice").value = gadget.pricePerDay;
  document.getElementById("gadgetQuantity").value = gadget.quantity;
  document.getElementById("gadgetDeposit").value =
    gadget.deposit != null ? gadget.deposit : defaultDepositForGadget(gadget.pricePerDay);
  document.getElementById("gadgetFulfillmentDelivery").checked = gadget.fulfillmentDelivery !== false;
  document.getElementById("gadgetFulfillmentPickup").checked = gadget.fulfillmentPickup !== false;
  document.getElementById("gadgetVendorId").value = gadget.vendorId || "";
  document.getElementById("gadgetImage").value = gadget.image || "";
  document.getElementById("gadgetDescription").value = gadget.description || "";
  document.getElementById("gadgetSpecs").value = (gadget.specs || []).join(", ");
}

function resetGadgetForm() {
  document.getElementById("gadgetFormTitle").textContent = "Add / edit gadget";
  document.getElementById("gadgetForm").reset();
  document.getElementById("gadgetId").value = "";
}

function deleteGadget(id) {
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  const hasActiveRental = rentals.some((r) => r.gadgetId === id && r.status === "active");
  if (hasActiveRental) {
    showToast("Cannot delete a gadget with active rentals.", "error");
    return;
  }
  const updated = gadgets.filter((g) => g.id !== id);
  saveToStorage(STORAGE_KEYS.GADGETS, updated);
  showToast("Gadget removed from inventory.");
  renderFeatured();
  renderCatalog();
  renderAdmin();
  renderVendor();
}

function fillVendorGadgetForm(id) {
  const user = getCurrentUser();
  if (user?.role !== "vendor") return;
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const gadget = gadgets.find((g) => g.id === id && g.vendorId === user.id);
  if (!gadget) return;
  document.getElementById("vendorFormTitle").textContent = "Edit listing";
  document.getElementById("vendorGadgetId").value = gadget.id;
  document.getElementById("vGadgetName").value = gadget.name;
  document.getElementById("vGadgetCategory").value = gadget.category;
  document.getElementById("vGadgetPrice").value = gadget.pricePerDay;
  document.getElementById("vGadgetQuantity").value = gadget.quantity;
  document.getElementById("vGadgetDeposit").value =
    gadget.deposit != null ? gadget.deposit : defaultDepositForGadget(gadget.pricePerDay);
  document.getElementById("vGadgetDelivery").checked = gadget.fulfillmentDelivery !== false;
  document.getElementById("vGadgetPickup").checked = gadget.fulfillmentPickup !== false;
  document.getElementById("vGadgetImage").value = gadget.image || "";
  document.getElementById("vGadgetDescription").value = gadget.description || "";
  document.getElementById("vGadgetSpecs").value = (gadget.specs || []).join(", ");
}

function resetVendorGadgetForm() {
  document.getElementById("vendorFormTitle").textContent = "Add a listing";
  document.getElementById("vendorGadgetForm").reset();
  document.getElementById("vendorGadgetId").value = "";
  document.getElementById("vGadgetDelivery").checked = true;
  document.getElementById("vGadgetPickup").checked = true;
}

function deleteVendorGadget(id) {
  const user = getCurrentUser();
  if (user?.role !== "vendor") return;
  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);
  const g = gadgets.find((x) => x.id === id && x.vendorId === user.id);
  if (!g) return;
  const rentals = loadFromStorage(STORAGE_KEYS.RENTALS, []);
  if (rentals.some((r) => r.gadgetId === id && r.status === "active")) {
    showToast("Cannot delete while rented out.", "error");
    return;
  }
  saveToStorage(
    STORAGE_KEYS.GADGETS,
    gadgets.filter((x) => x.id !== id)
  );
  showToast("Listing removed.");
  renderFeatured();
  renderCatalog();
  renderVendor();
}

function handleVendorGadgetFormSubmit(e) {
  e.preventDefault();
  const user = getCurrentUser();
  if (user?.role !== "vendor") return;

  const id = document.getElementById("vendorGadgetId").value;
  const name = document.getElementById("vGadgetName").value.trim();
  const category = document.getElementById("vGadgetCategory").value;
  const price = parseFloat(document.getElementById("vGadgetPrice").value);
  const quantity = parseInt(document.getElementById("vGadgetQuantity").value, 10);
  const deposit = parseInt(document.getElementById("vGadgetDeposit").value, 10);
  const image = document.getElementById("vGadgetImage").value.trim();
  const description = document.getElementById("vGadgetDescription").value.trim();
  const specsRaw = document.getElementById("vGadgetSpecs").value.trim();
  const specs = specsRaw ? specsRaw.split(",").map((s) => s.trim()) : [];
  const fulfillmentDelivery = document.getElementById("vGadgetDelivery").checked;
  const fulfillmentPickup = document.getElementById("vGadgetPickup").checked;

  if (!fulfillmentDelivery && !fulfillmentPickup) {
    showToast("Choose at least one: delivery or pickup.", "error");
    return;
  }
  if (!name || !category || !Number.isFinite(price) || price <= 0 || !Number.isInteger(quantity) || quantity < 0) {
    showToast("Please fill all listing fields with valid values.", "error");
    return;
  }
  if (!Number.isFinite(deposit) || deposit < 0) {
    showToast("Enter a valid deposit amount.", "error");
    return;
  }

  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);

  if (id) {
    const existing = gadgets.find((g) => g.id === id && g.vendorId === user.id);
    if (!existing) return;
    Object.assign(existing, {
      name,
      category,
      pricePerDay: price,
      quantity,
      deposit,
      fulfillmentDelivery,
      fulfillmentPickup,
      image,
      description,
      specs,
    });
    showToast("Listing updated.");
  } else {
    gadgets.push({
      id: uid(),
      vendorId: user.id,
      name,
      category,
      pricePerDay: price,
      quantity,
      deposit,
      fulfillmentDelivery,
      fulfillmentPickup,
      image,
      description,
      specs,
    });
    showToast("Listing published.");
  }

  saveToStorage(STORAGE_KEYS.GADGETS, gadgets);
  resetVendorGadgetForm();
  renderFeatured();
  renderCatalog();
  renderVendor();
}

// Auth handlers
function handleRegister(e) {
  e.preventDefault();
  const name = document.getElementById("registerName").value.trim();
  const email = document.getElementById("registerEmail").value.trim().toLowerCase();
  const password = document.getElementById("registerPassword").value.trim();

  if (!name || !email || !password || password.length < 6) {
    authError.textContent = "Please fill all fields and use a password with at least 6 characters.";
    authError.classList.remove("hidden");
    authSuccess.classList.add("hidden");
    return;
  }

  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  if (users.some((u) => u.email === email)) {
    authError.textContent = "An account with this email already exists.";
    authError.classList.remove("hidden");
    authSuccess.classList.add("hidden");
    return;
  }

  const role = document.getElementById("registerRole").value === "vendor" ? "vendor" : "user";
  const businessName = document.getElementById("registerBusinessName").value.trim();
  if (role === "vendor" && !businessName) {
    authError.textContent = "Please enter your business or shop name for a vendor account.";
    authError.classList.remove("hidden");
    authSuccess.classList.add("hidden");
    return;
  }

  const newUser = {
    id: uid(),
    name,
    email,
    password,
    role,
    businessName: role === "vendor" ? businessName : undefined,
  };
  users.push(newUser);
  saveToStorage(STORAGE_KEYS.USERS, users);
  authError.classList.add("hidden");
  authSuccess.textContent = "Account created successfully. You can now log in.";
  authSuccess.classList.remove("hidden");
  switchAuthTab("login");
}

function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value.trim();
  const users = loadFromStorage(STORAGE_KEYS.USERS, []);
  const user = users.find((u) => u.email === email && u.password === password);
  if (!user) {
    authError.textContent = "Invalid email or password.";
    authError.classList.remove("hidden");
    authSuccess.classList.add("hidden");
    return;
  }
  setCurrentUser({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    businessName: user.businessName,
  });
  authError.classList.add("hidden");
  authSuccess.textContent = "Logged in successfully.";
  authSuccess.classList.remove("hidden");
  updateAuthUI();
  closeAuthModal();
  showToast(`Welcome back, ${user.name || "user"}!`);
  renderFeatured();
  renderCatalog();
  renderDashboard();
  renderAdmin();
  renderVendor();
}

function handleLogout() {
  clearSession();
  updateAuthUI();
  renderAdmin();
  renderVendor();
  setView("homeView");
  showToast("You have been logged out.");
}

function updateAuthUI() {
  const user = getCurrentUser();
  const loginBtn = document.getElementById("loginBtn");
  const registerBtn = document.getElementById("registerBtn");
  const userMenu = document.getElementById("userMenu");
  const userGreeting = document.getElementById("userGreeting");
  const authRequiredLinks = document.querySelectorAll(".nav-auth-required");
  const vendorLinks = document.querySelectorAll(".nav-vendor-only");

  if (user) {
    loginBtn.classList.add("hidden");
    registerBtn.classList.add("hidden");
    userMenu.classList.remove("hidden");
    const label =
      user.role === "vendor" && user.businessName ? `${user.businessName} · ${user.name}` : user.name || user.email;
    userGreeting.textContent = label;
    authRequiredLinks.forEach((a) => (a.style.display = "inline-flex"));
    vendorLinks.forEach((a) => (a.style.display = user.role === "vendor" ? "inline-flex" : "none"));
  } else {
    loginBtn.classList.remove("hidden");
    registerBtn.classList.remove("hidden");
    userMenu.classList.add("hidden");
    authRequiredLinks.forEach((a) => (a.style.display = "none"));
    vendorLinks.forEach((a) => (a.style.display = "none"));
  }
}

// Gadget form submit
function handleGadgetFormSubmit(e) {
  e.preventDefault();
  const id = document.getElementById("gadgetId").value;
  const name = document.getElementById("gadgetName").value.trim();
  const category = document.getElementById("gadgetCategory").value;
  const price = parseFloat(document.getElementById("gadgetPrice").value);
  const quantity = parseInt(document.getElementById("gadgetQuantity").value, 10);
  const deposit = parseInt(document.getElementById("gadgetDeposit").value, 10);
  const fulfillmentDelivery = document.getElementById("gadgetFulfillmentDelivery").checked;
  const fulfillmentPickup = document.getElementById("gadgetFulfillmentPickup").checked;
  const vendorIdRaw = document.getElementById("gadgetVendorId").value;
  const vendorId = vendorIdRaw || null;
  const image = document.getElementById("gadgetImage").value.trim();
  const description = document.getElementById("gadgetDescription").value.trim();
  const specsRaw = document.getElementById("gadgetSpecs").value.trim();
  const specs = specsRaw ? specsRaw.split(",").map((s) => s.trim()) : [];

  if (!fulfillmentDelivery && !fulfillmentPickup) {
    showToast("Select at least one fulfillment option: delivery or pickup.", "error");
    return;
  }
  if (!name || !category || !Number.isFinite(price) || price <= 0 || !Number.isInteger(quantity) || quantity < 0) {
    showToast("Please fill all gadget fields with valid values.", "error");
    return;
  }
  if (!Number.isFinite(deposit) || deposit < 0) {
    showToast("Enter a valid security deposit.", "error");
    return;
  }

  const gadgets = loadFromStorage(STORAGE_KEYS.GADGETS, []);

  if (id) {
    const existing = gadgets.find((g) => g.id === id);
    if (!existing) return;
    existing.name = name;
    existing.category = category;
    existing.pricePerDay = price;
    existing.quantity = quantity;
    existing.deposit = deposit;
    existing.fulfillmentDelivery = fulfillmentDelivery;
    existing.fulfillmentPickup = fulfillmentPickup;
    existing.vendorId = vendorId;
    existing.image = image;
    existing.description = description;
    existing.specs = specs;
    showToast("Gadget updated.");
  } else {
    gadgets.push({
      id: uid(),
      name,
      category,
      pricePerDay: price,
      quantity,
      deposit,
      fulfillmentDelivery,
      fulfillmentPickup,
      vendorId,
      image,
      description,
      specs,
    });
    showToast("New gadget added to inventory.");
  }

  saveToStorage(STORAGE_KEYS.GADGETS, gadgets);
  resetGadgetForm();
  renderFeatured();
  renderCatalog();
  renderAdmin();
  renderVendor();
}

// Navigation and events
function setupNavigation() {
  const navLinks = document.getElementById("navLinks");
  const navToggle = document.getElementById("navToggle");

  navLinks.addEventListener("click", (e) => {
    const link = e.target.closest(".nav-link");
    if (!link) return;
    e.preventDefault();
    const viewId = link.getAttribute("data-view");
    if (viewId === "catalogView" || viewId === "dashboardView" || viewId === "vendorView") {
      if (!requireAuth()) return;
    }
    if (viewId === "vendorView" && getCurrentUser()?.role !== "vendor") {
      showToast("Vendor hub is for vendor accounts only.", "error");
      return;
    }
    if (viewId === "adminView" && getCurrentUser()?.role !== "admin") {
      showToast("Admin access only.", "error");
      return;
    }
    setView(viewId);
    if (viewId === "catalogView") renderCatalog();
    if (viewId === "dashboardView") renderDashboard();
    if (viewId === "adminView") renderAdmin();
    if (viewId === "vendorView") renderVendor();
    navLinks.classList.remove("open");
  });

  navToggle.addEventListener("click", () => {
    navLinks.classList.toggle("open");
  });

  document.querySelectorAll("[data-scroll-to]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-scroll-to");
      const section = document.getElementById(id);
      if (section) section.scrollIntoView({ behavior: "smooth" });
    });
  });

  document.querySelectorAll("[data-open-auth]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-open-auth");
      openAuthModal(tab);
    });
  });

  document.getElementById("loginBtn").addEventListener("click", () => openAuthModal("login"));
  document.getElementById("registerBtn").addEventListener("click", () => openAuthModal("register"));
  document.getElementById("logoutBtn").addEventListener("click", handleLogout);

  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", closeAuthModal);
  });

  document.querySelectorAll(".modal-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-auth-tab");
      switchAuthTab(tab);
      authError.classList.add("hidden");
      authSuccess.classList.add("hidden");
    });
  });

  document.getElementById("loginForm").addEventListener("submit", handleLogin);
  document.getElementById("registerForm").addEventListener("submit", handleRegister);
  document.getElementById("filterCategory").addEventListener("change", renderCatalog);
  document.getElementById("filterAvailability").addEventListener("change", renderCatalog);

  document.querySelectorAll("#gadgetDetailView .back-link").forEach((btn) => {
    btn.addEventListener("click", () => {
      setView("catalogView");
      renderCatalog();
    });
  });

  document.querySelectorAll("#dashboardView .tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const id = tab.getAttribute("data-tab");
      document.querySelectorAll("#dashboardView .tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll("#dashboardView .tab-panel").forEach((p) => p.classList.remove("active-panel"));
      tab.classList.add("active");
      const panel = document.getElementById(id);
      if (panel) panel.classList.add("active-panel");
    });
  });

  document.getElementById("gadgetForm").addEventListener("submit", handleGadgetFormSubmit);
  document.getElementById("gadgetFormReset").addEventListener("click", resetGadgetForm);

  const registerRole = document.getElementById("registerRole");
  const registerBusinessGroup = document.getElementById("registerBusinessGroup");
  function syncRegisterBusinessVisibility() {
    if (!registerRole || !registerBusinessGroup) return;
    const isVendor = registerRole.value === "vendor";
    registerBusinessGroup.classList.toggle("hidden", !isVendor);
    document.getElementById("registerBusinessName").required = isVendor;
  }
  registerRole?.addEventListener("change", syncRegisterBusinessVisibility);
  syncRegisterBusinessVisibility();

  document.getElementById("vendorGadgetForm")?.addEventListener("submit", handleVendorGadgetFormSubmit);
  document.getElementById("vendorGadgetFormReset")?.addEventListener("click", resetVendorGadgetForm);

  document.getElementById("returnConfirmBtn")?.addEventListener("click", confirmReturnRental);
  document.getElementById("returnCancelBtn")?.addEventListener("click", closeReturnModal);
  document.getElementById("returnModalBackdrop")?.addEventListener("click", closeReturnModal);

  document.querySelectorAll("[data-close-terms]").forEach((el) => {
    el.addEventListener("click", closeTermsModal);
  });
  document.querySelectorAll("[data-close-receipt]").forEach((el) => {
    el.addEventListener("click", () => {
      closeReceiptModal();
      activateDashboardTab("currentRentals");
      setView("dashboardView");
      renderDashboard();
    });
  });
  document.getElementById("footerTermsBtn")?.addEventListener("click", openTermsModal);
  document.getElementById("receiptPrintBtn")?.addEventListener("click", () => {
    window.print();
  });

  window.addEventListener("storage", (e) => {
    const watched = [STORAGE_KEYS.USERS, STORAGE_KEYS.GADGETS, STORAGE_KEYS.RENTALS, STORAGE_KEYS.SESSION];
    if (e.key && !watched.includes(e.key)) return;
    syncSessionWithUsers();
    updateAuthUI();
    renderFeatured();
    renderCatalog();
    renderDashboard();
    renderAdmin();
    renderVendor();
  });

  // Global handler for gadget cards (featured + catalog)
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");
    const id = btn.getAttribute("data-id");
    if (!id) return;

    if (action === "rent") {
      handleQuickRent(id);
    } else if (action === "details") {
      handleViewDetails(id);
    } else if (action === "return") {
      handleReturnRental(id);
    } else if (action === "edit-gadget") {
      if (getCurrentUser()?.role !== "admin") return;
      fillGadgetForm(id);
    } else if (action === "delete-gadget") {
      if (getCurrentUser()?.role !== "admin") return;
      deleteGadget(id);
    } else if (action === "vendor-edit-gadget") {
      fillVendorGadgetForm(id);
    } else if (action === "vendor-delete-gadget") {
      deleteVendorGadget(id);
    }
  });
}

// Init
document.addEventListener("DOMContentLoaded", () => {
  seedDemoData();
  migrateStoredData();
  syncSessionWithUsers();
  document.getElementById("year").textContent = new Date().getFullYear();
  setupNavigation();
  updateAuthUI();
  renderFeatured();
  renderCatalog();
  renderAdmin();
  renderVendor();
  renderDashboard();
});

