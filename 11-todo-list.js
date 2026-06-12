/* =========================================================================
   AyoFlow — Mindful To-Do List
   - Object-based task model
   - Add / edit / complete / delete / reorder
   - Priority levels, search, filters (all / active / completed)
   - Progress bar, stats, empty state, toast notifications
   - Dark mode with system-preference fallback
   - Safe DOM rendering (no innerHTML for user content)
   - Backward-compatible migration from old string-only format
   ========================================================================= */

(() => {
  "use strict";

  /* ---------- Storage helpers ---------- */
  const STORAGE_KEY = "tasks";
  const THEME_KEY = "ayoflow-theme";

  /**
   * Load and normalize tasks. The first version of AyoFlow stored each task
   * as a plain string. We accept either shape and convert legacy entries on
   * the fly so users don't lose their data.
   */
  const loadTasks = () => {
    let raw;
    try {
      raw = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch {
      raw = [];
    }
    if (!Array.isArray(raw)) raw = [];

    return raw.map((item) => {
      if (typeof item === "string") {
        return {
          id: makeId(),
          text: item,
          date: "",
          time: "",
          priority: "medium",
          completed: false,
          createdAt: Date.now(),
        };
      }
      return {
        id: item.id || makeId(),
        text: String(item.text || ""),
        date: item.date || "",
        time: item.time || "",
        priority: ["low", "medium", "high"].includes(item.priority)
          ? item.priority
          : "medium",
        completed: !!item.completed,
        createdAt: item.createdAt || Date.now(),
      };
    });
  };

  const saveTasks = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  };

  const makeId = () =>
    "t_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* ---------- State ---------- */
  let tasks = loadTasks();
  let currentFilter = "all";
  let currentSearch = "";
  let editingId = null;
  let dragId = null;

  /* ---------- DOM ---------- */
  const $ = (sel) => document.querySelector(sel);
  const form = $("#task-form");
  const inputTask = $("#input-task");
  const inputDate = $("#date-task");
  const inputTime = $("#time-task");
  const inputPriority = $("#priority-task");
  const searchInput = $("#search-task");
  const listEl = $("#task-list");
  const statsEl = $("#stats");
  const progressBar = $("#progress-bar");
  const emptyState = $("#empty-state");
  const clearCompletedBtn = $("#clear-completed");
  const clearAllBtn = $("#clear-all");
  const themeToggle = $("#theme-toggle");
  const yearEl = $("#year");
  const toastEl = $("#toast");

  /* ---------- Rendering ---------- */
  const formatDateLabel = (iso) => {
    if (!iso) return "";
    // Parse as local date — split prevents off-by-one from UTC.
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return "";
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  };

  const formatTimeLabel = (time) => {
    if (!time) return "";
    const [hStr, mStr] = time.split(":");
    const h = Number(hStr);
    if (Number.isNaN(h)) return time;
    const period = h >= 12 ? "PM" : "AM";
    const hr12 = ((h + 11) % 12) + 1;
    return `${hr12}:${mStr} ${period}`;
  };

  const isOverdue = (task) => {
    if (task.completed || !task.date) return false;
    const [y, m, d] = task.date.split("-").map(Number);
    let due = new Date(y, m - 1, d);
    if (task.time) {
      const [hh, mm] = task.time.split(":").map(Number);
      due.setHours(hh, mm, 0, 0);
    } else {
      due.setHours(23, 59, 59, 999);
    }
    return due.getTime() < Date.now();
  };

  const matchesFilters = (task) => {
    if (currentFilter === "active" && task.completed) return false;
    if (currentFilter === "completed" && !task.completed) return false;
    if (currentSearch) {
      const q = currentSearch.toLowerCase();
      if (!task.text.toLowerCase().includes(q)) return false;
    }
    return true;
  };

  const renderTasks = () => {
    listEl.innerHTML = "";

    const visible = tasks.filter(matchesFilters);

    visible.forEach((task) => {
      const li = document.createElement("li");
      li.className = "task-item";
      li.dataset.id = task.id;
      li.dataset.priority = task.priority;
      if (task.completed) li.classList.add("is-done");
      if (isOverdue(task)) li.classList.add("is-overdue");
      li.draggable = true;

      // Drag handle
      const handle = document.createElement("span");
      handle.className = "drag-handle";
      handle.setAttribute("aria-hidden", "true");
      handle.title = "Drag to reorder";
      handle.textContent = "⋮⋮";
      li.appendChild(handle);

      // Checkbox
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "task-check";
      checkbox.checked = task.completed;
      checkbox.setAttribute(
        "aria-label",
        task.completed ? "Mark as not done" : "Mark as done"
      );
      checkbox.addEventListener("change", () => toggleComplete(task.id));
      li.appendChild(checkbox);

      // Body wrapper
      const body = document.createElement("div");
      body.className = "task-body";

      if (editingId === task.id) {
        // Edit mode
        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "task-edit-input";
        editInput.value = task.text;
        editInput.maxLength = 120;
        editInput.setAttribute("aria-label", "Edit task");
        editInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            commitEdit(task.id, editInput.value);
          } else if (e.key === "Escape") {
            editingId = null;
            renderTasks();
          }
        });
        editInput.addEventListener("blur", () =>
          commitEdit(task.id, editInput.value)
        );
        body.appendChild(editInput);
        // Auto-focus after render
        setTimeout(() => {
          editInput.focus();
          editInput.select();
        }, 0);
      } else {
        const text = document.createElement("p");
        text.className = "task-text";
        text.textContent = task.text; // safe: textContent, not innerHTML
        body.appendChild(text);

        const metaParts = [];
        if (task.date) metaParts.push(formatDateLabel(task.date));
        if (task.time) metaParts.push(formatTimeLabel(task.time));
        if (metaParts.length || task.priority) {
          const meta = document.createElement("p");
          meta.className = "task-meta";

          if (metaParts.length) {
            const dateChip = document.createElement("span");
            dateChip.className = "chip chip-date";
            dateChip.textContent = "📅 " + metaParts.join(" · ");
            meta.appendChild(dateChip);
          }

          const prChip = document.createElement("span");
          prChip.className = "chip chip-priority chip-" + task.priority;
          prChip.textContent =
            task.priority.charAt(0).toUpperCase() + task.priority.slice(1);
          meta.appendChild(prChip);

          if (isOverdue(task)) {
            const overdueChip = document.createElement("span");
            overdueChip.className = "chip chip-overdue";
            overdueChip.textContent = "Overdue";
            meta.appendChild(overdueChip);
          }

          body.appendChild(meta);
        }
      }

      li.appendChild(body);

      // Actions
      const actions = document.createElement("div");
      actions.className = "task-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-icon btn-edit";
      editBtn.setAttribute("aria-label", "Edit task");
      editBtn.title = "Edit";
      editBtn.textContent = "✎";
      editBtn.addEventListener("click", () => {
        editingId = task.id;
        renderTasks();
      });
      actions.appendChild(editBtn);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-icon btn-delete";
      delBtn.setAttribute("aria-label", "Delete task");
      delBtn.title = "Delete";
      delBtn.textContent = "🗑";
      delBtn.addEventListener("click", () => deleteTask(task.id));
      actions.appendChild(delBtn);

      li.appendChild(actions);

      // Drag-and-drop reordering
      li.addEventListener("dragstart", (e) => {
        dragId = task.id;
        li.classList.add("is-dragging");
        e.dataTransfer.effectAllowed = "move";
        try {
          e.dataTransfer.setData("text/plain", task.id);
        } catch {
          /* ignore */
        }
      });
      li.addEventListener("dragend", () => {
        li.classList.remove("is-dragging");
        dragId = null;
        document
          .querySelectorAll(".drop-target")
          .forEach((n) => n.classList.remove("drop-target"));
      });
      li.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (!dragId || dragId === task.id) return;
        li.classList.add("drop-target");
      });
      li.addEventListener("dragleave", () =>
        li.classList.remove("drop-target")
      );
      li.addEventListener("drop", (e) => {
        e.preventDefault();
        li.classList.remove("drop-target");
        if (!dragId || dragId === task.id) return;
        reorder(dragId, task.id);
      });

      listEl.appendChild(li);
    });

    updateStats(visible.length);
  };

  const updateStats = (visibleCount) => {
    const total = tasks.length;
    const done = tasks.filter((t) => t.completed).length;
    const remaining = total - done;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);

    progressBar.style.width = pct + "%";

    if (total === 0) {
      statsEl.textContent = "No tasks yet — let's add the first one.";
    } else {
      let msg = `${remaining} remaining · ${done} done · ${pct}% complete`;
      if (currentSearch || currentFilter !== "all") {
        msg += ` · showing ${visibleCount}`;
      }
      statsEl.textContent = msg;
    }

    emptyState.hidden = visibleCount > 0;
    if (visibleCount === 0 && total > 0) {
      emptyState.querySelector(".empty-title").textContent =
        "No matches";
      emptyState.querySelector(".empty-sub").textContent =
        "Try a different filter or search term.";
    } else {
      emptyState.querySelector(".empty-title").textContent =
        "Nothing here yet";
      emptyState.querySelector(".empty-sub").textContent =
        "Add your first task above and start your flow.";
    }
  };

  /* ---------- Actions ---------- */
  const addTask = (text) => {
    const cleanText = text.trim();
    if (!cleanText) {
      inputTask.focus();
      shake(inputTask);
      return;
    }
    tasks.unshift({
      id: makeId(),
      text: cleanText,
      date: inputDate.value,
      time: inputTime.value,
      priority: inputPriority.value,
      completed: false,
      createdAt: Date.now(),
    });
    saveTasks();
    renderTasks();
    showToast("Task added");

    inputTask.value = "";
    inputDate.value = "";
    inputTime.value = "";
    inputPriority.value = "medium";
    inputTask.focus();
  };

  const deleteTask = (id) => {
    const idx = tasks.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const [removed] = tasks.splice(idx, 1);
    saveTasks();
    renderTasks();
    showToast("Task deleted", () => {
      tasks.splice(idx, 0, removed);
      saveTasks();
      renderTasks();
    });
  };

  const toggleComplete = (id) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    saveTasks();
    renderTasks();
  };

  const commitEdit = (id, newText) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    const clean = (newText || "").trim();
    if (!clean) {
      // Cancel edit if empty.
      editingId = null;
      renderTasks();
      return;
    }
    task.text = clean;
    editingId = null;
    saveTasks();
    renderTasks();
  };

  const reorder = (fromId, toId) => {
    const fromIdx = tasks.findIndex((t) => t.id === fromId);
    const toIdx = tasks.findIndex((t) => t.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = tasks.splice(fromIdx, 1);
    tasks.splice(toIdx, 0, moved);
    saveTasks();
    renderTasks();
  };

  const clearCompleted = () => {
    const before = tasks.length;
    tasks = tasks.filter((t) => !t.completed);
    if (tasks.length !== before) {
      saveTasks();
      renderTasks();
      showToast("Cleared completed tasks");
    }
  };

  const clearAll = () => {
    if (!tasks.length) return;
    if (!confirm("Clear all tasks? This cannot be undone.")) return;
    tasks = [];
    saveTasks();
    renderTasks();
    showToast("All tasks cleared");
  };

  /* ---------- Theme ---------- */
  const applyTheme = (theme) => {
    document.documentElement.dataset.theme = theme;
    const isDark = theme === "dark";
    themeToggle.setAttribute("aria-pressed", isDark ? "true" : "false");
    themeToggle.setAttribute(
      "aria-label",
      isDark ? "Switch to light mode" : "Switch to dark mode"
    );
  };

  const initTheme = () => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") {
      applyTheme(saved);
      return;
    }
    const prefersDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(prefersDark ? "dark" : "light");
  };

  const toggleTheme = () => {
    const next =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    localStorage.setItem(THEME_KEY, next);
  };

  /* ---------- Toast & micro-animations ---------- */
  let toastTimer = null;
  let toastUndo = null;
  const showToast = (msg, undo) => {
    toastEl.hidden = false;
    toastEl.classList.add("is-visible");
    toastEl.textContent = "";

    const text = document.createElement("span");
    text.textContent = msg;
    toastEl.appendChild(text);

    if (typeof undo === "function") {
      toastUndo = undo;
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "toast-undo";
      undoBtn.textContent = "Undo";
      undoBtn.addEventListener("click", () => {
        if (toastUndo) {
          toastUndo();
          toastUndo = null;
        }
        hideToast();
      });
      toastEl.appendChild(undoBtn);
    }

    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 3500);
  };

  const hideToast = () => {
    toastEl.classList.remove("is-visible");
    toastUndo = null;
    setTimeout(() => {
      if (!toastEl.classList.contains("is-visible")) toastEl.hidden = true;
    }, 250);
  };

  const shake = (el) => {
    el.classList.remove("shake");
    // force reflow to restart animation
    // eslint-disable-next-line no-unused-expressions
    el.offsetWidth;
    el.classList.add("shake");
  };

  /* ---------- Event wiring ---------- */
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    addTask(inputTask.value);
  });

  // Keep the old global hook so existing inline handlers (if any) still work.
  window.getTask = () => addTask(inputTask.value);

  searchInput.addEventListener("input", (e) => {
    currentSearch = e.target.value.trim();
    renderTasks();
  });

  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".filter-btn").forEach((b) => {
        b.classList.remove("is-active");
        b.setAttribute("aria-selected", "false");
      });
      btn.classList.add("is-active");
      btn.setAttribute("aria-selected", "true");
      currentFilter = btn.dataset.filter;
      renderTasks();
    });
  });

  clearCompletedBtn.addEventListener("click", clearCompleted);
  clearAllBtn.addEventListener("click", clearAll);
  themeToggle.addEventListener("click", toggleTheme);

  // Keyboard shortcuts: "/" focuses search, "n" focuses new-task input.
  document.addEventListener("keydown", (e) => {
    const tag = (e.target.tagName || "").toLowerCase();
    const typing = ["input", "textarea", "select"].includes(tag);
    if (typing) return;
    if (e.key === "/") {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key.toLowerCase() === "n") {
      e.preventDefault();
      inputTask.focus();
    }
  });

  /* ---------- Init ---------- */
  yearEl.textContent = new Date().getFullYear();
  initTheme();
  renderTasks();
})();
