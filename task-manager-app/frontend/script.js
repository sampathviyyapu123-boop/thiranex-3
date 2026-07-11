// =========================================================
// TODO: after you deploy the backend (see README), replace
// this with your real API URL, e.g. "https://your-app.onrender.com"
// =========================================================
const API_BASE_URL = "http://localhost:5000";

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let token = localStorage.getItem("token");
let currentUser = null;
let tasks = [];
let socket = null;

// ---------------------------------------------------------
// Elements
// ---------------------------------------------------------
const authView = document.getElementById("authView");
const boardView = document.getElementById("boardView");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const authTitle = document.getElementById("authTitle");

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

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, 3000);
}

// ---------------------------------------------------------
// Auth: switching between login/register forms
// ---------------------------------------------------------
document.getElementById("switchToRegister").addEventListener("click", () => {
  loginForm.hidden = true;
  registerForm.hidden = false;
  authTitle.textContent = "Create your account";
  document.getElementById("switchToRegisterWrap").hidden = true;
  document.getElementById("switchToLoginWrap").hidden = false;
});
document.getElementById("switchToLogin").addEventListener("click", () => {
  registerForm.hidden = true;
  loginForm.hidden = false;
  authTitle.textContent = "Welcome back";
  document.getElementById("switchToLoginWrap").hidden = true;
  document.getElementById("switchToRegisterWrap").hidden = false;
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("loginStatus");
  status.textContent = "";
  status.className = "form__status";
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
  status.textContent = "";
  status.className = "form__status";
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
  enterBoard();
}

document.getElementById("logoutBtn").addEventListener("click", () => {
  localStorage.removeItem("token");
  token = null;
  currentUser = null;
  if (socket) socket.disconnect();
  boardView.hidden = true;
  authView.hidden = false;
});

// ---------------------------------------------------------
// Entering the board after login/register/session restore
// ---------------------------------------------------------
async function enterBoard() {
  authView.hidden = true;
  boardView.hidden = false;
  document.getElementById("userName").textContent = currentUser ? currentUser.name : "";
  await loadTasks();
  connectSocket();
}

async function loadTasks() {
  try {
    tasks = await api("/api/tasks");
    renderBoard();
  } catch (err) {
    showToast("Couldn't load tasks: " + err.message);
  }
}

// ---------------------------------------------------------
// Rendering the board
// ---------------------------------------------------------
function renderBoard() {
  const columns = {
    todo: document.getElementById("listTodo"),
    in_progress: document.getElementById("listInProgress"),
    done: document.getElementById("listDone"),
  };
  Object.values(columns).forEach((col) => (col.innerHTML = ""));

  const counts = { todo: 0, in_progress: 0, done: 0 };

  tasks.forEach((task) => {
    counts[task.status]++;
    columns[task.status].appendChild(renderCard(task));
  });

  document.getElementById("countTodo").textContent = counts.todo;
  document.getElementById("countInProgress").textContent = counts.in_progress;
  document.getElementById("countDone").textContent = counts.done;

  Object.entries(columns).forEach(([status, col]) => {
    if (counts[status] === 0) {
      col.innerHTML = `<p class="empty-note">Nothing here yet.</p>`;
    }
  });

  revealCards();
}

function revealCards() {
  const cards = document.querySelectorAll(".task-card:not(.is-visible)");
  if (prefersReducedMotion) {
    cards.forEach((c) => c.classList.add("is-visible"));
    return;
  }
  requestAnimationFrame(() => {
    cards.forEach((c) => c.classList.add("is-visible"));
  });
}

function renderCard(task) {
  const card = document.createElement("article");
  card.className = `task-card task-card--${task.priority}`;
  card.draggable = true;
  card.dataset.id = task.id;

  card.innerHTML = `
    <h3 class="task-card__title">${escapeHtml(task.title)}</h3>
    ${task.description ? `<p class="task-card__desc">${escapeHtml(task.description)}</p>` : ""}
    <div class="task-card__footer">
      <select class="task-card__status-select" aria-label="Move task">
        <option value="todo" ${task.status === "todo" ? "selected" : ""}>To do</option>
        <option value="in_progress" ${task.status === "in_progress" ? "selected" : ""}>In progress</option>
        <option value="done" ${task.status === "done" ? "selected" : ""}>Done</option>
      </select>
      <div class="task-card__actions">
        <button type="button" data-action="delete">Delete</button>
      </div>
    </div>
  `;

  card.querySelector(".task-card__status-select").addEventListener("change", (e) => {
    updateTask(task.id, { status: e.target.value });
  });
  card.querySelector('[data-action="delete"]').addEventListener("click", () => {
    deleteTask(task.id);
  });

  card.addEventListener("dragstart", () => {
    card.classList.add("is-dragging");
    card.dataset.dragging = "true";
  });
  card.addEventListener("dragend", () => {
    card.classList.remove("is-dragging");
  });

  return card;
}

// ---------------------------------------------------------
// Drag and drop between columns
// ---------------------------------------------------------
document.querySelectorAll(".column__list").forEach((list) => {
  list.addEventListener("dragover", (e) => {
    e.preventDefault();
    list.classList.add("is-drag-over");
  });
  list.addEventListener("dragleave", () => {
    list.classList.remove("is-drag-over");
  });
  list.addEventListener("drop", (e) => {
    e.preventDefault();
    list.classList.remove("is-drag-over");
    const dragging = document.querySelector(".task-card.is-dragging");
    if (!dragging) return;
    const taskId = dragging.dataset.id;
    const newStatus = list.dataset.status;
    const task = tasks.find((t) => t.id === taskId);
    if (task && task.status !== newStatus) {
      updateTask(taskId, { status: newStatus });
    }
  });
});

// ---------------------------------------------------------
// Task mutations
// ---------------------------------------------------------
document.getElementById("quickAddForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const titleInput = document.getElementById("quickAddTitle");
  const priority = document.getElementById("quickAddPriority").value;
  const title = titleInput.value.trim();
  if (!title) return;

  try {
    const task = await api("/api/tasks", {
      method: "POST",
      body: JSON.stringify({ title, priority }),
    });
    tasks.push(task);
    renderBoard();
    titleInput.value = "";
  } catch (err) {
    showToast("Couldn't add task: " + err.message);
  }
});

async function updateTask(id, updates) {
  const idx = tasks.findIndex((t) => t.id === id);
  const previous = idx !== -1 ? { ...tasks[idx] } : null;
  if (idx !== -1) {
    tasks[idx] = { ...tasks[idx], ...updates };
    renderBoard();
  }
  try {
    const updated = await api(`/api/tasks/${id}`, {
      method: "PUT",
      body: JSON.stringify(updates),
    });
    const i = tasks.findIndex((t) => t.id === id);
    if (i !== -1) tasks[i] = updated;
    renderBoard();
  } catch (err) {
    if (previous && idx !== -1) tasks[idx] = previous;
    renderBoard();
    showToast("Couldn't update task: " + err.message);
  }
}

async function deleteTask(id) {
  const previous = [...tasks];
  tasks = tasks.filter((t) => t.id !== id);
  renderBoard();
  try {
    await api(`/api/tasks/${id}`, { method: "DELETE" });
  } catch (err) {
    tasks = previous;
    renderBoard();
    showToast("Couldn't delete task: " + err.message);
  }
}

// ---------------------------------------------------------
// Real-time sync via Socket.IO (keeps other open tabs/devices
// for the same account in sync — falls back silently if unavailable)
// ---------------------------------------------------------
function connectSocket() {
  const liveDot = document.getElementById("liveDot");
  const liveText = document.getElementById("liveText");

  try {
    socket = io(API_BASE_URL, { transports: ["websocket", "polling"] });

    socket.on("connect", () => {
      socket.emit("join", { token });
      liveDot.className = "dot dot--on";
      liveText.textContent = "live";
    });

    socket.on("disconnect", () => {
      liveDot.className = "dot dot--off";
      liveText.textContent = "offline";
    });

    socket.on("connect_error", () => {
      liveDot.className = "dot dot--err";
      liveText.textContent = "offline";
    });

    socket.on("task_created", (task) => {
      if (!tasks.some((t) => t.id === task.id)) {
        tasks.push(task);
        renderBoard();
        showToast("A task was added from another session");
      }
    });

    socket.on("task_updated", (task) => {
      const i = tasks.findIndex((t) => t.id === task.id);
      if (i !== -1) {
        tasks[i] = task;
        renderBoard();
      }
    });

    socket.on("task_deleted", ({ id }) => {
      if (tasks.some((t) => t.id === id)) {
        tasks = tasks.filter((t) => t.id !== id);
        renderBoard();
        showToast("A task was removed from another session");
      }
    });
  } catch (err) {
    liveText.textContent = "offline";
  }
}

// ---------------------------------------------------------
// Session restore on page load
// ---------------------------------------------------------
(async function init() {
  if (!token) return;
  try {
    currentUser = await api("/api/auth/me");
    enterBoard();
  } catch (err) {
    localStorage.removeItem("token");
    token = null;
  }
})();
