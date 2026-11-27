import "./style.css";
import { solve, SolveError } from "./claude.js";
import { fileToBlocks } from "./extract.js";
import { escapeHtml, inlineHtml, stripInline } from "./inline.js";

const $ = (id) => document.getElementById(id);
const MAX_TOTAL_MB = 30;

// ---------------- хранение настроек ----------------
const store = {
  get(k, d = "") {
    try {
      return localStorage.getItem("uroki." + k) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem("uroki." + k, v);
    } catch {}
  },
};

const settingsFields = { apiKey: "", model: "claude-opus-5-5", effort: "medium", baseURL: "" };
const profileFields = ["studentName", "studentGroup", "school", "teacher", "city"];

function loadSettings() {
  for (const [k, d] of Object.entries(settingsFields)) $(k).value = store.get(k, d);
  for (const k of profileFields) $(k).value = store.get(k);
  $("titlePage").checked = store.get("titlePage") === "1";
}
function saveSettings() {
  for (const k of Object.keys(settingsFields)) store.set(k, $(k).value.trim());
}
function saveProfile() {
  for (const k of profileFields) store.set(k, $(k).value.trim());
  store.set("titlePage", $("titlePage").checked ? "1" : "0");
}

// ---------------- файлы ----------------
let files = [];

function renderFiles() {
  const ul = $("fileList");
  ul.innerHTML = "";
  files.forEach((f, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span class="file-ico">${iconFor(f.name)}</span><span class="fname">${escapeHtml(f.name)}</span><span class="muted small">${fmtSize(f.size)}</span>`;
    const rm = document.createElement("button");
    rm.className = "x";
    rm.textContent = "✕";
    rm.title = "Убрать";
    rm.onclick = () => {
      files.splice(i, 1);
      renderFiles();
    };
    li.appendChild(rm);
    ul.appendChild(li);
  });
}

function iconFor(name) {
  const e = name.toLowerCase().split(".").pop();
  if (e === "pdf") return "📕";
  if (["doc", "docx", "rtf"].includes(e)) return "📘";
  if (["ppt", "pptx"].includes(e)) return "📙";
  if (["xls", "xlsx", "csv", "ods"].includes(e)) return "📗";
  if (["jpg", "jpeg", "png", "webp", "heic", "heif", "gif", "bmp"].includes(e)) return "🖼️";
  return "📄";
}
const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + " МБ" : Math.max(1, Math.round(b / 1024)) + " КБ");

function addFiles(list) {
  for (const f of list) {
    if (!files.some((x) => x.name === f.name && x.size === f.size)) files.push(f);
  }
  renderFiles();
}

const drop = $("drop");
drop.onclick = () => $("fileInput").click();
drop.onkeydown = (e) => (e.key === "Enter" || e.key === " ") && $("fileInput").click();
$("fileInput").onchange = (e) => {
  addFiles(e.target.files);
  e.target.value = "";
};
["dragenter", "dragover"].forEach((ev) =>
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add("over");
  })
);
["dragleave", "drop"].forEach((ev) =>
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.remove("over");
  })
);
drop.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));
document.addEventListener("paste", (e) => {
  const pasted = [...(e.clipboardData?.files || [])];
  if (pasted.length) addFiles(pasted);
});

// ---------------- UI состояния ----------------
function showError(msg) {
  $("error").textContent = msg;
  $("error").hidden = !msg;
}
function setBusy(busy) {
  $("progressCard").hidden = !busy;
  $("solveBtn").disabled = busy;
  $("followBtn").disabled = busy;
  if (busy) {
    $("progressTitle").textContent = "Читаю задание…";
    $("progressSub").textContent = "Обычно это занимает 1–5 минут";
    $("barFill").style.width = "5%";
    $("progressCard").scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function onProgress({ phase, chars }) {
  if (phase === "thinking") {
    $("progressTitle").textContent = "Решаю задание…";
    $("barFill").style.width = "20%";
  } else {
    $("progressTitle").textContent = "Оформляю ответ…";
    $("progressSub").textContent = `Написано ${chars.toLocaleString("ru-RU")} символов`;
    const pct = 25 + 70 * (1 - Math.exp(-chars / 15000));
    $("barFill").style.width = pct.toFixed(1) + "%";
  }
}

// ---------------- основная логика ----------------
let history = []; // сообщения для Claude (для доработок)
let current = null; // { result, blob, fileName }
let controller = null;

function profile() {
  return {
    titlePage: $("titlePage").checked,
    name: $("studentName").value.trim(),
    group: $("studentGroup").value.trim(),
    school: $("school").value.trim(),
    teacher: $("teacher").value.trim(),
    city: $("city").value.trim(),
  };
}

function buildInstruction() {
  const lines = [];
  const task = $("taskText").value.trim();
  lines.push(task ? `Указания пользователя:\n${task}` : "Пользователь не написал отдельных указаний — найди задание в приложенных материалах и выполни его.");
  const fmt = $("format").value;
  if (fmt !== "auto") lines.push(`Обязательный формат результата: ${fmt}.`);
  const level = $("level").value;
  if (level) lines.push(`Уровень обучения: ${level}.`);
  const p = profile();
  if (p.name || p.group) lines.push(`Ученик: ${[p.name, p.group].filter(Boolean).join(", ")}.`);
  return lines.join("\n\n");
}

function ensureKey() {
  if (!$("apiKey").value.trim()) {
    $("settings").showModal();
    return false;
  }
  return true;
}

async function run(messages) {
  showError("");
  if (!ensureKey()) return;
  setBusy(true);
  controller = new AbortController();
  try {
    const { result, assistantContent, usage } = await solve({
      apiKey: $("apiKey").value.trim(),
      baseURL: $("baseURL").value.trim(),
      model: $("model").value,
      effort: $("effort").value,
      messages,
      onProgress,
      signal: controller.signal,
    });
    $("barFill").style.width = "100%";
    $("progressTitle").textContent = "Собираю файл…";
    const fmt = $("format").value !== "auto" && messages.length === 1 ? $("format").value : result.format;
    result.format = fmt;
    const blob = await buildFile(result);
    history = [...messages, { role: "assistant", content: assistantContent }];
    const fileName = safeName(result.file_name || result.title || "Домашнее задание") + "." + fmt;
    current = { result, blob, fileName };
    showResult(usage);
  } catch (err) {
    console.error(err);
    showError(err instanceof SolveError ? err.message : "Ошибка: " + (err?.message || err));
  } finally {
    controller = null;
    setBusy(false);
  }
}

async function buildFile(result) {
  const info = profile();
  if (result.format === "pptx") {
    const { buildPptx } = await import("./render-pptx.js");
    return buildPptx(result, info);
  }
  if (result.format === "xlsx") {
    const { buildXlsx } = await import("./render-xlsx.js");
    return buildXlsx(result);
  }
  const { buildDocx } = await import("./render-docx.js");
  return buildDocx(result, info);
}

function safeName(s) {
  return String(s)
    .replace(/[–—−]/g, "-")
    .replace(/[«»„“”]/g, "")
    .replace(/[^\p{L}\p{N} ._()\-,!№+]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Домашнее задание";
}

$("solveBtn").onclick = async () => {
  saveProfile();
  const task = $("taskText").value.trim();
  if (!files.length && !task) {
    showError("Загрузите файл с заданием или напишите задание в поле.");
    return;
  }
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > MAX_TOTAL_MB * 1048576) {
    showError(`Слишком большие файлы (${fmtSize(total)}). Максимум — около ${MAX_TOTAL_MB} МБ.`);
    return;
  }
  if (!ensureKey()) return;

  const content = [];
  try {
    for (const f of files) content.push(...(await fileToBlocks(f)));
  } catch (err) {
    showError(err.message);
    return;
  }
  content.push({ type: "text", text: buildInstruction() });
  await run([{ role: "user", content }]);
};

$("followBtn").onclick = async () => {
  const text = $("followText").value.trim();
  if (!text || !history.length) return;
  const fmt = $("format").value;
  const extra = fmt !== "auto" ? ` (формат: ${fmt})` : "";
  await run([
    ...history,
    { role: "user", content: [{ type: "text", text: `Доработай работу${extra}: ${text}\n\nВерни полностью обновлённую версию в том же JSON-формате.` }] },
  ]);
  $("followText").value = "";
};

$("cancelBtn").onclick = () => controller?.abort();

$("newBtn").onclick = () => {
  files = [];
  history = [];
  current = null;
  renderFiles();
  $("taskText").value = "";
  $("resultCard").hidden = true;
  window.scrollTo({ top: 0, behavior: "smooth" });
};

$("downloadBtn").onclick = () => {
  if (!current) return;
  const url = URL.createObjectURL(current.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = current.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

// ---------------- результат и предпросмотр ----------------
const LABELS = { docx: "Word", pptx: "PowerPoint", xlsx: "Excel" };

function showResult() {
  const { result, blob, fileName } = current;
  $("understood").innerHTML = result.understood_task ? `<b>Задание:</b> ${inlineHtml(result.understood_task)}` : "";
  $("explanation").innerHTML = result.explanation ? inlineHtml(result.explanation).replace(/\n/g, "<br>") : "";
  $("fileBadge").textContent = result.format.toUpperCase();
  $("fileBadge").dataset.fmt = result.format;
  $("fileName").textContent = fileName;
  let count = "";
  if (result.format === "pptx") count = `${result.slides?.length || 0} слайдов · `;
  $("fileInfo").textContent = `${LABELS[result.format]} · ${count}${fmtSize(blob.size)}`;
  $("preview").innerHTML = previewHtml(result);
  $("resultCard").hidden = false;
  $("resultCard").scrollIntoView({ behavior: "smooth", block: "start" });
}

function tableHtml(rows) {
  if (!rows?.length) return "";
  return `<div class="tbl-wrap"><table>${rows
    .map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${inlineHtml(c)}</th>` : `<td>${inlineHtml(c)}</td>`)).join("")}</tr>`)
    .join("")}</table></div>`;
}
const listHtml = (items, tag = "ul") => (items?.length ? `<${tag}>${items.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</${tag}>` : "");

function previewHtml(r) {
  if (r.format === "pptx") {
    return (r.slides || [])
      .map(
        (s, i) => `<div class="slide-prev slide-${s.layout}">
          <div class="slide-num">${i + 1}</div>
          <div class="slide-title">${escapeHtml(stripInline(s.title))}</div>
          ${s.subtitle ? `<div class="slide-sub">${escapeHtml(stripInline(s.subtitle))}</div>` : ""}
          ${s.quote ? `<blockquote>${inlineHtml(s.quote)}</blockquote>` : ""}
          ${listHtml(s.bullets)}
          ${s.layout === "two_columns" ? `<div class="cols"><div><b>${inlineHtml(s.left_title)}</b>${listHtml(s.left_bullets)}</div><div><b>${inlineHtml(s.right_title)}</b>${listHtml(s.right_bullets)}</div></div>` : ""}
          ${tableHtml(s.table_rows)}
          ${s.notes ? `<details class="notes"><summary>Текст выступления</summary>${inlineHtml(s.notes)}</details>` : ""}
        </div>`
      )
      .join("");
  }
  if (r.format === "xlsx") {
    return (r.sheets || []).map((s) => `<h4>${escapeHtml(s.name)}</h4>${tableHtml(s.rows)}`).join("");
  }
  const parts = [`<h1>${inlineHtml(r.title)}</h1>`];
  if (r.subtitle) parts.push(`<p class="center"><i>${inlineHtml(r.subtitle)}</i></p>`);
  for (const b of r.document || []) {
    switch (b.kind) {
      case "heading1": parts.push(`<h2>${inlineHtml(b.text)}</h2>`); break;
      case "heading2": parts.push(`<h3>${inlineHtml(b.text)}</h3>`); break;
      case "heading3": parts.push(`<h4>${inlineHtml(b.text)}</h4>`); break;
      case "bullets": parts.push(listHtml(b.items)); break;
      case "numbered": parts.push(listHtml(b.items, "ol")); break;
      case "table": parts.push(tableHtml(b.rows)); break;
      case "formula": parts.push(`<p class="formula">${inlineHtml(b.text)}</p>`); break;
      case "quote": parts.push(`<blockquote>${inlineHtml(b.text)}</blockquote>`); break;
      case "page_break": parts.push("<hr>"); break;
      default: parts.push(`<p>${inlineHtml(b.text)}</p>`);
    }
  }
  return `<div class="doc-prev">${parts.join("")}</div>`;
}

// ---------------- настройки ----------------
$("settingsBtn").onclick = () => $("settings").showModal();
$("saveSettings").onclick = () => saveSettings();
$("settings").addEventListener("close", saveSettings);

loadSettings();
if (!$("apiKey").value) setTimeout(() => $("settings").showModal(), 300);
