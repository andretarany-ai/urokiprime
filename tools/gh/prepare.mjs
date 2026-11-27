#!/usr/bin/env node
// Готовит папку work/ для Claude Code: текст issue с комментариями и приложенные файлы.
// Переменные окружения: GITHUB_TOKEN, GITHUB_REPOSITORY, ISSUE_NUMBER.
import fs from "node:fs";
import path from "node:path";

const { GITHUB_TOKEN, GITHUB_REPOSITORY: repo, ISSUE_NUMBER: num } = process.env;
const api = (p) =>
  fetch(`https://api.github.com/repos/${repo}${p}`, {
    headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
  }).then((r) => {
    if (!r.ok) throw new Error(`GitHub API ${p}: ${r.status}`);
    return r.json();
  });

const TRUSTED = ["OWNER", "MEMBER", "COLLABORATOR"];
const issue = await api(`/issues/${num}`);
const comments = [];
for (let page = 1; ; page++) {
  const batch = await api(`/issues/${num}/comments?per_page=100&page=${page}`);
  comments.push(...batch);
  if (batch.length < 100) break;
}
const userComments = comments.filter((c) => c.user?.type !== "Bot" && TRUSTED.includes(c.author_association));

fs.mkdirSync("work/input", { recursive: true });
fs.mkdirSync("work/output", { recursive: true });

let md = `# ${issue.title}\n\n${issue.body || ""}\n`;
userComments.forEach((c, i) => {
  md += `\n\n---\n## Комментарий ${i + 1} (${c.created_at})\n\n${c.body || ""}\n`;
});
fs.writeFileSync("work/task.md", md);

// ---- скачиваем вложения ----
const URL_RE = /https:\/\/(?:github\.com\/user-attachments\/(?:assets|files)\/[^\s)"'<>\]]+|github\.com\/[^/\s]+\/[^/\s]+\/(?:assets|files)\/[^\s)"'<>\]]+|(?:private-)?user-images\.githubusercontent\.com\/[^\s)"'<>\]]+)/g;
const LINK_RE = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;
const texts = [issue.body || "", ...userComments.map((c) => c.body || "")];

const names = new Map();
for (const t of texts) for (const m of t.matchAll(LINK_RE)) names.set(m[2], m[1]);
const urls = [...new Set(texts.flatMap((t) => t.match(URL_RE) || []))];

const EXT = {
  "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt", "text/csv": "csv",
};
const used = new Set();
let n = 0;
for (const url of urls) {
  try {
    // Заголовок авторизации нужен для приватных репозиториев; при редиректе на другой домен fetch его убирает.
    const res = await fetch(url, { headers: { Authorization: `Bearer ${GITHUB_TOKEN}` }, redirect: "follow" });
    if (!res.ok) throw new Error(String(res.status));
    const buf = Buffer.from(await res.arrayBuffer());
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    let base = decodeURIComponent(url.split("/").pop().split("?")[0]);
    const label = names.get(url);
    if (label && /\.[a-z0-9]{2,5}$/i.test(label)) base = label;
    base = base.replace(/[^\p{L}\p{N}._ -]+/gu, "_").slice(-80) || "file";
    if (!path.extname(base) && EXT[type]) base += "." + EXT[type];
    let name = `${++n}-${base}`;
    while (used.has(name)) name = `${++n}-${base}`;
    used.add(name);
    fs.writeFileSync(path.join("work/input", name), buf);
    console.log(`скачан: ${name} (${type}, ${Math.round(buf.length / 1024)} КБ)`);
  } catch (e) {
    console.log(`не удалось скачать ${url}: ${e.message}`);
    fs.appendFileSync("work/task.md", `\n\n(Примечание workflow: вложение ${url} не удалось скачать.)\n`);
  }
}
// ---- файлы, загруженные через сайт (ветка inbox) ----
const inbox = /<!-- uroki-inbox: (tasks\/[\w.-]+) -->/.exec(issue.body || "");
if (inbox) {
  const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
  try {
    const list = await api(`/contents/${enc(inbox[1])}?ref=inbox`);
    for (const item of list.filter((x) => x.type === "file")) {
      const res = await fetch(`https://api.github.com/repos/${repo}/contents/${enc(item.path)}?ref=inbox`, {
        headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github.raw" },
      });
      if (!res.ok) throw new Error(`${item.path}: ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      let name = item.name;
      while (used.has(name)) name = "_" + name;
      used.add(name);
      fs.writeFileSync(path.join("work/input", name), buf);
      console.log(`из inbox: ${name} (${Math.round(buf.length / 1024)} КБ)`);
    }
  } catch (e) {
    console.log(`не удалось забрать файлы из inbox: ${e.message}`);
    fs.appendFileSync("work/task.md", `\n\n(Примечание workflow: файлы задания не удалось скачать: ${e.message})\n`);
  }
}

console.log(`Комментариев: ${userComments.length}, вложений: ${used.size}`);
