import type { Content, List, ListItem, Paragraph as MdParagraph, PhrasingContent, Root } from "mdast";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  TextWrappingType,
  VerticalPositionAlign,
  VerticalPositionRelativeFrom,
  WidthType,
  type Paragraph as DocxParagraph,
  type Table as DocxTable,
} from "docx";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { blockToDocx, phrasingToPlain, phrasingToRuns } from "@/lib/quick-exam-markdown-docx";
import { REPORT_FIRM_NAME } from "@/lib/report-layouts";

/**
 * 「1+N 手册风」版式：参照《1+N 法律顾问赋能手册》——橙色封面、委托方信息页、目录页、
 * 摘要/三方背景（大标题居右）、各模块页（大号序号 + 橙色结论 + 橙色小标题）、整改建议、免责声明、
 * 报告出具人页和橙色封底。只负责排版：输入仍是同一份报告 Markdown，内容不做改动。
 */

const ORANGE = "E95513";
const INK = "3A3A3A";
const GRAY = "8C8C8C";
const FONT = { ascii: "Microsoft YaHei", hAnsi: "Microsoft YaHei", eastAsia: "微软雅黑", cs: "Microsoft YaHei" };
const BODY_INDENT = 1300; // 模块页正文缩进，对应手册里正文栏靠右的版心
const ASSET_DIR = "/assets/report-brand";

type Block = DocxParagraph | DocxTable;

async function loadAsset(name: string): Promise<Uint8Array | null> {
  try {
    if (typeof window === "undefined") {
      const { readFile } = await import("node:fs/promises");
      const path = await import("node:path");
      return new Uint8Array(await readFile(path.join(process.cwd(), "public", "assets", "report-brand", name)));
    }
    const res = await fetch(`${ASSET_DIR}/${name}`);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/* -------------------- 报告 Markdown 拆分 -------------------- */

type Section = { title: string; blocks: Content[] };

function parseSections(markdown: string): { preamble: Content[]; sections: Section[] } {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root;
  const preamble: Content[] = [];
  const sections: Section[] = [];
  for (const node of tree.children as Content[]) {
    if (node.type === "heading" && node.depth === 2) {
      sections.push({ title: phrasingToPlain(node.children as PhrasingContent[]).trim(), blocks: [] });
    } else if (sections.length === 0) {
      preamble.push(node);
    } else {
      sections[sections.length - 1]!.blocks.push(node);
    }
  }
  return { preamble, sections };
}

const MODULE_TITLE = /^[一二三四五六七八九十\d]+[、.．]\s*(.+?)(?:模块)?(?:[\s　]+优先级：(.*))?$/;
const isSummary = (t: string) => t === "报告摘要";
const isThirdParty = (t: string) => t === "三方背景信息";
const isModule = (t: string) => /模块/.test(t) && MODULE_TITLE.test(t);

/** 目录里显示的名称：模块去掉序号、"模块"和优先级后缀。 */
function tocLabel(title: string): string {
  const m = isModule(title) ? MODULE_TITLE.exec(title) : null;
  return m ? m[1]!.trim() : title;
}

/* -------------------- 正文块渲染（手册正文样式） -------------------- */

async function renderBlocks(blocks: Content[], indent: number): Promise<Block[]> {
  const out: Block[] = [];

  const para = (nodes: readonly PhrasingContent[], extra: { bold?: boolean; color?: string; size?: number } = {}) =>
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { before: 0, after: 100, line: 400, lineRule: "auto" },
      indent: { left: indent },
      children: phrasingToRuns(nodes, extra.bold, extra.color ?? INK).map((r) => r),
    });

  const listToDocx = (list: List, depth: number) => {
    let n = 1;
    for (const li of list.children as ListItem[]) {
      const marker = list.ordered ? `${n}.` : "—";
      n += 1;
      let first = true;
      for (const child of li.children as Content[]) {
        if (child.type === "paragraph") {
          out.push(
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { before: 0, after: 80, line: 400, lineRule: "auto" },
              indent: { left: indent + 360 + depth * 360, hanging: 360 },
              children: [
                ...(first ? [new TextRun({ text: `${marker}\t`, color: ORANGE, bold: true })] : []),
                ...phrasingToRuns(child.children as PhrasingContent[], false, INK),
              ],
              tabStops: [{ type: "left", position: indent + 360 + depth * 360 }],
            })
          );
          first = false;
        } else if (child.type === "list") {
          listToDocx(child, depth + 1);
        }
      }
    }
  };

  for (const node of blocks) {
    if (node.type === "paragraph") {
      const lines: PhrasingContent[][] = [[]];
      for (const c of (node as MdParagraph).children as PhrasingContent[]) {
        if (c.type === "break") lines.push([]);
        else if (c.type === "text" && c.value.includes("\n")) {
          c.value.split("\n").forEach((v, i) => {
            if (i > 0) lines.push([]);
            if (v) lines[lines.length - 1]!.push({ type: "text", value: v });
          });
        } else lines[lines.length - 1]!.push(c);
      }
      for (const line of lines) if (phrasingToPlain(line).trim()) out.push(para(line));
    } else if (node.type === "heading") {
      // 模块内的小标题（风险分析：/建议：）以及高级模式里的主题小标题
      const text = phrasingToPlain(node.children as PhrasingContent[]).replace(/[：:]\s*$/, "");
      out.push(
        new Paragraph({
          keepNext: true,
          spacing: { before: 280, after: 120 },
          indent: { left: indent },
          children: [new TextRun({ text, bold: true, color: ORANGE, size: 23 })],
        })
      );
    } else if (node.type === "list") {
      listToDocx(node, 0);
    } else {
      out.push(...blockToDocx(node, { tableRowCounts: [], plain: true }));
    }
  }
  return out;
}

/* -------------------- 各页面 -------------------- */

async function sectionTitleBlocks(title: string, style: "right" | "bar", first = true): Promise<Block[]> {
  if (style === "right") {
    // 手册第 7 页：大标题居右，上方留出大片空白
    return [
      new Paragraph({
        pageBreakBefore: first,
        alignment: AlignmentType.RIGHT,
        spacing: { before: 4800, after: 1500 },
        children: [new TextRun({ text: title, size: 52, color: "1A1A1A", characterSpacing: 40 })],
      }),
    ];
  }
  return [
    new Paragraph({
      pageBreakBefore: first,
      spacing: { before: 1500, after: 200 },
      children: [new TextRun({ text: title, size: 48, color: "1A1A1A" })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 500 },
      border: { top: { style: BorderStyle.SINGLE, size: 36, color: ORANGE, space: 1 } },
      indent: { right: 9200 },
      children: [new TextRun({ text: " ", size: 4 })],
    }),
  ];
}

async function moduleBlocks(section: Section, seq: number, pageBreak: boolean): Promise<Block[]> {
  const m = MODULE_TITLE.exec(section.title);
  const name = m?.[1]?.trim() || section.title;
  const meta = m?.[2]?.trim();
  const numText = String(seq).padStart(2, "0");

  // 正文里第一个整段加粗的段落是"概括性结论"，单独用橙色大字呈现
  const rest = [...section.blocks];
  let conclusion: PhrasingContent[] | null = null;
  const firstIdx = rest.findIndex((b) => b.type !== "heading");
  const first = firstIdx >= 0 ? rest[firstIdx] : undefined;
  if (first?.type === "paragraph" && first.children.length === 1 && first.children[0]!.type === "strong") {
    conclusion = (first.children[0] as { children: PhrasingContent[] }).children;
    rest.splice(firstIdx, 1);
  }

  const out: Block[] = [
    new Paragraph({
      pageBreakBefore: pageBreak,
      spacing: { before: 600, after: 60 },
      children: [
        new TextRun({ text: numText, bold: true, color: ORANGE, size: 132, font: { name: "Arial" } }),
        new TextRun({ text: name, color: "1A1A1A", size: 52 }),
      ],
    }),
  ];
  if (meta) {
    out.push(
      new Paragraph({
        spacing: { before: 0, after: 360 },
        children: [new TextRun({ text: `优先级：${meta}`, color: GRAY, size: 20 })],
      })
    );
  }
  if (conclusion) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 240, after: 560, line: 420, lineRule: "auto" },
        children: phrasingToRuns(conclusion, true, ORANGE).map((r) => r),
      })
    );
  }
  out.push(...(await renderBlocks(rest, BODY_INDENT)));
  return out;
}

async function contentsPage(items: string[]): Promise<Block[]> {
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const cols = 3;
  const rows: InstanceType<typeof TableRow>[] = [];
  for (let i = 0; i < items.length; i += cols) {
    const cells = [];
    for (let j = 0; j < cols; j++) {
      const idx = i + j;
      const has = idx < items.length;
      cells.push(
        new TableCell({
          width: { size: 33, type: WidthType.PERCENTAGE },
          borders: { top: none, bottom: none, left: none, right: none },
          margins: { top: 200, bottom: 200, left: 200, right: 200 },
          children: has
            ? [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 80 },
                  border: { bottom: { style: BorderStyle.SINGLE, size: 24, color: ORANGE, space: 4 } },
                  children: [
                    new TextRun({ text: String(idx + 1).padStart(2, "0"), size: 84, color: "B3B3B3", font: { name: "Arial" } }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 60, after: 0 },
                  children: [new TextRun({ text: items[idx]!, size: 20, color: INK })],
                }),
              ]
            : [new Paragraph({ children: [] })],
        })
      );
    }
    rows.push(new TableRow({ cantSplit: true, children: cells }));
  }
  return [
    new Paragraph({
      spacing: { before: 3000, after: 900 },
      indent: { left: 2300 },
      children: [new TextRun({ text: "C O N T E N T S", size: 18, color: GRAY, characterSpacing: 80, font: { name: "Arial" } })],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
      rows,
    }),
  ];
}

async function infoPage(companyName: string, issueDate: string): Promise<Block[]> {
  const line = (label: string, value: string, before: number) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before, after: 0, line: 420, lineRule: "auto" },
      children: [new TextRun({ text: `${label}：${value}`, size: 22, color: "1A1A1A" })],
    });
  return [line("委托方", companyName, 6200), line("出具单位", REPORT_FIRM_NAME, 120), line("出具日期", issueDate, 120)];
}

async function floatingFullPage(data: Uint8Array): Promise<Block> {
  return new Paragraph({
    children: [
      new ImageRun({
        type: "png",
        data,
        transformation: { width: 794, height: 1123 },
        floating: {
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, align: HorizontalPositionAlign.CENTER },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, align: VerticalPositionAlign.TOP },
          behindDocument: true,
          wrap: { type: TextWrappingType.NONE },
        },
      }),
    ],
  });
}

async function issuerPage(markData: Uint8Array | null, issuerName: string): Promise<Block[]> {
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const orange = { style: BorderStyle.SINGLE, size: 6, color: ORANGE };
  const head = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 60, after: 60 },
    children: [
      ...(markData
        ? [new ImageRun({ type: "png", data: markData, transformation: { width: 33, height: 25 } }), new TextRun({ text: "  " })]
        : []),
      new TextRun({ text: "报告出具人", bold: true, color: ORANGE, size: 22 }),
    ],
  });
  const row = (label: string, value: string) =>
    new Paragraph({
      spacing: { before: 200, after: 0 },
      indent: { left: 500, right: 500 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: ORANGE, space: 6 } },
      children: [
        new TextRun({ text: `${label}　`, color: ORANGE, size: 20 }),
        new TextRun({ text: value || " ", color: INK, size: 20 }),
      ],
    });
  const top = new TableCell({
    borders: { top: orange, left: orange, right: orange, bottom: none },
    margins: { top: 80, bottom: 60, left: 200, right: 200 },
    children: [head],
  });
  const body = new TableCell({
    borders: { top: none, left: orange, right: orange, bottom: orange },
    margins: { top: 200, bottom: 500, left: 300, right: 300 },
    children: [row("姓名", issuerName), row("联系电话", ""), row("邮箱", "")],
  });
  return [
    new Paragraph({ spacing: { before: 5200, after: 0 }, children: [] }),
    new Table({
      width: { size: 5200, type: WidthType.DXA },
      alignment: AlignmentType.CENTER,
      borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
      rows: [new TableRow({ cantSplit: true, children: [top] }), new TableRow({ cantSplit: true, children: [body] })],
    }),
  ];
}

/* -------------------- 组装 -------------------- */

export async function buildBrandReportDocument(
  markdown: string,
  opts: { companyName: string; issueDate: Date; issuerName?: string | null }
) {

  const { preamble, sections: parsed } = parseSections(markdown);
  // 手册顺序：摘要 → 三方背景信息 → 各模块 → 整改建议 → 免责声明；报告里三方背景原本排在摘要前，这里对调
  const sections = [...parsed];
  const si = sections.findIndex((s) => isSummary(s.title));
  const ti = sections.findIndex((s) => isThirdParty(s.title));
  if (si >= 0 && ti >= 0 && ti < si) {
    const [third] = sections.splice(ti, 1);
    sections.splice(si, 0, third!);
  }

  // 抬头里的"总分"行没有单独页面，放在摘要页顶部
  const scoreLine = preamble
    .map((b) => (b.type === "paragraph" ? phrasingToPlain(b.children as PhrasingContent[]) : ""))
    .find((t) => t.startsWith("总分："));

  const [coverBytes, orangeBytes, logoBytes, markBytes] = await Promise.all([
    loadAsset("cover.png"),
    loadAsset("orange.png"),
    loadAsset("logo-dark.png"),
    loadAsset("mark-1n-orange.png"),
  ]);

  const d = opts.issueDate;
  const issueDate = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;

  const body: Block[] = [];
  let moduleSeq = 0;
  for (const s of sections) {
    if (isModule(s.title)) {
      moduleSeq += 1;
      body.push(...(await moduleBlocks(s, moduleSeq, body.length > 0)));
      continue;
    }
    const style = isSummary(s.title) || isThirdParty(s.title) ? "right" : "bar";
    body.push(...(await sectionTitleBlocks(s.title, style, body.length > 0)));
    if (isSummary(s.title) && scoreLine) {
      body.push(
        new Paragraph({
          spacing: { before: 0, after: 200 },
          children: [new TextRun({ text: scoreLine.replace(/\s+/g, " "), color: GRAY, size: 19 })],
        })
      );
    }
    body.push(...(await renderBlocks(s.blocks, 0)));
  }
  if (body.length === 0) {
    body.push(...(await renderBlocks(preamble, 0)));
  }

  const header = new Header({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: 9500 }],
        border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF", space: 4 } },
        spacing: { after: 0 },
        children: [
          new TextRun({ text: "1+N", bold: true, size: 14, color: "1A1A1A", font: { name: "Arial" } }),
          new TextRun({ text: " Legal Counsel Empowerment Manual", size: 14, color: "595959", font: { name: "Arial" } }),
          new TextRun({ text: "\t" }),
          ...(logoBytes
            ? [new ImageRun({ type: "png", data: logoBytes, transformation: { width: 62, height: 12.5 } })]
            : []),
        ],
      }),
    ],
  });
  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ children: [PageNumber.CURRENT], size: 16, color: GRAY, font: { name: "Arial" } })],
      }),
    ],
  });

  const blankHeader = new Header({ children: [new Paragraph({ children: [] })] });
  const blankFooter = new Footer({ children: [new Paragraph({ children: [] })] });
  const noChrome = { headers: { default: blankHeader }, footers: { default: blankFooter } };
  const tocItems = sections.map((s) => tocLabel(s.title));
  const page = (margin: { top: number; bottom: number; left: number; right: number }, extra: object = {}) => ({
    page: { margin, ...extra },
  });
  const full = { top: 720, bottom: 720, left: 720, right: 720 };

  return new Document({
    styles: {
      default: {
        document: { run: { font: FONT, size: 20, color: INK }, paragraph: { spacing: { after: 100 } } },
      },
    },
    sections: [
      {
        properties: page(full),
        children: coverBytes ? [await floatingFullPage(coverBytes)] : [new Paragraph({ children: [new TextRun({ text: "企业法律顾问体检报告", size: 56, bold: true })] })],
      },
      { properties: page({ top: 1440, bottom: 1440, left: 1702, right: 1702 }), children: await infoPage(opts.companyName, issueDate) },
      { properties: page({ top: 1440, bottom: 1440, left: 1202, right: 1202 }), children: await contentsPage(tocItems) },
      {
        properties: page({ top: 1700, bottom: 1300, left: 1202, right: 1202 }, { pageNumbers: { start: 1 } }),
        headers: { default: header },
        footers: { default: footer },
        children: body,
      },
      { properties: page({ top: 1440, bottom: 1440, left: 1702, right: 1702 }), ...noChrome, children: await issuerPage(markBytes, opts.issuerName ?? "") },
      {
        properties: page(full),
        ...noChrome,
        children: orangeBytes ? [await floatingFullPage(orangeBytes)] : [new Paragraph({ children: [] })],
      },
    ],
  });
}
