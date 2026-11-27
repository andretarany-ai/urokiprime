import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  convertMillimetersToTwip,
} from "docx";
import { parseInline } from "./inline.mjs";

// info: { titlePage, name, group, school, teacher, city }

const FONT = "Times New Roman";
const SIZE = 28; // 14 pt (в half-points)
const LINE = 360; // полуторный интервал

function runs(text, extra = {}) {
  return parseInline(text).map(
    (r) =>
      new TextRun({
        text: r.text,
        bold: r.bold || extra.bold,
        italics: r.italic || extra.italics,
        font: FONT,
        size: extra.size || SIZE,
        color: "000000",
      })
  );
}

function bodyPara(text) {
  return new Paragraph({
    children: runs(text),
    alignment: AlignmentType.JUSTIFIED,
    indent: { firstLine: convertMillimetersToTwip(12.5) },
    spacing: { line: LINE, after: 0 },
  });
}

function heading(text, level) {
  const map = {
    1: { h: HeadingLevel.HEADING_1, size: 32, align: AlignmentType.CENTER, before: 240 },
    2: { h: HeadingLevel.HEADING_2, size: 30, align: AlignmentType.LEFT, before: 240 },
    3: { h: HeadingLevel.HEADING_3, size: 28, align: AlignmentType.LEFT, before: 160 },
  }[level];
  return new Paragraph({
    heading: map.h,
    alignment: map.align,
    keepNext: true,
    spacing: { before: map.before, after: 120, line: LINE },
    indent: level > 1 ? { firstLine: convertMillimetersToTwip(12.5) } : undefined,
    children: runs(text, { bold: true, size: map.size }),
  });
}

function table(rows) {
  const cols = Math.max(...rows.map((r) => r.length), 1);
  const border = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(
      (row, ri) =>
        new TableRow({
          tableHeader: ri === 0,
          children: Array.from({ length: cols }, (_, ci) =>
            new TableCell({
              borders: { top: border, bottom: border, left: border, right: border },
              margins: { top: 40, bottom: 40, left: 80, right: 80 },
              children: [
                new Paragraph({
                  alignment: ri === 0 ? AlignmentType.CENTER : AlignmentType.LEFT,
                  children: runs(row[ci] ?? "", { bold: ri === 0, size: 24 }),
                }),
              ],
            })
          ),
        })
    ),
  });
}

function titlePage(result, info) {
  const year = new Date().getFullYear();
  const p = (text, opts = {}) =>
    new Paragraph({
      alignment: opts.align ?? AlignmentType.CENTER,
      spacing: { before: opts.before ?? 0, after: opts.after ?? 0, line: 300 },
      children: [new TextRun({ text, font: FONT, size: opts.size ?? SIZE, bold: opts.bold })],
    });

  const out = [];
  if (info.school) out.push(p(info.school, { after: 120 }));
  out.push(p("", { before: 2600 }));
  if (result.subject) out.push(p(result.subject, { size: 28, after: 200 }));
  out.push(p(result.title || "Домашнее задание", { size: 36, bold: true, after: 200 }));
  if (result.subtitle) out.push(p(result.subtitle, { size: 28 }));
  out.push(p("", { before: 2400 }));
  if (info.name) out.push(p(`Выполнил(а): ${info.name}`, { align: AlignmentType.RIGHT }));
  if (info.group) out.push(p(`Класс/группа: ${info.group}`, { align: AlignmentType.RIGHT }));
  if (info.teacher) out.push(p(`Проверил(а): ${info.teacher}`, { align: AlignmentType.RIGHT }));
  out.push(p("", { before: 2000 }));
  out.push(p(`${info.city ? info.city + ", " : ""}${year}`));
  out.push(new Paragraph({ children: [new PageBreak()] }));
  return out;
}

export async function buildDocx(result, info) {
  const children = [];
  let listInstance = 0;

  if (info.titlePage) children.push(...titlePage(result, info));
  else if (result.title) {
    children.push(heading(result.title, 1));
    if (result.subtitle)
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: runs(result.subtitle, { italics: true }) }));
  }

  for (const b of result.document || []) {
    switch (b.kind) {
      case "heading1":
        children.push(heading(b.text, 1));
        break;
      case "heading2":
        children.push(heading(b.text, 2));
        break;
      case "heading3":
        children.push(heading(b.text, 3));
        break;
      case "bullets":
      case "numbered": {
        const ref = b.kind === "bullets" ? "bullets" : "numbered";
        listInstance++;
        for (const item of b.items || []) {
          children.push(
            new Paragraph({
              numbering: { reference: ref, level: 0, instance: listInstance },
              alignment: AlignmentType.JUSTIFIED,
              spacing: { line: LINE, after: 0 },
              children: runs(item),
            })
          );
        }
        break;
      }
      case "table":
        if (b.rows?.length) {
          children.push(table(b.rows));
          children.push(new Paragraph({ children: [] }));
        }
        break;
      case "formula":
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 120, line: LINE },
            children: runs(b.text, { italics: true }),
          })
        );
        break;
      case "quote":
        children.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            indent: { left: convertMillimetersToTwip(15) },
            spacing: { before: 120, after: 120, line: LINE },
            children: runs(b.text, { italics: true }),
          })
        );
        break;
      case "page_break":
        children.push(new Paragraph({ children: [new PageBreak()] }));
        break;
      default:
        if (b.text) children.push(bodyPara(b.text));
    }
  }

  const listLevel = (format, text) => ({
    level: 0,
    format,
    text,
    alignment: AlignmentType.LEFT,
    style: {
      paragraph: { indent: { left: convertMillimetersToTwip(17.5), hanging: convertMillimetersToTwip(5) } },
      run: { font: FONT, size: SIZE },
    },
  });

  const doc = new Document({
    creator: info.name || "",
    title: result.title || "",
    styles: {
      default: { document: { run: { font: FONT, size: SIZE } } },
    },
    numbering: {
      config: [
        { reference: "bullets", levels: [listLevel(LevelFormat.BULLET, "•")] },
        { reference: "numbered", levels: [listLevel(LevelFormat.DECIMAL, "%1.")] },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: !!info.titlePage,
          page: {
            margin: {
              top: convertMillimetersToTwip(20),
              bottom: convertMillimetersToTwip(20),
              left: convertMillimetersToTwip(30),
              right: convertMillimetersToTwip(15),
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 24 })],
              }),
            ],
          }),
          first: new Footer({ children: [] }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
