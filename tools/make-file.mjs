#!/usr/bin/env node
// Собирает готовый файл (.docx / .pptx / .xlsx) из JSON-описания.
// Использование: node tools/make-file.mjs work/result.json work/output
// Формат JSON описан в tools/INSTRUCTIONS.md.
import fs from "node:fs";
import path from "node:path";
import { buildDocx } from "./lib/render-docx.mjs";
import { buildPptx } from "./lib/render-pptx.mjs";
import { buildXlsx } from "./lib/render-xlsx.mjs";

const [src, outDir = "work/output"] = process.argv.slice(2);
if (!src) {
  console.error("Использование: node tools/make-file.mjs <result.json> [папка]");
  process.exit(1);
}

let r;
try {
  r = JSON.parse(fs.readFileSync(src, "utf8"));
} catch (e) {
  console.error(`ОШИБКА: ${src} не является корректным JSON: ${e.message}`);
  process.exit(1);
}

// --- проверка структуры, чтобы сразу было понятно, что исправить ---
const errors = [];
const BLOCK_KINDS = ["heading1", "heading2", "heading3", "paragraph", "bullets", "numbered", "table", "formula", "quote", "page_break"];
const LAYOUTS = ["title", "section", "bullets", "two_columns", "table", "quote", "conclusion"];
if (!["docx", "pptx", "xlsx"].includes(r.format)) errors.push('format должен быть "docx", "pptx" или "xlsx"');
if (r.format === "docx") {
  if (!Array.isArray(r.document) || !r.document.length) errors.push("document — непустой массив блоков");
  (r.document || []).forEach((b, i) => {
    if (!BLOCK_KINDS.includes(b.kind)) errors.push(`document[${i}].kind = ${JSON.stringify(b.kind)} — допустимо: ${BLOCK_KINDS.join(", ")}`);
    if (["bullets", "numbered"].includes(b.kind) && !Array.isArray(b.items)) errors.push(`document[${i}]: для ${b.kind} нужен массив items`);
    if (b.kind === "table" && !Array.isArray(b.rows)) errors.push(`document[${i}]: для table нужен массив rows`);
  });
}
if (r.format === "pptx") {
  if (!Array.isArray(r.slides) || !r.slides.length) errors.push("slides — непустой массив слайдов");
  (r.slides || []).forEach((s, i) => {
    if (!LAYOUTS.includes(s.layout)) errors.push(`slides[${i}].layout = ${JSON.stringify(s.layout)} — допустимо: ${LAYOUTS.join(", ")}`);
  });
}
if (r.format === "xlsx" && (!Array.isArray(r.sheets) || !r.sheets.length)) errors.push("sheets — непустой массив листов");
if (errors.length) {
  console.error("ОШИБКИ в " + src + ":\n- " + errors.join("\n- "));
  process.exit(1);
}

const info = { titlePage: false, name: "", group: "", school: "", teacher: "", city: "", ...(r.info || {}) };

function safeName(s) {
  return (
    String(s || "")
      .replace(/[–—−]/g, "-")
      .replace(/[«»„“”]/g, "")
      .replace(/[^\p{L}\p{N} ._()\-,!№+]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100) || "Домашнее задание"
  );
}

const buf =
  r.format === "pptx" ? await buildPptx(r, info) : r.format === "xlsx" ? buildXlsx(r) : await buildDocx(r, info);

fs.mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, safeName(r.file_name || r.title) + "." + r.format);
fs.writeFileSync(file, buf);
console.log(`ГОТОВО: ${file} (${Math.round(buf.length / 1024)} КБ)`);
