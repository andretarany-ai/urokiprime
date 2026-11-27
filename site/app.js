// Uroki Prime — фронтенд. Задание отправляется в репозиторий GitHub (файлы в ветку inbox + issue),
// там его решает Claude Code (workflow solve.yml), а сайт ждёт ответа и даёт скачать файл.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var MAX_FILE_MB = 25;
  var MAX_IMAGE_SIDE = 2000;
  var POLL_MS = 8000;

  // ---------- хранение ----------
  function sget(k, d) { try { var v = localStorage.getItem("uroki." + k); return v === null ? (d || "") : v; } catch (e) { return d || ""; } }
  function sset(k, v) { try { localStorage.setItem("uroki." + k, v); } catch (e) {} }

  function defaultRepo() {
    var h = location.hostname;
    if (/\.github\.io$/.test(h)) {
      var name = location.pathname.split("/").filter(Boolean)[0] || "urokiprime";
      return h.split(".")[0] + "/" + name;
    }
    return "andretarany-ai/urokiprime";
  }

  var profileFields = ["studentName", "studentGroup", "school", "teacher", "city"];
  function loadSettings() {
    $("ghToken").value = sget("ghToken");
    $("repo").value = sget("repo", defaultRepo());
    profileFields.forEach(function (k) { $(k).value = sget(k); });
    $("titlePage").checked = sget("titlePage") === "1";
    updateRepoName();
  }
  function saveSettings() {
    sset("ghToken", $("ghToken").value.trim());
    sset("repo", $("repo").value.trim());
    updateRepoName();
  }
  function saveProfile() {
    profileFields.forEach(function (k) { sset(k, $(k).value.trim()); });
    sset("titlePage", $("titlePage").checked ? "1" : "0");
  }
  function updateRepoName() {
    var r = repo().split("/")[1] || "urokiprime";
    Array.prototype.forEach.call(document.querySelectorAll(".repoName"), function (el) { el.textContent = r; });
  }
  function token() { return sget("ghToken"); }
  function repo() { return sget("repo", defaultRepo()); }

  // ---------- GitHub API ----------
  function gh(method, path, body, accept) {
    return fetch("https://api.github.com" + path, {
      method: method,
      headers: {
        Authorization: "Bearer " + token(),
        Accept: accept || "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    }).then(function (res) {
      if (res.status === 401) throw new Error("GitHub-токен не подходит или истёк. Обновите его в настройках ⚙️.");
      if (res.status === 403 || res.status === 404) {
        return res.text().then(function (t) {
          if (res.status === 404 && method === "GET" && /\/git\/ref\//.test(path)) return null;
          throw new Error("Нет доступа к репозиторию " + repo() + ". Проверьте, что у токена выбран этот репозиторий и права Contents и Issues — Read and write. (" + res.status + ")");
        });
      }
      if (!res.ok) return res.text().then(function (t) { throw new Error("GitHub ответил ошибкой " + res.status + ": " + t.slice(0, 200)); });
      if (accept === "application/vnd.github.raw") return res.blob();
      return res.status === 204 ? null : res.json();
    });
  }
  function encPath(p) { return p.split("/").map(encodeURIComponent).join("/"); }

  // ---------- файлы ----------
  var files = [];
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + " МБ" : Math.max(1, Math.round(b / 1024)) + " КБ"; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function iconFor(name) {
    var e = name.toLowerCase().split(".").pop();
    if (e === "pdf") return "📕";
    if (/^(docx?|rtf)$/.test(e)) return "📘";
    if (/^pptx?$/.test(e)) return "📙";
    if (/^(xlsx?|csv|ods)$/.test(e)) return "📗";
    if (/^(jpe?g|png|webp|heic|heif|gif|bmp)$/.test(e)) return "🖼️";
    return "📄";
  }
  function renderFiles() {
    var ul = $("fileList");
    ul.innerHTML = "";
    files.forEach(function (f, i) {
      var li = document.createElement("li");
      li.innerHTML = '<span class="file-ico">' + iconFor(f.name) + '</span><span class="fname">' + esc(f.name) + '</span><span class="muted small">' + fmtSize(f.size) + "</span>";
      var rm = document.createElement("button");
      rm.className = "x"; rm.textContent = "✕"; rm.title = "Убрать";
      rm.onclick = function () { files.splice(i, 1); renderFiles(); };
      li.appendChild(rm);
      ul.appendChild(li);
    });
  }
  function addFiles(list) {
    Array.prototype.forEach.call(list, function (f) {
      if (!files.some(function (x) { return x.name === f.name && x.size === f.size; })) files.push(f);
    });
    renderFiles();
  }
  var drop = $("drop");
  drop.onclick = function () { $("fileInput").click(); };
  drop.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") $("fileInput").click(); };
  $("fileInput").onchange = function (e) { addFiles(e.target.files); e.target.value = ""; };
  ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
  ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
  drop.addEventListener("drop", function (e) { addFiles(e.dataTransfer.files); });

  function safeFileName(name, i) {
    var clean = name.replace(/[–—]/g, "-").replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/_+/g, "_").slice(-80);
    return (i + 1) + "-" + (clean || "file");
  }

  // Большие фото уменьшаем и перекодируем в JPEG (заодно HEIC → JPEG).
  function prepareFile(f) {
    var isImage = /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp|bmp)$/i.test(f.name);
    if (!isImage || !window.createImageBitmap) return Promise.resolve(f);
    return createImageBitmap(f).then(function (bmp) {
      var scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bmp.width, bmp.height));
      if (scale === 1 && /jpe?g|png/.test(f.type) && f.size < 3 * 1048576) return f;
      var c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (resolve) {
        c.toBlob(function (b) { resolve(b ? new File([b], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : f); }, "image/jpeg", 0.88);
      });
    }).catch(function () { return f; });
  }

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(",")[1]); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }

  function ensureInbox() {
    var r = repo();
    return gh("GET", "/repos/" + r + "/git/ref/heads/inbox").then(function (ref) {
      if (ref) return;
      return gh("GET", "/repos/" + r).then(function (info) {
        return gh("GET", "/repos/" + r + "/git/ref/heads/" + encodeURIComponent(info.default_branch));
      }).then(function (main) {
        return gh("POST", "/repos/" + r + "/git/refs", { ref: "refs/heads/inbox", sha: main.object.sha });
      });
    });
  }

  // ---------- UI ----------
  function showError(msg) { $("error").textContent = msg || ""; $("error").hidden = !msg; }
  function setProgress(title, pct, sub) {
    $("progressCard").hidden = false;
    $("progressTitle").textContent = title;
    if (sub) $("progressSub").textContent = sub;
    $("barFill").style.width = pct + "%";
  }
  function busy(b) { $("solveBtn").disabled = b; $("followBtn").disabled = b; }

  function needToken() {
    if (!token()) { $("settings").showModal(); return true; }
    return false;
  }

  // ---------- отправка ----------
  function buildBody(folder, uploaded) {
    var p = [];
    p.push("### Задание\n\n" + ($("taskText").value.trim() || "_Найди задание в приложенных файлах и выполни его._"));
    p.push("### Формат результата\n\n" + $("format").value);
    p.push("### Уровень\n\n" + $("level").value);
    p.push("### Титульный лист\n\n- [" + ($("titlePage").checked ? "x" : " ") + "] Добавить титульный лист (для Word)");
    var info = [
      ["Ф.И.О.", $("studentName").value], ["Класс", $("studentGroup").value], ["Школа", $("school").value],
      ["Учитель", $("teacher").value], ["Город", $("city").value],
    ].filter(function (x) { return x[1].trim(); }).map(function (x) { return x[0] + ": " + x[1].trim(); });
    p.push("### Данные для титульного листа\n\n" + (info.join("\n") || "_No response_"));
    if (uploaded.length) {
      p.push("### Файлы\n\n" + uploaded.map(function (n) { return "- `" + n + "`"; }).join("\n") + "\n\n<!-- uroki-inbox: " + folder + " -->");
    }
    p.push("<sub>Отправлено с сайта Uroki Prime</sub>");
    return p.join("\n\n");
  }

  function makeTitle() {
    var t = $("taskText").value.trim().replace(/\s+/g, " ");
    if (!t && files.length) t = files.map(function (f) { return f.name; }).join(", ");
    return "Задание: " + (t.length > 70 ? t.slice(0, 70) + "…" : t || "без описания");
  }

  $("solveBtn").onclick = function () {
    saveProfile();
    showError("");
    if (!files.length && !$("taskText").value.trim()) { showError("Добавьте файл с заданием или напишите задание в поле."); return; }
    var big = files.filter(function (f) { return f.size > MAX_FILE_MB * 1048576; });
    if (big.length) { showError("Файл «" + big[0].name + "» больше " + MAX_FILE_MB + " МБ."); return; }
    if (needToken()) return;

    var r = repo();
    var folder = "tasks/" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + Math.random().toString(36).slice(2, 6);
    var uploaded = [];
    busy(true);
    $("resultCard").hidden = true;
    setProgress("Отправляю файлы…", 5, "Обычно решение занимает 2–10 минут. Страницу можно закрыть — результат появится в «Мои задания».");
    $("progressCard").scrollIntoView({ behavior: "smooth", block: "center" });

    var chain = files.length ? ensureInbox() : Promise.resolve();
    files.forEach(function (f, i) {
      chain = chain.then(function () {
        setProgress("Отправляю файлы… (" + (i + 1) + " из " + files.length + ")", 5 + Math.round((15 * i) / files.length));
        return prepareFile(f);
      }).then(function (pf) {
        var name = safeFileName(pf.name, i);
        return toBase64(pf).then(function (b64) {
          return gh("PUT", "/repos/" + r + "/contents/" + encPath(folder + "/" + name), {
            message: "Файл задания: " + name, content: b64, branch: "inbox",
          });
        }).then(function () { uploaded.push(name); });
      });
    });
    chain.then(function () {
      setProgress("Создаю задание…", 20);
      return gh("POST", "/repos/" + r + "/issues", { title: makeTitle(), body: buildBody(folder, uploaded) });
    }).then(function (issue) {
      files = []; renderFiles(); $("taskText").value = "";
      track(issue.number, new Date(issue.created_at).getTime());
      loadHistory();
    }).catch(function (e) {
      $("progressCard").hidden = true;
      showError(e.message);
      busy(false);
    });
  };

  // ---------- отслеживание ----------
  var current = { issue: null, since: 0, timer: null };

  function parseResult(body) {
    var m = /<!-- uroki-result: (\{[\s\S]*?\}) -->/.exec(body || "");
    if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  }
  function cleanSummary(body) {
    return (body || "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/^##.*$/m, "")
      .replace(/^###.*Скачать.*$/gm, "")
      .replace(/^---[\s\S]*$/m, "")
      .trim();
  }
  function mdLite(s) {
    return esc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\*([^*\s][^*]*?)\*/g, "<i>$1</i>").replace(/\n/g, "<br>");
  }

  function track(num, since) {
    clearTimeout(current.timer);
    current = { issue: num, since: since - 5000, timer: null };
    busy(true);
    $("resultCard").hidden = true;
    var link = $("logLink");
    link.href = "https://github.com/" + repo() + "/issues/" + num;
    link.textContent = "Задание #" + num + " на GitHub";
    link.hidden = false;
    setProgress("Ждём, пока Claude Code возьмётся за работу…", 25);
    poll();
  }

  function poll() {
    var num = current.issue;
    gh("GET", "/repos/" + repo() + "/issues/" + num + "/comments?per_page=100").then(function (comments) {
      if (num !== current.issue) return;
      var fresh = comments.filter(function (c) { return new Date(c.created_at).getTime() >= current.since && c.user && c.user.type === "Bot"; });
      var last = fresh[fresh.length - 1];
      if (last && parseResult(last.body)) return showResult(num, last.body);
      if (last && /^❌/.test(last.body)) {
        $("progressCard").hidden = true;
        showResultError(num, last.body);
        return;
      }
      var started = fresh.some(function (c) { return /^⏳/.test(c.body); });
      var elapsed = (Date.now() - current.since) / 1000;
      if (started) setProgress("Claude Code решает задание…", Math.min(92, 35 + elapsed / 8), null);
      else if (elapsed > 180) setProgress("Задание ещё не запустилось…", 30, "Если долго ничего не происходит — проверьте вкладку Actions в репозитории и секрет CLAUDE_CODE_OAUTH_TOKEN.");
      current.timer = setTimeout(poll, POLL_MS);
    }).catch(function (e) {
      setProgress("Нет связи с GitHub, пробую снова…", 30, e.message);
      current.timer = setTimeout(poll, POLL_MS * 2);
    });
  }

  function showResult(num, body) {
    var res = parseResult(body);
    $("progressCard").hidden = true;
    busy(false);
    $("resultTitle").textContent = "2. Готово — задание #" + num;
    var box = $("downloads");
    box.innerHTML = "";
    res.files.forEach(function (path) {
      var name = path.split("/").pop();
      var ext = name.split(".").pop();
      var row = document.createElement("div");
      row.className = "download";
      row.innerHTML = '<div class="file-badge" data-fmt="' + esc(ext) + '">' + esc(ext.toUpperCase()) + '</div><div class="file-meta"><div class="file-name">' + esc(name) + "</div></div>";
      var btn = document.createElement("button");
      btn.className = "primary";
      btn.textContent = "⬇️ Скачать";
      btn.onclick = function () { download(res.sha, path, name, btn); };
      row.appendChild(btn);
      box.appendChild(row);
    });
    $("summary").innerHTML = mdLite(cleanSummary(body));
    $("resultCard").hidden = false;
    $("resultCard").scrollIntoView({ behavior: "smooth", block: "start" });
    loadHistory();
  }

  function showResultError(num, body) {
    busy(false);
    $("resultTitle").textContent = "Не получилось — задание #" + num;
    $("downloads").innerHTML = "";
    $("summary").innerHTML = mdLite(body.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")) +
      '<br><a target="_blank" rel="noopener" href="https://github.com/' + esc(repo()) + "/issues/" + num + '">Открыть на GitHub</a>';
    $("resultCard").hidden = false;
    loadHistory();
  }

  function download(sha, path, name, btn) {
    var old = btn.textContent;
    btn.disabled = true; btn.textContent = "Скачиваю…";
    gh("GET", "/repos/" + repo() + "/contents/" + encPath(path) + "?ref=" + sha, null, "application/vnd.github.raw").then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    }).catch(function (e) { alert(e.message); }).then(function () { btn.disabled = false; btn.textContent = old; });
  }

  $("followBtn").onclick = function () {
    var text = $("followText").value.trim();
    if (!text || !current.issue) return;
    var num = current.issue;
    busy(true);
    gh("POST", "/repos/" + repo() + "/issues/" + num + "/comments", { body: text }).then(function (c) {
      $("followText").value = "";
      track(num, new Date(c.created_at).getTime());
    }).catch(function (e) { busy(false); alert(e.message); });
  };

  $("newBtn").onclick = function () {
    clearTimeout(current.timer);
    current = { issue: null, since: 0, timer: null };
    $("resultCard").hidden = true;
    $("progressCard").hidden = true;
    busy(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // ---------- история ----------
  function loadHistory() {
    var ul = $("history");
    if (!token()) { ul.innerHTML = '<li class="muted small">Укажите GitHub-токен в настройках ⚙️.</li>'; return; }
    gh("GET", "/repos/" + repo() + "/issues?state=all&per_page=20").then(function (issues) {
      issues = issues.filter(function (i) { return !i.pull_request; });
      if (!issues.length) { ul.innerHTML = '<li class="muted small">Пока пусто.</li>'; return; }
      ul.innerHTML = "";
      issues.forEach(function (i) {
        var li = document.createElement("li");
        var d = new Date(i.created_at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
        li.innerHTML = '<span class="h-title">' + esc(i.title.replace(/^Задание:\s*/, "")) + '</span><span class="muted small">#' + i.number + " · " + d + "</span>";
        li.onclick = function () { openIssue(i.number); };
        ul.appendChild(li);
      });
    }).catch(function (e) { ul.innerHTML = '<li class="error">' + esc(e.message) + "</li>"; });
  }

  function openIssue(num) {
    clearTimeout(current.timer);
    gh("GET", "/repos/" + repo() + "/issues/" + num + "/comments?per_page=100").then(function (comments) {
      current = { issue: num, since: 0, timer: null };
      var bots = comments.filter(function (c) { return c.user && c.user.type === "Bot"; });
      var lastUser = comments.filter(function (c) { return !(c.user && c.user.type === "Bot"); }).pop();
      var last = bots[bots.length - 1];
      var pending = lastUser && (!last || new Date(lastUser.created_at) > new Date(last.created_at));
      if (last && parseResult(last.body) && !pending) return showResult(num, last.body);
      if (last && /^❌/.test(last.body) && !pending) { $("progressCard").hidden = true; return showResultError(num, last.body); }
      var since = lastUser ? new Date(lastUser.created_at).getTime() : Date.now() - 3600 * 1000;
      track(num, since);
    }).catch(function (e) { alert(e.message); });
  }

  // ---------- настройки ----------
  $("settingsBtn").onclick = function () { $("settings").showModal(); };
  $("saveSettings").onclick = function () { saveSettings(); };
  $("settings").addEventListener("close", function () { saveSettings(); loadHistory(); });

  loadSettings();
  loadHistory();
  if (!token()) setTimeout(function () { $("settings").showModal(); }, 300);
})();
