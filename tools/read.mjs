#!/usr/bin/env node
// Печатает текст из Word / PowerPoint / Excel / текстовых файлов.
// Использование: node tools/read.mjs <файл> [<файл> ...]
// PDF и картинки читаются инструментом Read напрямую.
import fs from "node:fs";
import path from "node:path";
import mammoth from "mammoth";
import JSZip from "jszip";
import * as XLSX from "xlsx";

const decode = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function paragraphs(xml) {
  return [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p [^>]*>([\s\S]*?)<\/a:p>/g)]
    .map((m) => [...(m[1] ?? m[2]).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => decode(t[1])).join(""))
    .filter((s) => s.trim());
}

async function readPptx(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  const out = [];
  for (const [i, name] of slides.entries()) {
    const text = paragraphs(await zip.file(name).async("string")).join("\n");
    const nf = zip.file(name.replace("slides/slide", "notesSlides/notesSlide"));
    const notes = nf ? paragraphs(await nf.async("string")).join(" ") : "";
    out.push(`--- Слайд ${i + 1} ---\n${text}${notes ? `\n[Заметки: ${notes}]` : ""}`);
  }
  return out.join("\n\n");
}

function readSheet(file) {
  const wb = XLSX.read(fs.readFileSync(file), { type: "buffer" });
  return wb.SheetNames.map((n) => `--- Лист «${n}» ---\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join("\n\n");
}

async function read(file) {
  const ext = path.extname(file).toLowerCase().slice(1);
  if (ext === "docx") return (await mammoth.extractRawText({ path: file })).value;
  if (ext === "pptx") return readPptx(file);
  if (["xlsx", "xls", "ods", "csv"].includes(ext)) return readSheet(file);
  if (["pdf", "png", "jpg", "jpeg", "gif", "webp"].includes(ext))
    return "(Этот файл открой инструментом Read — он читает PDF и картинки напрямую.)";
  if (["doc", "ppt"].includes(ext)) return "(Старый формат .doc/.ppt не читается — попроси пересохранить в .docx/.pptx или PDF.)";
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 2000).includes(0)) return "(Двоичный файл неизвестного формата.)";
  return buf.toString("utf8");
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error("Использование: node tools/read.mjs <файл> [...]");
  process.exit(1);
}
for (const f of files) {
  console.log(`===== ${f} =====`);
  try {
    console.log(await read(f));
  } catch (e) {
    console.log(`(Ошибка чтения: ${e.message})`);
  }
  console.log();
}
