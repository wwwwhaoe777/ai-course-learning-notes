(() => {
  "use strict";

  const STORAGE_KEY = "ai-course-learning-notes-v1";
  const DRAFT_KEY = "ai-course-learning-notes-draft-v1";
  const TEMPLATE_CONTENT = {
    blank: "",
    class: `## 本节目标


## 核心概念


## 推导 / 过程


## 例题或案例


## 课堂疑问

- 

## 课后复习

- [ ] 
`,
    review: `## 一句话回顾


## 能否用自己的话解释？


## 关键概念与易混点

- 

## 复习检查

- [ ] 能脱离笔记复述
- [ ] 能说明概念之间的联系
- [ ] 能独立完成例题

## 下一步行动

- 
`,
  };

  const defaultState = {
    notes: [],
    trash: [],
    settings: {
      theme: "light",
    },
  };

  const root = document.documentElement;
  const sidebar = document.querySelector("#sidebar");
  const views = [...document.querySelectorAll("[data-view-panel]")];
  const navItems = [...document.querySelectorAll(".nav-item")];
  const noteDialog = document.querySelector("#note-dialog");
  const confirmDialog = document.querySelector("#confirm-dialog");
  const settingsDialog = document.querySelector("#settings-dialog");
  const noteForm = document.querySelector("#note-form");
  const noteContent = document.querySelector("#note-content-input");
  const markdownPreview = document.querySelector("#markdown-preview");
  const backupInput = document.querySelector("#backup-input");
  const toast = document.querySelector("#toast");
  const librarySearch = document.querySelector("#library-search");
  const courseFilter = document.querySelector("#course-filter");
  const statusFilter = document.querySelector("#status-filter");
  const sortFilter = document.querySelector("#sort-filter");
  let state = loadState();
  let activeView = "overview";
  let editorDirty = false;
  let confirmCallback = null;
  let draftTimer = null;

  function cloneDefaultState() {
    return JSON.parse(JSON.stringify(defaultState));
  }

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!saved || !Array.isArray(saved.notes)) return cloneDefaultState();
      return {
        ...cloneDefaultState(),
        ...saved,
        notes: saved.notes,
        trash: Array.isArray(saved.trash) ? saved.trash : [],
        settings: { ...defaultState.settings, ...(saved.settings || {}) },
      };
    } catch {
      return cloneDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast("浏览器存储不可用，请及时导出备份");
    }
  }

  function uid(prefix = "note") {
    if (window.crypto?.randomUUID) return `${prefix}-${crypto.randomUUID()}`;
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function escapeHtml(value = "") {
    return String(value).replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#039;",
        })[character],
    );
  }

  function formatDate(value, includeTime = false) {
    if (!value) return "刚刚";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "刚刚";
    return new Intl.DateTimeFormat("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    }).format(date);
  }

  function relativeDate(value) {
    const timestamp = new Date(value).getTime();
    if (Number.isNaN(timestamp)) return "刚刚";
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return "刚刚";
    if (minutes < 60) return `${minutes} 分钟前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前`;
    return formatDate(value);
  }

  function wordCount() {
    return state.notes.reduce((total, note) => {
      const content = note.content.replace(/\s/g, "");
      return total + content.length;
    }, 0);
  }

  function uniqueCourses() {
    return [...new Set(state.notes.map((note) => note.course.trim()).filter(Boolean))].sort(
      (a, b) => a.localeCompare(b, "zh-CN"),
    );
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2100);
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    state.settings.theme = theme;
    try {
      localStorage.setItem("ai-study-notes-theme", theme);
    } catch {}
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === "dark" ? "#101512" : "#f3f1e9";
  }

  function switchView(viewName, options = {}) {
    if (!views.some((view) => view.dataset.viewPanel === viewName)) return;
    activeView = viewName;
    views.forEach((view) => view.classList.toggle("active", view.dataset.viewPanel === viewName));
    navItems.forEach((item) => item.classList.toggle("active", item.dataset.view === viewName));
    document.querySelector("#breadcrumb-current").textContent =
      {
        overview: "学习概览",
        notes: "全部笔记",
        templates: "笔记模板",
        trash: "近期删除",
      }[viewName] || "学习概览";
    history.replaceState(null, "", `#${viewName}`);
    closeSidebar();
    if (!options.keepScroll) window.scrollTo({ top: 0, behavior: "smooth" });
    if (viewName === "notes") {
      requestAnimationFrame(() => {
        if (options.focusSearch) librarySearch.focus();
      });
    }
  }

  function openSidebar() {
    sidebar.classList.add("open");
    document.querySelector(".drawer-backdrop").classList.add("open");
  }

  function closeSidebar() {
    sidebar.classList.remove("open");
    document.querySelector(".drawer-backdrop").classList.remove("open");
  }

  function renderAll() {
    renderStats();
    renderRecentNotes();
    renderNotes();
    renderCourses();
    renderTrash();
    updateCounts();
  }

  function updateCounts() {
    document.querySelector("#notes-count").textContent = state.notes.length;
    document.querySelector("#trash-count").textContent = state.trash.length;
  }

  function renderStats() {
    document.querySelector("#stat-notes").textContent = state.notes.length;
    document.querySelector("#stat-words").textContent = wordCount().toLocaleString("zh-CN");
    document.querySelector("#stat-mastered").textContent = state.notes.filter(
      (note) => note.status === "mastered",
    ).length;
    document.querySelector("#stat-courses").textContent = uniqueCourses().length;

    const total = Math.max(state.notes.length, 1);
    const statuses = ["todo", "learning", "mastered"];
    statuses.forEach((status) => {
      const amount = state.notes.filter((note) => note.status === status).length;
      document.querySelector(`#${status}-count`).textContent = amount;
      document.querySelector(`#${status}-bar`).style.width = `${(amount / total) * 100}%`;
    });
  }

  function renderRecentNotes() {
    const container = document.querySelector("#recent-notes");
    const notes = [...state.notes]
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .slice(0, 4);
    if (!notes.length) {
      container.innerHTML = `
        <div class="empty-inline">
          <span>＋</span>
          <p>还没有笔记，先从一个空白页面开始。</p>
          <button type="button" data-action="new-note">创建第一篇笔记</button>
        </div>`;
      return;
    }
    container.innerHTML = notes
      .map(
        (note, index) => `
          <button class="recent-item" type="button" data-edit-note="${escapeHtml(note.id)}">
            <span>${String(index + 1).padStart(2, "0")}</span>
            <strong>${escapeHtml(note.title)}</strong>
            <small>${escapeHtml(note.course || "未分类")}</small>
            <time>${relativeDate(note.updatedAt)}</time>
          </button>`,
      )
      .join("");
  }

  function renderCourses() {
    const courses = uniqueCourses();
    const datalist = document.querySelector("#course-suggestions");
    datalist.innerHTML = courses
      .map((course) => `<option value="${escapeHtml(course)}"></option>`)
      .join("");

    const selectedCourse = courseFilter.value;
    courseFilter.innerHTML = [
      '<option value="all">全部课程</option>',
      ...courses.map(
        (course) =>
          `<option value="${escapeHtml(course)}">${escapeHtml(course)}</option>`,
      ),
    ].join("");
    courseFilter.value = courses.includes(selectedCourse) ? selectedCourse : "all";

    const list = document.querySelector("#course-list");
    if (!courses.length) {
      list.innerHTML = '<p class="course-empty">创建笔记后，课程会自动出现在这里。</p>';
      return;
    }
    list.innerHTML = courses
      .map((course) => {
        const amount = state.notes.filter((note) => note.course === course).length;
        return `<button class="course-button" type="button" data-course="${escapeHtml(course)}">
          <span>${escapeHtml(course.slice(0, 1).toUpperCase())}</span>
          ${escapeHtml(course)}
          <i>${amount}</i>
        </button>`;
      })
      .join("");
  }

  function statusLabel(status) {
    return {
      todo: "待学习",
      learning: "学习中",
      mastered: "已掌握",
    }[status] || "待学习";
  }

  function filteredNotes() {
    const query = librarySearch.value.trim().toLowerCase();
    const course = courseFilter.value;
    const status = statusFilter.value;
    const sort = sortFilter.value;
    const notes = state.notes.filter((note) => {
      const matchesQuery =
        !query ||
        [note.title, note.course, note.chapter, note.content, note.tags.join(" ")]
          .join(" ")
          .toLowerCase()
          .includes(query);
      const matchesCourse = course === "all" || note.course === course;
      const matchesStatus = status === "all" || note.status === status;
      return matchesQuery && matchesCourse && matchesStatus;
    });

    return notes.sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title, "zh-CN");
      if (sort === "created") return new Date(b.createdAt) - new Date(a.createdAt);
      return new Date(b.updatedAt) - new Date(a.updatedAt);
    });
  }

  function excerpt(content) {
    const plain = content
      .replace(/```[\s\S]*?```/g, " 代码 ")
      .replace(/[#>*_`\-[\]()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return plain || "这是一篇空白笔记，等待你继续补充。";
  }

  function noteCard(note) {
    const favoriteClass = note.favorite ? " active" : "";
    return `
      <article class="note-card">
        <div class="note-card-head">
          <span class="note-course">${escapeHtml(note.course || "未分类")}${note.chapter ? ` / ${escapeHtml(note.chapter)}` : ""}</span>
          <button class="note-favorite${favoriteClass}" type="button" data-action="favorite" data-id="${escapeHtml(note.id)}" aria-label="${note.favorite ? "取消收藏" : "收藏笔记"}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" /></svg>
          </button>
        </div>
        <h3>${escapeHtml(note.title)}</h3>
        <p class="note-excerpt">${escapeHtml(excerpt(note.content))}</p>
        <div class="note-tags">${note.tags
          .slice(0, 3)
          .map((tag) => `<span>#${escapeHtml(tag)}</span>`)
          .join("")}</div>
        <div class="note-card-footer">
          <span class="status-badge ${note.status}">${statusLabel(note.status)}</span>
          <time>${relativeDate(note.updatedAt)}</time>
        </div>
        <button class="card-hit-area" type="button" data-edit-note="${escapeHtml(note.id)}" aria-label="打开笔记：${escapeHtml(note.title)}"></button>
      </article>`;
  }

  function renderNotes() {
    const notes = filteredNotes();
    const grid = document.querySelector("#notes-grid");
    document.querySelector("#result-summary").textContent =
      `共 ${notes.length} 篇笔记${courseFilter.value !== "all" ? ` · ${courseFilter.value}` : ""}`;
    if (!notes.length) {
      const hasFilters =
        state.notes.length > 0 &&
        (librarySearch.value.trim() || courseFilter.value !== "all" || statusFilter.value !== "all");
      grid.innerHTML = `
        <div class="notes-empty">
          <div class="empty-art"><i></i><i></i><span>${hasFilters ? "?" : "＋"}</span></div>
          <h2>${hasFilters ? "没有找到匹配的笔记" : "笔记库还是空的"}</h2>
          <p>${hasFilters ? "尝试修改搜索词或筛选条件。" : "目前没有预填课程内容。你可以创建空白笔记，或先选择一套结构模板。"}</p>
          <button class="primary-button" type="button" ${hasFilters ? 'data-action="clear-filters"' : 'data-action="new-note"'}>
            ${hasFilters ? "清除筛选" : "创建第一篇笔记"}
          </button>
        </div>`;
      return;
    }
    grid.innerHTML = notes.map(noteCard).join("");
  }

  function renderTrash() {
    const container = document.querySelector("#trash-list");
    if (!state.trash.length) {
      container.innerHTML = `
        <div class="trash-empty">
          <div class="empty-art"><i></i><i></i><span>0</span></div>
          <h2>这里目前是空的</h2>
          <p>删除笔记后，它会暂时保存在这里，方便误删时恢复。</p>
        </div>`;
      return;
    }
    container.innerHTML = state.trash
      .map(
        (note) => `
          <article class="trash-item">
            <span>▤</span>
            <div>
              <strong>${escapeHtml(note.title)}</strong>
              <small>${escapeHtml(note.course || "未分类")} · 删除于 ${formatDate(note.deletedAt, true)}</small>
            </div>
            <div>
              <button type="button" data-action="restore-note" data-id="${escapeHtml(note.id)}">恢复</button>
              <button type="button" data-action="delete-forever" data-id="${escapeHtml(note.id)}">永久删除</button>
            </div>
          </article>`,
      )
      .join("");
  }

  function setDraftStatus(text, saved = false) {
    const element = document.querySelector("#draft-status");
    element.textContent = text;
    element.classList.toggle("saved", saved);
  }

  function readDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
      return draft && typeof draft === "object" ? draft : null;
    } catch {
      return null;
    }
  }

  function openNote(note = null, template = "blank", restoreDraft = true) {
    const draft = !note && restoreDraft ? readDraft() : null;
    document.querySelector("#note-id").value = note?.id || "";
    if (draft) document.querySelector("#note-id").value = draft.id || "";
    document.querySelector("#note-title-input").value = note?.title || draft?.title || "";
    document.querySelector("#note-course-input").value = note?.course || draft?.course || "";
    document.querySelector("#note-chapter-input").value = note?.chapter || draft?.chapter || "";
    document.querySelector("#note-status-input").value =
      note?.status || draft?.status || "learning";
    document.querySelector("#note-tags-input").value =
      note?.tags?.join(", ") || draft?.tags?.join(", ") || "";
    noteContent.value = note?.content ?? draft?.content ?? TEMPLATE_CONTENT[template] ?? "";
    document.querySelector("#editor-title-heading").textContent = note
      ? "编辑笔记"
      : draft
        ? "恢复未保存的草稿"
        : "新建笔记";
    document.querySelector("#editor-mode-label").textContent = note
      ? "EDIT NOTE"
      : draft
        ? "RECOVERED DRAFT"
        : "NEW NOTE";
    document.querySelector("#editor-delete-button").hidden = !note;
    document.querySelector("#editor-updated-at").textContent = note
      ? `最后更新 ${formatDate(note.updatedAt, true)}`
      : "";
    setEditorTab("write");
    editorDirty = false;
    setDraftStatus(
      note ? "已保存" : draft ? `已恢复 ${formatDate(draft.savedAt, true)} 的草稿` : "尚未保存",
      Boolean(note || draft),
    );
    noteDialog.classList.add("open");
    noteDialog.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    window.setTimeout(() => document.querySelector("#note-title-input").focus(), 80);
  }

  function closeNote() {
    const data = currentEditorData();
    const hasSomething =
      data.title || data.course || data.chapter || data.tags.length || data.content.trim();
    if (!hasSomething) {
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
    }
    noteDialog.classList.remove("open");
    noteDialog.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    editorDirty = false;
    clearTimeout(draftTimer);
  }

  function currentEditorData() {
    return {
      title: document.querySelector("#note-title-input").value.trim(),
      course: document.querySelector("#note-course-input").value.trim(),
      chapter: document.querySelector("#note-chapter-input").value.trim(),
      status: document.querySelector("#note-status-input").value,
      tags: document
        .querySelector("#note-tags-input")
        .value.split(/[,，]/)
        .map((tag) => tag.trim().replace(/^#/, ""))
        .filter(Boolean),
      content: noteContent.value,
    };
  }

  function saveDraft() {
    if (!editorDirty || !noteDialog.classList.contains("open")) return;
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          ...currentEditorData(),
          id: document.querySelector("#note-id").value,
          savedAt: new Date().toISOString(),
        }),
      );
      setDraftStatus("草稿已自动保存", true);
    } catch {}
  }

  function handleEditorInput() {
    editorDirty = true;
    setDraftStatus("有未保存的更改");
    clearTimeout(draftTimer);
    draftTimer = window.setTimeout(saveDraft, 700);
  }

  function saveNote() {
    const data = currentEditorData();
    if (!data.title) {
      showToast("请先填写笔记标题");
      document.querySelector("#note-title-input").focus();
      return;
    }
    const id = document.querySelector("#note-id").value;
    const existingIndex = state.notes.findIndex((note) => note.id === id);
    const now = new Date().toISOString();
    if (existingIndex >= 0) {
      state.notes[existingIndex] = {
        ...state.notes[existingIndex],
        ...data,
        updatedAt: now,
      };
    } else {
      state.notes.unshift({
        id: uid(),
        ...data,
        favorite: false,
        createdAt: now,
        updatedAt: now,
      });
    }
    saveState();
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
    renderAll();
    closeNote();
    showToast(existingIndex >= 0 ? "笔记已更新" : "笔记已创建");
    if (activeView === "overview") renderRecentNotes();
  }

  function editNote(id) {
    const note = state.notes.find((item) => item.id === id);
    if (note) openNote(note);
  }

  function moveToTrash(id) {
    const index = state.notes.findIndex((note) => note.id === id);
    if (index < 0) return;
    const [note] = state.notes.splice(index, 1);
    state.trash.unshift({ ...note, deletedAt: new Date().toISOString() });
    saveState();
    renderAll();
    closeNote();
    showToast("笔记已移到近期删除");
  }

  function openConfirm(message, callback, label = "确认删除") {
    document.querySelector("#confirm-message").textContent = message;
    document.querySelector("#confirm-action").textContent = label;
    confirmCallback = callback;
    confirmDialog.classList.add("open");
    confirmDialog.setAttribute("aria-hidden", "false");
  }

  function closeConfirm() {
    confirmDialog.classList.remove("open");
    confirmDialog.setAttribute("aria-hidden", "true");
    confirmCallback = null;
  }

  function toggleFavorite(id) {
    const note = state.notes.find((item) => item.id === id);
    if (!note) return;
    note.favorite = !note.favorite;
    saveState();
    renderNotes();
  }

  function restoreNote(id) {
    const index = state.trash.findIndex((note) => note.id === id);
    if (index < 0) return;
    const [note] = state.trash.splice(index, 1);
    delete note.deletedAt;
    state.notes.unshift(note);
    saveState();
    renderAll();
    showToast("笔记已恢复");
  }

  function deleteForever(id) {
    const note = state.trash.find((item) => item.id === id);
    if (!note) return;
    openConfirm(`“${note.title}”将被永久删除，此操作无法撤销。`, () => {
      state.trash = state.trash.filter((item) => item.id !== id);
      saveState();
      renderAll();
      closeConfirm();
      showToast("笔记已永久删除");
    });
  }

  function emptyTrash() {
    if (!state.trash.length) {
      showToast("近期删除中没有笔记");
      return;
    }
    openConfirm("将清空“近期删除”中的全部笔记，此操作无法撤销。", () => {
      state.trash = [];
      saveState();
      renderAll();
      closeConfirm();
      showToast("近期删除已清空");
    }, "全部清除");
  }

  function exportBackup() {
    const payload = {
      application: "人工智能课程学习笔记",
      version: 1,
      exportedAt: new Date().toISOString(),
      notes: state.notes,
      trash: state.trash,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `人工智能课程学习笔记-备份-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    showToast("备份文件已导出");
  }

  function importBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.notes)) throw new Error("invalid backup");
        const imported = data.notes.map((note) => ({
          ...note,
          id: note.id || uid(),
          tags: Array.isArray(note.tags) ? note.tags : [],
          favorite: Boolean(note.favorite),
          createdAt: note.createdAt || new Date().toISOString(),
          updatedAt: note.updatedAt || new Date().toISOString(),
        }));
        const existingIds = new Set(state.notes.map((note) => note.id));
        const appended = imported.filter((note) => !existingIds.has(note.id));
        state.notes = [...appended, ...state.notes];
        if (Array.isArray(data.trash)) {
          const existingTrashIds = new Set(state.trash.map((note) => note.id));
          state.trash = [
            ...data.trash.filter((note) => note.id && !existingTrashIds.has(note.id)),
            ...state.trash,
          ];
        }
        saveState();
        renderAll();
        showToast(`已导入 ${appended.length} 篇笔记`);
      } catch {
        showToast("导入失败：文件不是有效的笔记备份");
      } finally {
        backupInput.value = "";
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function clearAllData() {
    settingsDialog.close();
    openConfirm("这会清除当前浏览器中的全部笔记和删除记录。建议先导出备份。", () => {
      state = cloneDefaultState();
      saveState();
      applyTheme(state.settings.theme);
      renderAll();
      closeConfirm();
      showToast("本地笔记数据已清除");
    }, "清除全部数据");
  }

  function simpleMarkdown(markdown) {
    const codeBlocks = [];
    let source = escapeHtml(markdown).replace(/```([\s\S]*?)```/g, (_, code) => {
      codeBlocks.push(`<pre><code>${code.trim()}</code></pre>`);
      return `\u0000CODE${codeBlocks.length - 1}\u0000`;
    });

    source = source
      .replace(/^### (.*)$/gm, "<h3>$1</h3>")
      .replace(/^## (.*)$/gm, "<h2>$1</h2>")
      .replace(/^# (.*)$/gm, "<h1>$1</h1>")
      .replace(/^&gt; (.*)$/gm, "<blockquote>$1</blockquote>")
      .replace(/^- \[ \] (.*)$/gm, '<li class="task-item">☐ $1</li>')
      .replace(/^- \[x\] (.*)$/gim, '<li class="task-item">☑ $1</li>')
      .replace(/^- (.*)$/gm, "<li>$1</li>")
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/^---+$/gm, "<hr>");

    source = source.replace(/(?:^|\n)((?:<li[^>]*>.*<\/li>\n?)+)/g, "\n<ul>$1</ul>");
    source = source
      .split(/\n{2,}/)
      .map((block) => {
        const trimmed = block.trim();
        if (!trimmed) return "";
        if (/^<(h[1-3]|ul|pre|blockquote|hr)/.test(trimmed)) return trimmed;
        return `<p>${trimmed.replace(/\n/g, "<br>")}</p>`;
      })
      .join("");

    return source.replace(/\u0000CODE(\d+)\u0000/g, (_, index) => codeBlocks[Number(index)]);
  }

  function setEditorTab(tab) {
    document.querySelectorAll("[data-editor-tab]").forEach((button) => {
      const active = button.dataset.editorTab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    const previewMode = tab === "preview";
    noteContent.hidden = previewMode;
    markdownPreview.hidden = !previewMode;
    if (previewMode) {
      markdownPreview.innerHTML = noteContent.value.trim()
        ? simpleMarkdown(noteContent.value)
        : '<p class="preview-empty">笔记正文还是空白，切换到“编写”开始记录。</p>';
    }
  }

  function insertTemplateStructure() {
    if (noteContent.value.trim() && !window.confirm("正文已有内容，仍要追加课堂笔记模板结构吗？")) {
      return;
    }
    const insertion = noteContent.value.trim()
      ? `\n\n${TEMPLATE_CONTENT.class}`
      : TEMPLATE_CONTENT.class;
    noteContent.value += insertion;
    noteContent.focus();
    handleEditorInput();
  }

  function clearFilters() {
    librarySearch.value = "";
    courseFilter.value = "all";
    statusFilter.value = "all";
    renderNotes();
  }

  document.addEventListener("click", (event) => {
    const viewButton = event.target.closest("[data-view]");
    if (viewButton) {
      switchView(viewButton.dataset.view);
      return;
    }

    const noteButton = event.target.closest("[data-edit-note]");
    if (noteButton) {
      editNote(noteButton.dataset.editNote);
      return;
    }

    const templateButton = event.target.closest("[data-template]");
    if (templateButton) {
      openNote(null, templateButton.dataset.template, false);
      return;
    }

    const courseButton = event.target.closest("[data-course]");
    if (courseButton) {
      switchView("notes");
      courseFilter.value = courseButton.dataset.course;
      renderNotes();
      return;
    }

    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;
    const action = actionButton.dataset.action;

    if (action === "new-note") openNote();
    if (action === "close-note") closeNote();
    if (action === "save-note") saveNote();
    if (action === "toggle-theme") {
      applyTheme(root.dataset.theme === "dark" ? "light" : "dark");
      saveState();
    }
    if (action === "toggle-sidebar") {
      sidebar.classList.contains("open") ? closeSidebar() : openSidebar();
    }
    if (action === "global-search") {
      switchView("notes", { focusSearch: true });
      librarySearch.focus();
    }
    if (action === "favorite") toggleFavorite(actionButton.dataset.id);
    if (action === "restore-note") restoreNote(actionButton.dataset.id);
    if (action === "delete-forever") deleteForever(actionButton.dataset.id);
    if (action === "empty-trash") emptyTrash();
    if (action === "cancel-confirm") closeConfirm();
    if (action === "export") exportBackup();
    if (action === "import") backupInput.click();
    if (action === "settings") settingsDialog.showModal();
    if (action === "close-settings") settingsDialog.close();
    if (action === "clear-all") clearAllData();
    if (action === "insert-template") insertTemplateStructure();
    if (action === "clear-filters") clearFilters();
    if (action === "delete-current-note") {
      const id = document.querySelector("#note-id").value;
      const note = state.notes.find((item) => item.id === id);
      if (note) {
        openConfirm(`将“${note.title}”移到近期删除？`, () => {
          closeConfirm();
          moveToTrash(id);
        });
      }
    }
  });

  document.querySelector("#confirm-action").addEventListener("click", () => {
    if (typeof confirmCallback === "function") confirmCallback();
  });

  document.querySelectorAll("[data-editor-tab]").forEach((button) => {
    button.addEventListener("click", () => setEditorTab(button.dataset.editorTab));
  });

  noteForm.addEventListener("input", handleEditorInput);
  noteForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveNote();
  });
  backupInput.addEventListener("change", () => importBackup(backupInput.files[0]));
  librarySearch.addEventListener("input", renderNotes);
  courseFilter.addEventListener("change", renderNotes);
  statusFilter.addEventListener("change", renderNotes);
  sortFilter.addEventListener("change", renderNotes);

  document.addEventListener("keydown", (event) => {
    const isTyping =
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement ||
      event.target?.isContentEditable;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      switchView("notes", { focusSearch: true });
    }
    if (
      event.key.toLowerCase() === "n" &&
      !isTyping &&
      !noteDialog.classList.contains("open")
    ) {
      event.preventDefault();
      openNote();
    }
    if (event.key === "Escape") {
      if (confirmDialog.classList.contains("open")) closeConfirm();
      else if (noteDialog.classList.contains("open")) closeNote();
      else closeSidebar();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && noteDialog.classList.contains("open")) {
      event.preventDefault();
      saveNote();
    }
  });

  window.addEventListener("hashchange", () => {
    const requested = location.hash.replace("#", "");
    if (["overview", "notes", "templates", "trash"].includes(requested)) {
      switchView(requested, { keepScroll: true });
    }
  });

  const initialView = location.hash.replace("#", "");
  activeView = ["overview", "notes", "templates", "trash"].includes(initialView)
    ? initialView
    : "overview";
  applyTheme(state.settings.theme || "light");
  switchView(activeView, { keepScroll: true });
  renderAll();
  if (readDraft()) {
    window.setTimeout(() => showToast("发现未保存的草稿，新建笔记时可继续编辑"), 500);
  }
})();
