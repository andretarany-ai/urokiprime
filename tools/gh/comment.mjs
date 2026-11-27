#!/usr/bin/env node
// Формирует текст комментария с результатом. Печатает markdown в stdout.
// Аргументы: <папка с результатами в ветке results> <sha коммита>
// Окружение: GITHUB_REPOSITORY, GITHUB_SERVER_URL, RUN_URL
import fs from "node:fs";
import path from "node:path";

const [dir, sha] = process.argv.slice(2);
const repo = process.env.GITHUB_REPOSITORY;
const server = process.env.GITHUB_SERVER_URL || "https://github.com";
const files = fs.readdirSync(dir).filter((f) => /\.(docx|pptx|xlsx)$/.test(f));
const summaryPath = path.join(dir, "summary.md");
const summary = fs.existsSync(summaryPath) ? fs.readFileSync(summaryPath, "utf8").trim() : "";
const ICON = { docx: "📘", pptx: "📙", xlsx: "📗" };
const rel = path.basename(dir);

let md = "## ✅ Готово\n\n";
for (const f of files) {
  const url = `${server}/${repo}/raw/${sha}/${encodeURIComponent(rel)}/${encodeURIComponent(f)}`;
  md += `### ${ICON[path.extname(f).slice(1)] || "📄"} [Скачать «${f}»](${url})\n\n`;
}
if (summary) md += summary + "\n\n";
md += "---\n<sub>Чтобы что-то поправить — напишите комментарий в этом issue, например «сделай подробнее задание 2». Проверьте ответ перед сдачей.</sub>\n";
md += `\n<!-- uroki-result: ${JSON.stringify({ sha, files: files.map((f) => `${rel}/${f}`) })} -->\n`;
process.stdout.write(md);
