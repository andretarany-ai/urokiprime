import PptxGenJS from "pptxgenjs";
import { parseInline, stripInline } from "./inline.mjs";

// Тема презентации
const C = {
  dark: "1E2A4A",
  dark2: "2C3E6B",
  accent: "F2A541",
  accent2: "4FB3BF",
  light: "F7F8FC",
  text: "1F2937",
  muted: "6B7280",
  white: "FFFFFF",
};
const FONT = "Calibri";
const W = 13.333;
const H = 7.5;

function textRuns(text, base = {}) {
  return parseInline(text).map((r) => ({
    text: r.text,
    options: { ...base, bold: r.bold || base.bold, italic: r.italic || base.italic },
  }));
}

function bulletRuns(items, size, color = C.text) {
  // Внутри маркированного пункта pptxgenjs не может смешивать жирный/обычный текст,
  // поэтому разметку **...** на слайдах убираем.
  return items.map((item, i) => ({
    text: stripInline(item),
    options: {
      fontSize: size, color, fontFace: FONT,
      bullet: { code: "25A0", indent: 22 }, paraSpaceAfter: 8,
      breakLine: i < items.length - 1,
    },
  }));
}

function fontSizeFor(items, base, min) {
  const len = items.reduce((s, t) => s + stripInline(t).length, 0) + items.length * 25;
  if (len < 260) return base;
  if (len < 420) return base - 2;
  if (len < 600) return base - 4;
  return Math.max(min, base - 6);
}

function header(slide, title, num) {
  slide.background = { color: C.light };
  slide.addShape("rect", { x: 0, y: 0, w: W, h: 1.15, fill: { color: C.dark } });
  slide.addShape("rect", { x: 0, y: 1.15, w: W, h: 0.06, fill: { color: C.accent } });
  slide.addText(textRuns(title, { bold: true }), {
    x: 0.6, y: 0.1, w: W - 1.6, h: 0.95, fontFace: FONT, fontSize: 28, color: C.white, valign: "middle", fit: "shrink",
  });
  slide.addText(String(num), {
    x: W - 1.0, y: H - 0.55, w: 0.6, h: 0.35, fontFace: FONT, fontSize: 12, color: C.muted, align: "right",
  });
}

function notes(slide, s) {
  if (s.notes) slide.addNotes(s.notes);
}

export async function buildPptx(result, info) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = result.title || "Презентация";
  if (info.name) pptx.author = info.name;

  const slides = result.slides?.length
    ? result.slides
    : [{ layout: "title", title: result.title, subtitle: result.subtitle, bullets: [], notes: "" }];

  slides.forEach((s, idx) => {
    const slide = pptx.addSlide();
    const num = idx + 1;

    switch (s.layout) {
      case "title": {
        slide.background = { color: C.dark };
        slide.addShape("rect", { x: 0, y: 0, w: 0.35, h: H, fill: { color: C.accent } });
        slide.addShape("ellipse", { x: W - 4.2, y: -1.6, w: 5.5, h: 5.5, fill: { color: C.dark2 } });
        slide.addShape("ellipse", { x: W - 2.2, y: H - 2.4, w: 3.2, h: 3.2, fill: { color: C.accent2, transparency: 60 } });
        slide.addText(stripInline(s.title || result.title), {
          x: 1.0, y: 2.0, w: W - 3.5, h: 2.0, fontFace: FONT, fontSize: 44, bold: true, color: C.white, valign: "bottom", fit: "shrink",
        });
        slide.addShape("rect", { x: 1.0, y: 4.15, w: 1.6, h: 0.08, fill: { color: C.accent } });
        const sub = s.subtitle || result.subtitle;
        if (sub)
          slide.addText(stripInline(sub), {
            x: 1.0, y: 4.35, w: W - 3.5, h: 1.0, fontFace: FONT, fontSize: 22, color: "C9D3EA", valign: "top",
          });
        const who = [info.name, info.group].filter(Boolean).join(", ");
        if (who)
          slide.addText(who, { x: 1.0, y: H - 1.2, w: W - 3, h: 0.5, fontFace: FONT, fontSize: 16, color: "C9D3EA" });
        break;
      }

      case "section": {
        slide.background = { color: C.dark2 };
        slide.addShape("rect", { x: 0.9, y: 3.85, w: 1.4, h: 0.08, fill: { color: C.accent } });
        slide.addText(stripInline(s.title), {
          x: 0.9, y: 2.0, w: W - 1.8, h: 1.8, fontFace: FONT, fontSize: 40, bold: true, color: C.white, valign: "bottom", fit: "shrink",
        });
        if (s.subtitle)
          slide.addText(stripInline(s.subtitle), { x: 0.9, y: 4.1, w: W - 1.8, h: 1.0, fontFace: FONT, fontSize: 20, color: "C9D3EA" });
        break;
      }

      case "two_columns": {
        header(slide, s.title, num);
        const colW = (W - 1.2 - 0.5) / 2;
        [
          [s.left_title, s.left_bullets, 0.6, C.accent2],
          [s.right_title, s.right_bullets, 0.6 + colW + 0.5, C.accent],
        ].forEach(([t, items, x, color]) => {
          slide.addShape("rect", { x, y: 1.6, w: colW, h: H - 2.3, fill: { color: C.white }, line: { color: "E5E7EB" } });
          slide.addShape("rect", { x, y: 1.6, w: colW, h: 0.08, fill: { color } });
          if (t)
            slide.addText(stripInline(t), { x: x + 0.25, y: 1.8, w: colW - 0.5, h: 0.6, fontFace: FONT, fontSize: 20, bold: true, color: C.dark });
          const list = items || [];
          if (list.length)
            slide.addText(bulletRuns(list, fontSizeFor(list, 18, 12)), {
              x: x + 0.25, y: 2.45, w: colW - 0.5, h: H - 3.35, valign: "top",
            });
        });
        break;
      }

      case "table": {
        header(slide, s.title, num);
        const rows = (s.table_rows || []).filter((r) => r.length);
        if (rows.length) {
          const cols = Math.max(...rows.map((r) => r.length));
          const size = rows.length > 8 || cols > 5 ? 12 : 15;
          slide.addTable(
            rows.map((r, ri) =>
              Array.from({ length: cols }, (_, ci) => ({
                text: stripInline(r[ci] ?? ""),
                options: ri === 0
                  ? { bold: true, color: C.white, fill: { color: C.dark2 } }
                  : { color: C.text, fill: { color: ri % 2 ? C.white : "EEF1F8" } },
              }))
            ),
            { x: 0.6, y: 1.6, w: W - 1.2, fontFace: FONT, fontSize: size, border: { type: "solid", pt: 0.75, color: "D1D5DB" }, valign: "middle", autoPage: false }
          );
        }
        if (s.bullets?.length)
          slide.addText(stripInline(s.bullets.join(" ")), { x: 0.6, y: H - 1.0, w: W - 1.2, h: 0.5, fontFace: FONT, fontSize: 14, color: C.muted, italic: true });
        break;
      }

      case "quote": {
        slide.background = { color: C.light };
        slide.addText("“", { x: 0.7, y: 0.6, w: 1.5, h: 1.8, fontFace: "Georgia", fontSize: 120, color: C.accent });
        slide.addText(stripInline(s.quote || s.title), {
          x: 1.6, y: 1.8, w: W - 3.2, h: 3.2, fontFace: "Georgia", fontSize: 28, italic: true, color: C.dark, valign: "middle", fit: "shrink",
        });
        const by = s.subtitle || (s.quote ? s.title : "");
        if (by) slide.addText("— " + stripInline(by), { x: 1.6, y: 5.2, w: W - 3.2, h: 0.6, fontFace: FONT, fontSize: 18, color: C.muted, align: "right" });
        break;
      }

      case "conclusion": {
        slide.background = { color: C.dark };
        slide.addShape("rect", { x: 0, y: H - 0.3, w: W, h: 0.3, fill: { color: C.accent } });
        const items = s.bullets || [];
        if (items.length) {
          slide.addText(stripInline(s.title || "Выводы"), {
            x: 0.8, y: 0.5, w: W - 1.6, h: 1.0, fontFace: FONT, fontSize: 34, bold: true, color: C.white,
          });
          slide.addText(bulletRuns(items, fontSizeFor(items, 22, 14), C.white), {
            x: 0.8, y: 1.7, w: W - 1.6, h: H - 2.6, valign: "top",
          });
        } else {
          slide.addText(stripInline(s.title || "Спасибо за внимание!"), {
            x: 0.8, y: 2.3, w: W - 1.6, h: 1.6, fontFace: FONT, fontSize: 46, bold: true, color: C.white, align: "center", valign: "middle",
          });
          if (s.subtitle)
            slide.addText(stripInline(s.subtitle), { x: 0.8, y: 4.0, w: W - 1.6, h: 0.8, fontFace: FONT, fontSize: 20, color: "C9D3EA", align: "center" });
        }
        break;
      }

      default: {
        // bullets
        header(slide, s.title, num);
        let y = 1.55;
        if (s.subtitle) {
          slide.addText(stripInline(s.subtitle), { x: 0.6, y, w: W - 1.2, h: 0.55, fontFace: FONT, fontSize: 18, italic: true, color: C.muted });
          y += 0.6;
        }
        const items = s.bullets || [];
        if (items.length) {
          slide.addShape("rect", { x: 0.6, y: y + 0.1, w: 0.08, h: H - y - 0.9, fill: { color: C.accent2 } });
          slide.addText(bulletRuns(items, fontSizeFor(items, 22, 14)), {
            x: 0.95, y, w: W - 1.6, h: H - y - 0.7, valign: "top",
          });
        }
      }
    }
    notes(slide, s);
  });

  return pptx.write({ outputType: "nodebuffer" });
}
