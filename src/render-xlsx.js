import * as XLSX from "xlsx";

const NUM = /^-?\d+(?:[.,]\d+)?$/;

function cell(v) {
  const s = String(v ?? "").trim();
  if (s.startsWith("=") && s.length > 1) return { t: "n", f: s.slice(1) };
  if (NUM.test(s)) return { t: "n", v: Number(s.replace(",", ".")) };
  return { t: "s", v: s };
}

export function buildXlsx(result) {
  const wb = XLSX.utils.book_new();
  const used = new Set();
  const sheets = result.sheets?.length ? result.sheets : [{ name: "Лист1", rows: [] }];
  for (const sh of sheets) {
    let name = (sh.name || "Лист").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Лист";
    let n = 2;
    while (used.has(name)) name = `${name.slice(0, 28)} ${n++}`;
    used.add(name);

    const rows = sh.rows || [];
    const ws = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map(cell)));
    const cols = Math.max(0, ...rows.map((r) => r.length));
    ws["!cols"] = Array.from({ length: cols }, (_, c) => ({
      wch: Math.min(60, Math.max(8, ...rows.map((r) => String(r[c] ?? "").length + 2))),
    }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
