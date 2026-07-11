// =========================================================
// TODO: after you deploy the backend (see README), replace
// this with your real API URL, e.g. "https://your-app.onrender.com"
// =========================================================
const API_BASE_URL = "http://localhost:5000";

let token = localStorage.getItem("token");
let currentUser = null;
let allCategories = [];
let cartState = { items: [], total: 0 };

// ---------------------------------------------------------
// API helper
// ---------------------------------------------------------
async function api(path, options = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function money(n) {
  return `$${Number(n).toFixed(2)}`;
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, 3000);
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---------------------------------------------------------
// View switching
// ---------------------------------------------------------
function switchView(name) {
  document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
  document.querySelectorAll(".nav__link").forEach((b) => b.classList.remove("is-active"));

  if (name === "orders" && !token) {
    openModal("authModal");
    return;
  }

  document.getElementById(`view${capitalize(name)}`).hidden = false;
  const navBtn = document.querySelector(`.nav__link[data-view="${name}"]`);
  if (navBtn) navBtn.classList.add("is-active");

  if (name === "shop") loadProducts();
  if (name === "orders") loadMyOrders();
  if (name === "admin") {
    loadAdminProducts();
    loadAdminOrders();
  }
}
function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

document.querySelectorAll(".nav__link").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});
document.getElementById("logoBtn").addEventListener("click", () => switchView("shop"));

// ---------------------------------------------------------
// Modals
// ---------------------------------------------------------
function openModal(id) {
  document.getElementById("modalBackdrop").hidden = false;
  document.getElementById(id).hidden = false;
}
function closeAllModals() {
  document.getElementById("modalBackdrop").hidden = true;
  document.querySelectorAll(".modal").forEach((m) => (m.hidden = true));
}
document.getElementById("modalBackdrop").addEventListener("click", closeAllModals);
document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.addEventListener("click", closeAllModals);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeAllModals(); closeCart(); }
});

// ---------------------------------------------------------
// Auth
// ---------------------------------------------------------
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const authTitle = document.getElementById("authTitle");
const accountBtn = document.getElementById("accountBtn");

document.getElementById("switchToRegister").addEventListener("click", () => {
  loginForm.hidden = true; registerForm.hidden = false;
  authTitle.textContent = "Create your account";
  document.getElementById("switchToRegisterWrap").hidden = true;
  document.getElementById("switchToLoginWrap").hidden = false;
});
document.getElementById("switchToLogin").addEventListener("click", () => {
  registerForm.hidden = true; loginForm.hidden = false;
  authTitle.textContent = "Log in";
  document.getElementById("switchToLoginWrap").hidden = true;
  document.getElementById("switchToRegisterWrap").hidden = false;
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("loginStatus");
  status.textContent = ""; status.className = "form__status";
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: document.getElementById("loginEmail").value.trim(),
        password: document.getElementById("loginPassword").value,
      }),
    });
    onAuthSuccess(data);
  } catch (err) {
    status.textContent = err.message;
    status.className = "form__status form__status--err";
  }
});

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("registerStatus");
  status.textContent = ""; status.className = "form__status";
  try {
    const data = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("registerName").value.trim(),
        email: document.getElementById("registerEmail").value.trim(),
        password: document.getElementById("registerPassword").value,
      }),
    });
    onAuthSuccess(data);
  } catch (err) {
    status.textContent = err.message;
    status.className = "form__status form__status--err";
  }
});

function onAuthSuccess(data) {
  token = data.token;
  currentUser = data.user;
  localStorage.setItem("token", token);
  closeAllModals();
  updateAccountUI();
  loadCart();
  showToast(`Welcome, ${currentUser.name}`);
}

function updateAccountUI() {
  if (currentUser) {
    accountBtn.textContent = `Log out (${currentUser.name.split(" ")[0]})`;
    document.getElementById("adminNavLink").hidden = currentUser.role !== "admin";
  } else {
    accountBtn.textContent = "Log in";
    document.getElementById("adminNavLink").hidden = true;
  }
}

accountBtn.addEventListener("click", () => {
  if (currentUser) {
    localStorage.removeItem("token");
    token = null;
    currentUser = null;
    cartState = { items: [], total: 0 };
    updateAccountUI();
    updateCartBadge();
    switchView("shop");
    showToast("Logged out");
  } else {
    document.getElementById("authTitle").textContent = "Log in";
    loginForm.hidden = false;
    registerForm.hidden = true;
    document.getElementById("switchToRegisterWrap").hidden = false;
    document.getElementById("switchToLoginWrap").hidden = true;
    openModal("authModal");
  }
});

// ---------------------------------------------------------
// Shop / products
// ---------------------------------------------------------
const searchInput = document.getElementById("searchInput");
const categoryFilter = document.getElementById("categoryFilter");

async function loadProducts() {
  const grid = document.getElementById("productsGrid");
  const params = new URLSearchParams();
  if (searchInput.value.trim()) params.set("q", searchInput.value.trim());
  if (categoryFilter.value !== "all") params.set("category", categoryFilter.value);

  try {
    const products = await api(`/api/products?${params.toString()}`);

    if (!allCategories.length) {
      allCategories = [...new Set(products.map((p) => p.category))].sort();
      allCategories.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c; opt.textContent = capitalize(c);
        categoryFilter.appendChild(opt);
      });
    }

    if (!products.length) {
      grid.innerHTML = `<p class="empty-note">No products match your search.</p>`;
      return;
    }
    grid.innerHTML = products.map(renderProductCard).join("");
    grid.querySelectorAll(".product-card").forEach((card) => {
      card.querySelector("[data-add-to-cart]").addEventListener("click", () => {
        const qtyInput = card.querySelector(".qty-input");
        const qty = Math.max(1, parseInt(qtyInput.value || "1", 10));
        addToCart(card.dataset.id, qty);
      });
    });
    requestAnimationFrame(() => {
      grid.querySelectorAll(".product-card").forEach((c) => c.classList.add("is-visible"));
    });
  } catch (err) {
    grid.innerHTML = `<p class="error-note">Couldn't reach the API yet. Once your backend is deployed, products will show up here.</p>`;
  }
}

function renderProductCard(p) {
  const stockBadge =
    p.stock === 0
      ? `<span class="stock-badge stock-badge--out">Out of stock</span>`
      : p.stock <= 5
      ? `<span class="stock-badge stock-badge--low">Only ${p.stock} left</span>`
      : `<span class="stock-badge">${p.stock} in stock</span>`;

  return `
    <article class="product-card" data-id="${p.id}">
      ${p.image_url ? `<img class="product-card__image" src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />` : ""}
      <div class="product-card__body">
        <p class="product-card__category">${escapeHtml(p.category)}</p>
        <h3 class="product-card__name">${escapeHtml(p.name)}</h3>
        <p class="product-card__desc">${escapeHtml(p.description)}</p>
        <div class="product-card__footer">
          <span class="price-tag">${money(p.price)}</span>
          ${stockBadge}
        </div>
        ${
          p.stock > 0
            ? `<div class="product-card__footer">
                <input type="number" class="qty-input" value="1" min="1" max="${p.stock}" style="width:52px;padding:6px;border:1px solid var(--line);border-radius:6px;font-family:var(--font-mono)" aria-label="Quantity" />
                <button class="btn btn--primary btn--sm" data-add-to-cart type="button">Add to cart</button>
              </div>`
            : ""
        }
      </div>
    </article>`;
}

searchInput.addEventListener("input", debounce(loadProducts, 350));
categoryFilter.addEventListener("change", loadProducts);

// ---------------------------------------------------------
// Cart
// ---------------------------------------------------------
async function addToCart(productId, quantity) {
  if (!token) {
    showToast("Log in to add items to your cart");
    openModal("authModal");
    return;
  }
  try {
    cartState = await api("/api/cart/items", {
      method: "POST",
      body: JSON.stringify({ product_id: productId, quantity }),
    });
    updateCartBadge();
    showToast("Added to cart");
  } catch (err) {
    showToast("Couldn't add to cart: " + err.message);
  }
}

async function loadCart() {
  if (!token) return;
  try {
    cartState = await api("/api/cart");
    updateCartBadge();
    if (!document.getElementById("cartDrawer").hidden) renderCartDrawer();
  } catch (err) {
    // silent — cart badge just stays at last known state
  }
}

function updateCartBadge() {
  const badge = document.getElementById("cartBadge");
  const count = cartState.items.reduce((sum, i) => sum + i.quantity, 0);
  badge.textContent = count;
  badge.hidden = count === 0;
}

function renderCartDrawer() {
  const container = document.getElementById("cartItems");
  if (!cartState.items.length) {
    container.innerHTML = `<p class="empty-note">Your cart is empty.</p>`;
  } else {
    container.innerHTML = cartState.items
      .map(
        (item) => `
      <div class="cart-item" data-id="${item.product_id}">
        ${item.image_url ? `<img class="cart-item__image" src="${escapeHtml(item.image_url)}" alt="" />` : ""}
        <div class="cart-item__info">
          <p class="cart-item__name">${escapeHtml(item.name)}</p>
          <span class="price-tag">${money(item.price)}</span>
          <div class="cart-item__controls">
            <input type="number" class="cart-qty-input" value="${item.quantity}" min="1" max="${item.stock}" aria-label="Quantity for ${escapeHtml(item.name)}" />
            <button type="button" class="cart-item__remove" data-remove>Remove</button>
          </div>
        </div>
        <span class="cart-item__linetotal">${money(item.line_total)}</span>
      </div>`
      )
      .join("");

    container.querySelectorAll(".cart-item").forEach((el) => {
      const productId = el.dataset.id;
      el.querySelector(".cart-qty-input").addEventListener("change", (e) => {
        const qty = Math.max(1, parseInt(e.target.value || "1", 10));
        updateCartItem(productId, qty);
      });
      el.querySelector("[data-remove]").addEventListener("click", () => removeCartItem(productId));
    });
  }
  document.getElementById("cartSubtotal").textContent = money(cartState.total);
}

async function updateCartItem(productId, quantity) {
  try {
    cartState = await api("/api/cart/items", {
      method: "POST",
      body: JSON.stringify({ product_id: productId, quantity }),
    });
    renderCartDrawer();
    updateCartBadge();
  } catch (err) {
    showToast("Couldn't update quantity: " + err.message);
    renderCartDrawer();
  }
}

async function removeCartItem(productId) {
  try {
    cartState = await api(`/api/cart/items/${productId}`, { method: "DELETE" });
    renderCartDrawer();
    updateCartBadge();
  } catch (err) {
    showToast("Couldn't remove item: " + err.message);
  }
}

function openCart() {
  if (!token) {
    showToast("Log in to view your cart");
    openModal("authModal");
    return;
  }
  document.getElementById("cartOverlay").hidden = false;
  document.getElementById("cartDrawer").hidden = false;
  loadCart().then(renderCartDrawer);
}
function closeCart() {
  document.getElementById("cartOverlay").hidden = true;
  document.getElementById("cartDrawer").hidden = true;
}
document.getElementById("cartBtn").addEventListener("click", openCart);
document.getElementById("closeCartBtn").addEventListener("click", closeCart);
document.getElementById("cartOverlay").addEventListener("click", closeCart);

// ---------------------------------------------------------
// Checkout
// ---------------------------------------------------------
document.getElementById("checkoutBtn").addEventListener("click", () => {
  if (!cartState.items.length) {
    showToast("Your cart is empty");
    return;
  }
  closeCart();
  openModal("checkoutModal");
});

document.getElementById("checkoutForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("checkoutStatus");
  const submitBtn = document.getElementById("placeOrderBtn");
  status.textContent = ""; status.className = "form__status";
  submitBtn.disabled = true;
  submitBtn.textContent = "Placing order…";

  try {
    const order = await api("/api/orders/checkout", {
      method: "POST",
      body: JSON.stringify({
        shipping: {
          name: document.getElementById("shipName").value.trim(),
          address: document.getElementById("shipAddress").value.trim(),
          city: document.getElementById("shipCity").value.trim(),
          zip: document.getElementById("shipZip").value.trim(),
        },
      }),
    });
    cartState = { items: [], total: 0 };
    updateCartBadge();
    closeAllModals();
    renderReceipt(order);
    openModal("confirmationModal");
    document.getElementById("checkoutForm").reset();
  } catch (err) {
    status.textContent = err.message;
    status.className = "form__status form__status--err";
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Place order";
  }
});

function renderReceipt(order) {
  const el = document.getElementById("receiptContent");
  el.innerHTML = `
    <div class="receipt__row"><span>Order</span><span>#${order.id.slice(-8)}</span></div>
    <div class="receipt__row"><span>Status</span><span>${order.status}</span></div>
    <div class="receipt__divider"></div>
    ${order.items
      .map(
        (i) => `<div class="receipt__row"><span>${escapeHtml(i.name)} × ${i.quantity}</span><span>${money(i.line_total)}</span></div>`
      )
      .join("")}
    <div class="receipt__divider"></div>
    <div class="receipt__row receipt__total"><span>Total</span><span>${money(order.total)}</span></div>
  `;
}

// ---------------------------------------------------------
// My orders
// ---------------------------------------------------------
async function loadMyOrders() {
  const container = document.getElementById("ordersList");
  try {
    const orders = await api("/api/orders");
    if (!orders.length) {
      container.innerHTML = `<p class="empty-note">You haven't placed any orders yet.</p>`;
      return;
    }
    container.innerHTML = orders.map((o) => renderOrderCard(o, false)).join("");
  } catch (err) {
    container.innerHTML = `<p class="error-note">Couldn't load your orders: ${escapeHtml(err.message)}</p>`;
  }
}

function renderOrderCard(order, isAdmin) {
  const date = new Date(order.created_at).toLocaleDateString(undefined, {
    year: "numeric", month: "short", day: "numeric",
  });
  return `
    <div class="order-card" data-id="${order.id}">
      <div class="order-card__header">
        <div>
          <p class="order-card__id">#${order.id.slice(-8)} · ${date}</p>
          ${isAdmin && order.customer ? `<p class="order-card__customer">${escapeHtml(order.customer.name)} — ${escapeHtml(order.customer.email)}</p>` : ""}
        </div>
        ${
          isAdmin
            ? `<select class="order-card__status-select" data-order-status>
                ${["pending", "processing", "shipped", "delivered", "cancelled"]
                  .map((s) => `<option value="${s}" ${s === order.status ? "selected" : ""}>${capitalize(s)}</option>`)
                  .join("")}
              </select>`
            : `<span class="status-badge status-badge--${order.status}">${order.status}</span>`
        }
      </div>
      <div class="order-card__items">
        ${order.items
          .map((i) => `<div class="order-card__item-row"><span>${escapeHtml(i.name)} × ${i.quantity}</span><span>${money(i.line_total)}</span></div>`)
          .join("")}
      </div>
      <div class="order-card__footer">
        <span>Shipping to ${escapeHtml(order.shipping.city || "")}</span>
        <span class="price-tag">${money(order.total)}</span>
      </div>
    </div>`;
}

// ---------------------------------------------------------
// Admin — tabs
// ---------------------------------------------------------
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("is-active"));
    btn.classList.add("is-active");
    const tab = btn.dataset.adminTab;
    document.getElementById("adminProductsPanel").hidden = tab !== "products";
    document.getElementById("adminOrdersPanel").hidden = tab !== "orders";
  });
});

// ---------------------------------------------------------
// Admin — products
// ---------------------------------------------------------
const productForm = document.getElementById("productForm");
const productFormTitle = document.getElementById("productFormTitle");
const productFormSubmit = document.getElementById("productFormSubmit");

async function loadAdminProducts() {
  const container = document.getElementById("adminProductsList");
  try {
    const products = await api("/api/products");
    if (!products.length) {
      container.innerHTML = `<p class="empty-note">No products yet — add your first one.</p>`;
      return;
    }
    container.innerHTML = products
      .map(
        (p) => `
      <div class="admin-row" data-id="${p.id}">
        ${p.image_url ? `<img class="admin-row__image" src="${escapeHtml(p.image_url)}" alt="" />` : ""}
        <div class="admin-row__info">
          <p class="admin-row__name">${escapeHtml(p.name)}</p>
          <p class="admin-row__meta">${money(p.price)} · ${p.stock} in stock · ${escapeHtml(p.category)}</p>
        </div>
        <div class="admin-row__actions">
          <button type="button" data-edit>Edit</button>
          <button type="button" data-delete>Delete</button>
        </div>
      </div>`
      )
      .join("");

    container.querySelectorAll(".admin-row").forEach((row) => {
      const id = row.dataset.id;
      const product = products.find((p) => p.id === id);
      row.querySelector("[data-edit]").addEventListener("click", () => openProductForm(product));
      row.querySelector("[data-delete]").addEventListener("click", () => deleteProduct(id));
    });
  } catch (err) {
    container.innerHTML = `<p class="error-note">Couldn't load products: ${escapeHtml(err.message)}</p>`;
  }
}

function openProductForm(product) {
  productForm.reset();
  if (product) {
    productFormTitle.textContent = "Edit product";
    productFormSubmit.textContent = "Save changes";
    document.getElementById("productId").value = product.id;
    document.getElementById("productName").value = product.name;
    document.getElementById("productDescription").value = product.description;
    document.getElementById("productPrice").value = product.price;
    document.getElementById("productStock").value = product.stock;
    document.getElementById("productCategory").value = product.category;
    document.getElementById("productImageUrl").value = product.image_url;
  } else {
    productFormTitle.textContent = "Add product";
    productFormSubmit.textContent = "Save product";
    document.getElementById("productId").value = "";
  }
  document.getElementById("productFormStatus").textContent = "";
  openModal("productFormModal");
}
document.getElementById("newProductBtn").addEventListener("click", () => openProductForm(null));

productForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("productFormStatus");
  status.textContent = ""; status.className = "form__status";

  const id = document.getElementById("productId").value;
  const payload = {
    name: document.getElementById("productName").value.trim(),
    description: document.getElementById("productDescription").value.trim(),
    price: parseFloat(document.getElementById("productPrice").value),
    stock: parseInt(document.getElementById("productStock").value, 10),
    category: document.getElementById("productCategory").value.trim(),
    image_url: document.getElementById("productImageUrl").value.trim(),
  };

  try {
    if (id) {
      await api(`/api/products/${id}`, { method: "PUT", body: JSON.stringify(payload) });
    } else {
      await api("/api/products", { method: "POST", body: JSON.stringify(payload) });
    }
    closeAllModals();
    loadAdminProducts();
    allCategories = []; // force category dropdown to rebuild next time shop loads
    showToast("Product saved");
  } catch (err) {
    status.textContent = err.message;
    status.className = "form__status form__status--err";
  }
});

async function deleteProduct(id) {
  if (!confirm("Delete this product? This can't be undone.")) return;
  try {
    await api(`/api/products/${id}`, { method: "DELETE" });
    loadAdminProducts();
    showToast("Product deleted");
  } catch (err) {
    showToast("Couldn't delete product: " + err.message);
  }
}

// ---------------------------------------------------------
// Admin — orders
// ---------------------------------------------------------
async function loadAdminOrders() {
  const container = document.getElementById("adminOrdersList");
  try {
    const orders = await api("/api/admin/orders");
    if (!orders.length) {
      container.innerHTML = `<p class="empty-note">No orders yet.</p>`;
      return;
    }
    container.innerHTML = orders.map((o) => renderOrderCard(o, true)).join("");
    container.querySelectorAll("[data-order-status]").forEach((select) => {
      const orderId = select.closest(".order-card").dataset.id;
      select.addEventListener("change", async (e) => {
        try {
          await api(`/api/admin/orders/${orderId}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: e.target.value }),
          });
          showToast("Order status updated");
        } catch (err) {
          showToast("Couldn't update status: " + err.message);
          loadAdminOrders();
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<p class="error-note">Couldn't load orders: ${escapeHtml(err.message)}</p>`;
  }
}

// ---------------------------------------------------------
// Init
// ---------------------------------------------------------
(async function init() {
  loadProducts();
  if (token) {
    try {
      currentUser = await api("/api/auth/me");
      updateAccountUI();
      loadCart();
    } catch (err) {
      localStorage.removeItem("token");
      token = null;
    }
  }
})();
