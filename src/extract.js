// Превращает загруженные файлы в блоки контента для Claude.
import mammoth from "mammoth/mammoth.browser.js";
import JSZip from "jszip";
import * as XLSX from "xlsx";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const MAX_IMAGE_SIDE = 2000;
const MAX_TEXT_CHARS = 400_000;

function ext(name) {
  const m = /\.([^.]+)$/.exec(name.toLowerCase());
  return m ? m[1] : "";
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function clip(text) {
  if (text.length <= MAX_TEXT_CHARS) return text;
  return text.slice(0, MAX_TEXT_CHARS) + "\n\n[...файл слишком длинный, остальная часть не поместилась...]";
}

function textBlock(fileName, kind, body) {
  return { type: "text", text: `=== Файл «${fileName}» (${kind}) ===\n${clip(body.trim()) || "(файл пустой)"}` };
}

/** Сжимает/перекодирует картинку в JPEG через canvas (заодно HEIC в Safari, огромные фото и т.п.). */
async function imageToBlock(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    // Браузер не умеет декодировать — отправляем как есть, если формат поддерживается.
    if (IMAGE_TYPES.includes(file.type)) {
      return {
        type: "image",
        source: { type: "base64", media_type: file.type, data: toBase64(await file.arrayBuffer()) },
      };
    }
    throw new Error(`Не получается открыть картинку «${file.name}». Сохраните её как JPG или PNG.`);
  }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  return {
    type: "image",
    source: { type: "base64", media_type: "image/jpeg", data: dataUrl.split(",")[1] },
  };
}

async function pptxText(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  const parser = new DOMParser();
  const out = [];
  for (const [i, name] of slideNames.entries()) {
    const xml = parser.parseFromString(await zip.file(name).async("string"), "application/xml");
    const paras = [...xml.getElementsByTagName("a:p")]
      .map((p) => [...p.getElementsByTagName("a:t")].map((t) => t.textContent).join(""))
      .filter((s) => s.trim());
    let notes = "";
    const notesFile = zip.file(name.replace("slides/slide", "notesSlides/notesSlide"));
    if (notesFile) {
      const nx = parser.parseFromString(await notesFile.async("string"), "application/xml");
      notes = [...nx.getElementsByTagName("a:t")].map((t) => t.textContent).join(" ").trim();
    }
    out.push(`--- Слайд ${i + 1} ---\n${paras.join("\n")}${notes ? `\n[Заметки: ${notes}]` : ""}`);
  }
  return out.join("\n\n");
}

function sheetText(buffer) {
  const wb = XLSX.read(buffer, { type: "array" });
  return wb.SheetNames.map((n) => `--- Лист «${n}» ---\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join("\n\n");
}

/** Возвращает массив блоков контента (document / image / text) для одного файла. */
export async function fileToBlocks(file) {
  const e = ext(file.name);

  if (e === "pdf" || file.type === "application/pdf") {
    return [
      { type: "text", text: `=== Файл «${file.name}» (PDF) ===` },
      {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: toBase64(await file.arrayBuffer()) },
        title: file.name,
      },
    ];
  }

  if (file.type.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp"].includes(e)) {
    return [{ type: "text", text: `=== Фото/картинка «${file.name}» ===` }, await imageToBlock(file)];
  }

  if (e === "docx") {
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return [textBlock(file.name, "Word", value)];
  }

  if (e === "pptx") {
    return [textBlock(file.name, "презентация PowerPoint", await pptxText(await file.arrayBuffer()))];
  }

  if (["xlsx", "xls", "ods", "csv"].includes(e)) {
    return [textBlock(file.name, "таблица", sheetText(await file.arrayBuffer()))];
  }

  if (["doc", "ppt"].includes(e)) {
    throw new Error(
      `Старый формат .${e} («${file.name}») не поддерживается. Пересохраните файл как .${e}x или PDF.`
    );
  }

  // Всё остальное пробуем прочитать как текст.
  const text = await file.text();
  if (/\u0000/.test(text.slice(0, 2000))) {
    throw new Error(`Не умею читать файл «${file.name}». Подходят PDF, Word, PowerPoint, Excel, фото и текст.`);
  }
  return [textBlock(file.name, "текст", text)];
}
