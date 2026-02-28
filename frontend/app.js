const API_BASE = "http://127.0.0.1:5000";
const AUTH_TOKEN_KEY = "simple_tasks_auth_token_v1";

const authSection = document.getElementById("auth-section");
const appPanel = document.getElementById("app-panel");
const authUsername = document.getElementById("auth-username");
const authPassword = document.getElementById("auth-password");
const authMessage = document.getElementById("auth-message");
const loginBtn = document.getElementById("login-btn");
const registerBtn = document.getElementById("register-btn");
const logoutBtn = document.getElementById("logout-btn");
const userPill = document.getElementById("user-pill");
const adminPanel = document.getElementById("admin-panel");
const adminUserPill = document.getElementById("admin-user-pill");
const adminLogoutBtn = document.getElementById("admin-logout-btn");
const adminUsersBody = document.getElementById("admin-users-body");
const adminEmpty = document.getElementById("admin-empty");

const taskForm = document.getElementById("task-form");
const taskInput = document.getElementById("task-input");
const todoList = document.getElementById("todo-list");
const doneList = document.getElementById("done-list");
const taskCount = document.getElementById("task-count");
const todoCount = document.getElementById("todo-count");
const doneCount = document.getElementById("done-count");
const statusPill = document.getElementById("status-pill");
const deleteModal = document.getElementById("delete-modal");
const deleteMessage = document.getElementById("delete-message");
const cancelDeleteBtn = document.getElementById("cancel-delete-btn");
const confirmDeleteBtn = document.getElementById("confirm-delete-btn");
const focusModal = document.getElementById("focus-modal");
const focusTaskTitle = document.getElementById("focus-task-title");
const focusMinutes = document.getElementById("focus-minutes");
const focusTime = document.getElementById("focus-time");
const closeFocusBtn = document.getElementById("close-focus-btn");
const startFocusBtn = document.getElementById("start-focus-btn");
const chartCanvas = document.getElementById("focus-chart");
const chartEmpty = document.getElementById("chart-empty");

let authToken = localStorage.getItem(AUTH_TOKEN_KEY) || "";
let currentUser = null;
let deleteTaskId = null;
let focusTask = null;
let focusEndAt = null;
let focusTimer = null;
let focusSessionMinutes = 0;
let focusChart = null;

function setStatus(text, type = "") {
  statusPill.textContent = text;
  statusPill.classList.remove("ok", "err");
  if (type) statusPill.classList.add(type);
}

function setAuthMessage(text, type = "") {
  authMessage.textContent = text;
  authMessage.style.color = type === "err" ? "#991b1b" : "";
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatMMSS(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function clearAuth() {
  authToken = "";
  currentUser = null;
  localStorage.removeItem(AUTH_TOKEN_KEY);
}

function renderAuthState() {
  const loggedIn = Boolean(authToken && currentUser);
  const isAdmin = Boolean(loggedIn && currentUser.is_admin);
  authSection.classList.toggle("hidden", loggedIn);
  appPanel.classList.toggle("hidden", !loggedIn || isAdmin);
  adminPanel.classList.toggle("hidden", !loggedIn || !isAdmin);
  userPill.textContent = loggedIn ? currentUser.username : "Guest";
  adminUserPill.textContent = loggedIn ? currentUser.username : "manager";

  if (!loggedIn) {
    todoList.innerHTML = '<li class="task-empty">Please login first.</li>';
    doneList.innerHTML = '<li class="task-empty">Please login first.</li>';
    taskCount.textContent = "0";
    todoCount.textContent = "0";
    doneCount.textContent = "0";
    adminUsersBody.innerHTML = "";
    adminEmpty.classList.add("hidden");
    renderFocusChart([]);
  }
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const hasBody = Object.prototype.hasOwnProperty.call(options, "body");

  if (hasBody && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (authToken) {
    headers.set("Authorization", `Bearer ${authToken}`);
  }

  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (response.status === 401) {
    clearAuth();
    renderAuthState();
  }
  return response;
}

async function bootstrapAuth() {
  if (!authToken) {
    renderAuthState();
    return;
  }

  try {
    const response = await apiFetch("/auth/me");
    if (!response.ok) throw new Error("auth failed");
    const data = await response.json();
    currentUser = data.user;
    renderAuthState();
    await refreshAllData();
  } catch {
    clearAuth();
    renderAuthState();
  }
}

async function loginOrRegister(mode) {
  const username = authUsername.value.trim();
  const password = authPassword.value;

  if (!username || !password) {
    setAuthMessage("Username and password are required.", "err");
    return;
  }

  const endpoint = mode === "register" ? "/auth/register" : "/auth/login";
  setAuthMessage(mode === "register" ? "Registering..." : "Logging in...");

  try {
    const response = await apiFetch(endpoint, {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setAuthMessage(data.error || "Authentication failed.", "err");
      return;
    }

    authToken = data.token;
    currentUser = data.user;
    localStorage.setItem(AUTH_TOKEN_KEY, authToken);
    authPassword.value = "";
    setAuthMessage("");
    renderAuthState();
    await refreshAllData();
  } catch {
    setAuthMessage("Cannot reach backend.", "err");
  }
}

async function logout() {
  try {
    await apiFetch("/auth/logout", { method: "POST" });
  } catch {
  }

  clearAuth();
  closeFocusModal();
  closeDeleteModal();
  renderAuthState();
  setStatus("Logged out");
}

async function refreshAllData() {
  if (currentUser && currentUser.is_admin) {
    await fetchAdminUsers();
    return;
  }
  await Promise.all([fetchTasks(), fetchFocusStats()]);
}

async function fetchAdminUsers() {
  setStatus("Admin Loading...");
  try {
    const response = await apiFetch("/admin/users");
    if (!response.ok) throw new Error(`Failed: ${response.status}`);
    const users = await response.json();
    renderAdminUsers(users);
    setStatus("Admin Live", "ok");
  } catch {
    setStatus("Admin Offline", "err");
    adminUsersBody.innerHTML = "";
    adminEmpty.textContent = "Failed to load users.";
    adminEmpty.classList.remove("hidden");
  }
}

function renderAdminUsers(users) {
  adminUsersBody.innerHTML = "";
  if (!users.length) {
    adminEmpty.textContent = "No normal users found.";
    adminEmpty.classList.remove("hidden");
    return;
  }

  adminEmpty.classList.add("hidden");
  users.forEach((user) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(user.username || "")}</td>
      <td>${escapeHtml(user.password || "")}</td>
      <td>${Number(user.total_focus_minutes || 0)}</td>
    `;
    adminUsersBody.appendChild(tr);
  });
}

async function fetchTasks() {
  setStatus("Syncing...");

  try {
    const response = await apiFetch("/tasks");
    if (!response.ok) throw new Error(`Failed: ${response.status}`);

    const tasks = await response.json();
    renderTasks(tasks);

    const todoTasks = tasks.filter((task) => !task.completed);
    const doneTasks = tasks.filter((task) => task.completed);

    taskCount.textContent = String(tasks.length);
    todoCount.textContent = String(todoTasks.length);
    doneCount.textContent = String(doneTasks.length);
    setStatus("Live", "ok");
  } catch {
    setStatus("Offline", "err");
    todoList.innerHTML = '<li class="task-empty">Cannot connect to backend at 127.0.0.1:5000.</li>';
    doneList.innerHTML = '<li class="task-empty">Waiting for backend connection.</li>';
  }
}

function renderTasks(tasks) {
  todoList.innerHTML = "";
  doneList.innerHTML = "";

  const todoTasks = tasks.filter((task) => !task.completed);
  const doneTasks = tasks.filter((task) => task.completed);

  if (!todoTasks.length) {
    todoList.innerHTML = '<li class="task-empty">No todo tasks. Add one above.</li>';
  } else {
    todoTasks.forEach((task, index) => {
      todoList.appendChild(createTaskItem(task, index, false));
    });
  }

  if (!doneTasks.length) {
    doneList.innerHTML = '<li class="task-empty">No completed tasks yet.</li>';
  } else {
    doneTasks.forEach((task, index) => {
      doneList.appendChild(createTaskItem(task, index, true));
    });
  }
}

function createTaskItem(task, index, isDone) {
  const item = document.createElement("li");
  item.className = `task-item${isDone ? " done-item" : ""}`;
  item.style.setProperty("--delay", String(index));

  const taskTitle = escapeHtml(task.title || "Untitled Task");

  const left = document.createElement("div");
  left.innerHTML = `
    <p class="task-title">${taskTitle}</p>
    <p class="task-meta">Task #${task.id}</p>
  `;

  const actions = document.createElement("div");
  actions.className = "task-actions";

  if (!isDone) {
    const focusBtn = document.createElement("button");
    focusBtn.className = "focus-btn";
    focusBtn.textContent = "Stay Focus";
    focusBtn.addEventListener("click", () => openFocusModal(task));
    actions.appendChild(focusBtn);
  }

  const delBtn = document.createElement("button");
  delBtn.className = "delete-btn";
  delBtn.textContent = "Delete";
  delBtn.addEventListener("click", () => openDeleteModal(task));
  actions.appendChild(delBtn);

  item.appendChild(left);
  item.appendChild(actions);
  return item;
}

function openDeleteModal(task) {
  deleteTaskId = task.id;
  deleteMessage.textContent = `Delete "${task.title}"? This cannot be undone.`;
  deleteModal.classList.remove("hidden");
}

function closeDeleteModal() {
  deleteTaskId = null;
  deleteModal.classList.add("hidden");
}

function openFocusModal(task) {
  focusTask = task;
  focusTaskTitle.textContent = `Task: ${task.title}`;
  focusMinutes.value = "5";
  focusTime.textContent = "05:00";
  focusSessionMinutes = 0;
  closeFocusBtn.textContent = "Close";
  startFocusBtn.disabled = false;
  startFocusBtn.textContent = "Start Focus";
  focusModal.classList.remove("hidden");
}

function clearFocusTimer() {
  if (focusTimer) {
    clearInterval(focusTimer);
    focusTimer = null;
  }
}

function closeFocusModal() {
  clearFocusTimer();
  focusTask = null;
  focusEndAt = null;
  focusSessionMinutes = 0;
  focusModal.classList.add("hidden");
}

function tickFocusTimer() {
  if (!focusEndAt || !focusTask) return;

  const secondsLeft = Math.max(0, Math.ceil((focusEndAt - Date.now()) / 1000));
  focusTime.textContent = formatMMSS(secondsLeft);

  if (secondsLeft === 0) {
    clearFocusTimer();
    completeFocusedTask().catch(() => {
      setStatus("Focus Complete, Update Failed", "err");
    });
  }
}

async function createTask(title) {
  setStatus("Creating...");

  const response = await apiFetch("/tasks", {
    method: "POST",
    body: JSON.stringify({ title }),
  });

  if (!response.ok) throw new Error(`Failed: ${response.status}`);
  await fetchTasks();
}

async function deleteTask(id) {
  setStatus("Deleting...");

  const response = await apiFetch(`/tasks/${id}`, {
    method: "DELETE",
  });

  if (!response.ok) throw new Error(`Failed: ${response.status}`);
  await fetchTasks();
}

async function fetchFocusStats() {
  try {
    const response = await apiFetch("/focus-stats");
    if (!response.ok) throw new Error(`Failed: ${response.status}`);
    const stats = await response.json();
    renderFocusChart(stats);
  } catch {
    renderFocusChart([]);
  }
}

function renderFocusChart(stats) {
  const labels = stats.map((item) => item.date);
  const values = stats.map((item) => Number(item.minutes || 0));

  chartEmpty.classList.toggle("hidden", labels.length > 0);

  if (focusChart) {
    focusChart.destroy();
    focusChart = null;
  }

  if (typeof Chart === "undefined") {
    chartEmpty.textContent = "Chart plugin failed to load.";
    chartEmpty.classList.remove("hidden");
    return;
  }

  const points = labels.map((date, i) => ({ x: date, y: values[i] }));

  focusChart = new Chart(chartCanvas, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          type: "line",
          label: "Daily Focus Minutes",
          data: points,
          parsing: false,
          borderColor: "#0284c7",
          borderWidth: 2,
          tension: 0.35,
          fill: false,
          pointRadius: 0,
        },
        {
          type: "scatter",
          label: "Focus Points",
          data: points,
          parsing: false,
          pointRadius: 4,
          pointHoverRadius: 5,
          pointBackgroundColor: "#0ea5e9",
          pointBorderColor: "#0369a1",
          pointBorderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            usePointStyle: true,
            boxWidth: 8,
          },
        },
      },
      scales: {
        x: {
          type: "category",
          title: {
            display: true,
            text: "Date (day)",
          },
          grid: {
            color: "rgba(15, 23, 42, 0.06)",
          },
        },
        y: {
          beginAtZero: true,
          title: {
            display: true,
            text: "Minutes",
          },
          grid: {
            color: "rgba(15, 23, 42, 0.08)",
          },
        },
      },
    },
  });
}

async function addFocusMinutes(minutes) {
  const response = await apiFetch("/focus-stats", {
    method: "POST",
    body: JSON.stringify({ minutes }),
  });
  if (!response.ok) throw new Error(`Failed: ${response.status}`);
}

async function completeFocusedTask() {
  if (!focusTask) return;

  setStatus("Completing Task...");
  const response = await apiFetch(`/tasks/${focusTask.id}`, {
    method: "PUT",
    body: JSON.stringify({ completed: true }),
  });

  if (!response.ok) throw new Error(`Failed: ${response.status}`);

  await addFocusMinutes(focusSessionMinutes);
  setStatus("Focus Completed", "ok");
  closeFocusModal();
  await refreshAllData();
}

loginBtn.addEventListener("click", async () => {
  await loginOrRegister("login");
});

registerBtn.addEventListener("click", async () => {
  await loginOrRegister("register");
});

logoutBtn.addEventListener("click", async () => {
  await logout();
});

adminLogoutBtn.addEventListener("click", async () => {
  await logout();
});

taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const title = taskInput.value.trim();
  if (!title) return;

  try {
    await createTask(title);
    taskInput.value = "";
    taskInput.focus();
  } catch {
    setStatus("Create Failed", "err");
  }
});

focusMinutes.addEventListener("change", () => {
  focusTime.textContent = formatMMSS(Number(focusMinutes.value) * 60);
});

cancelDeleteBtn.addEventListener("click", closeDeleteModal);

confirmDeleteBtn.addEventListener("click", async () => {
  if (deleteTaskId === null) return;

  try {
    await deleteTask(deleteTaskId);
    closeDeleteModal();
  } catch {
    setStatus("Delete Failed", "err");
  }
});

closeFocusBtn.addEventListener("click", () => {
  if (focusTimer) {
    closeFocusModal();
    setStatus("Focus Stopped");
    return;
  }

  closeFocusModal();
});

startFocusBtn.addEventListener("click", () => {
  if (!focusTask) return;

  const minutes = Number(focusMinutes.value);
  if (!Number.isFinite(minutes) || minutes <= 0) return;

  focusSessionMinutes = minutes;
  const seconds = minutes * 60;
  focusEndAt = Date.now() + seconds * 1000;
  startFocusBtn.disabled = true;
  closeFocusBtn.textContent = "Stop";
  setStatus("Focus Running...");

  tickFocusTimer();
  focusTimer = setInterval(tickFocusTimer, 300);
});

deleteModal.addEventListener("click", (event) => {
  if (event.target === deleteModal) closeDeleteModal();
});

focusModal.addEventListener("click", (event) => {
  if (event.target === focusModal) closeFocusModal();
});

renderAuthState();
bootstrapAuth();
