// Разбор простого inline-markdown: **жирный**, *курсив*.
export function parseInline(text) {
  const runs = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*\s][^*]*?)\*)/g;
  let last = 0;
  let m;
  const src = String(text ?? "");
  while ((m = re.exec(src))) {
    if (m.index > last) runs.push({ text: src.slice(last, m.index) });
    if (m[2] !== undefined) runs.push({ text: m[2], bold: true });
    else runs.push({ text: m[3], italic: true });
    last = re.lastIndex;
  }
  if (last < src.length) runs.push({ text: src.slice(last) });
  return runs.length ? runs : [{ text: "" }];
}

export function stripInline(text) {
  return parseInline(text)
    .map((r) => r.text)
    .join("");
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function inlineHtml(text) {
  return parseInline(text)
    .map((r) => {
      const t = escapeHtml(r.text);
      return r.bold ? `<b>${t}</b>` : r.italic ? `<i>${t}</i>` : t;
    })
    .join("");
}
