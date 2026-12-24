import type { Content, List, ListItem, Paragraph as MdParagraph, PhrasingContent, Root } from "mdast";
import {
  AlignmentType,
  BorderStyle,
  BookmarkEnd,
  BookmarkStart,
  Document,
  Footer,
  Header,
  ImageRun,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  PageNumber,
  Paragraph,
  SimpleField,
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
import * as DOCX from "docx";
import { loadDraftWatermark, watermarkParagraph } from "@/lib/report-docx-watermark";
import { blockToDocx, phrasingToPlain, phrasingToRuns } from "@/lib/quick-exam-markdown-docx";

/**
 * 「1+N 手册风」版式：参照《1+N 法律顾问赋能手册》——橙色封面、委托方信息页、目录页、
 * 摘要/三方背景（大标题居右）、各模块页（大号序号 + 橙色结论 + 橙色小标题）、整改建议、免责声明、
 * 报告出具人页和橙色封底。只负责排版：输入仍是同一份报告 Markdown，内容不做改动。
 */

const ORANGE = "E95513";
const INK = "3A3A3A";
const GRAY = "8C8C8C";
const FONT = { ascii: "楷体", hAnsi: "楷体", eastAsia: "楷体", cs: "楷体" };
const BODY_INDENT = 1700; // 正文左缩进（摘要、三方背景、各模块统一），对应手册里正文栏靠右的版心
const ISSUER_COLOR = "ED7742";
const BODY_LINE = 500; // 固定行距 25 磅（500 twips），整份报告统一
const BODY_SIZE = 28; // 四号（14pt），目录/委托方信息/打分等也统一使用
const TEXT_WIDTH = 11906 - 1202 * 2; // 正文节可用宽度（twips）

export type ReportIssuer = { name: string; phone: string };
const ASSET_DIR = "/assets/report-brand";

type Block = DocxParagraph | DocxTable;

/**
 * 给一段文字加书签（目录页码用 PAGEREF 引用）。docx 库自带的 Bookmark 每个实例都用同一个 id（1），
 * 多个书签 id 重复时 Word 可能认错范围，所以这里手动给唯一 id；书签名形如 sec_3，id 取其序号 + 1。
 */
function bookmarked(name: string, run: TextRun): TextRun[] {
  const id = Number(name.replace(/\D/g, "")) + 1;
  return [new BookmarkStart(name, id), run, new BookmarkEnd(id)] as unknown as TextRun[];
}

/** 读 PNG 头里的宽高（大端，偏移 16/20）。 */
function pngSize(data: Uint8Array): { width: number; height: number } {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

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
      const raw = phrasingToPlain(node.children as PhrasingContent[]).trim();
      // 旧版报告里叫"重点整改顺序建议"，统一显示为"重点整改建议"
      sections.push({ title: raw === "重点整改顺序建议" ? "重点整改建议" : raw, blocks: [] });
    } else if (sections.length === 0) {
      preamble.push(node);
    } else {
      sections[sections.length - 1]!.blocks.push(node);
    }
  }
  return { preamble, sections };
}

const MODULE_TITLE = /^[一二三四五六七八九十\d]+[、.．]\s*(.+?)(?:模块)?(?:[\s　]+(?:优先级|风险等级)：(.*))?$/;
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
      style: "BrandBody",
      alignment: AlignmentType.JUSTIFIED,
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
              style: "BrandBody",
              alignment: AlignmentType.JUSTIFIED,
              indent: { left: indent + 420 + depth * 420, hanging: 420 },
              children: [
                ...(first ? [new TextRun({ text: `${marker}\t`, color: ORANGE, bold: true })] : []),
                ...phrasingToRuns(child.children as PhrasingContent[], false, INK),
              ],
              tabStops: [{ type: "left", position: indent + 420 + depth * 420 }],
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
          style: "BrandBody",
          spacing: { before: 280, after: 0, line: BODY_LINE, lineRule: "exact" },
          indent: { left: indent },
          keepNext: true,
          children: [new TextRun({ text, bold: true, color: ORANGE })],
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

/** 估算一段文字在给定字号下的排版宽度（twips）：全角字符一个字号宽，半角约 0.55 个字号宽。 */
function textWidthTwips(text: string, halfPoints: number): number {
  const em = halfPoints * 10; // 1 磅 = 20 twips，字号单位是半磅
  let w = 0;
  for (const ch of text) w += /[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]/.test(ch) ? em : em * 0.55;
  return Math.round(w);
}

async function sectionTitleBlocks(title: string, style: "right" | "bar", bookmark: string): Promise<Block[]> {
  const mark = (run: TextRun) => bookmarked(bookmark, run);
  if (style === "right") {
    // 手册第 7 页：大标题居右，上方留出大片空白
    return [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 1200, after: 700 },
        children: mark(new TextRun({ text: title, size: 52, color: "1A1A1A", characterSpacing: 40 })),
      }),
    ];
  }
  // 橙色短横线与标题文字等宽：右缩进 = 版心宽度 − 标题宽度
  const barWidth = Math.min(TEXT_WIDTH, textWidthTwips(title, 48));
  return [
    // 橙线作为标题段落自己的下边框，紧贴文字；之前单独一个空段落会因默认字号撑出一整行高度
    new Paragraph({
      spacing: { before: 1500, after: 500 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 36, color: ORANGE, space: 2 } },
      indent: { right: TEXT_WIDTH - barWidth },
      children: mark(new TextRun({ text: title, size: 48, color: "1A1A1A" })),
    }),
  ];
}

/** 手册素材图里八个章节的中文标题（股权按问卷写作"股权投融资"，图里已调整字序） */
const ART_TITLES = ["人力资源", "股权投融资", "税收法律", "知识产权", "婚家传承", "国际商事", "商业刑事", "困境挽救"];

async function moduleBlocks(section: Section, seq: number, bookmark: string, numArt: Uint8Array | null): Promise<Block[]> {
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

  // 手册章节页的"01～08"是定制的窄体大数字，右下角与标题文字交错，右上角还有灰色英文小字。
  // 素材图（num-01..08.png，取自手册）把"数字 + 中文标题 + 英文名"整块做成一张图，Word 里不再拼接文字，
  // 避免不同电脑字体/行高差异导致错位。素材里的中文标题与问卷章节名一致才用图；
  // 模板章节名被改过（与图不符）时退回成"橙色大数字 + 文字标题"。
  const art = numArt && ART_TITLES[seq - 1] === name ? pngSize(numArt) : null;
  const out: Block[] = [];
  if (art) {
    const h = Math.round(84 * (art.height / 346));
    const w = Math.round((h * art.width) / art.height);
    out.push(
      new Paragraph({
        spacing: { before: 600, after: 160 },
        children: bookmarked(
          bookmark,
          new ImageRun({ type: "png", data: numArt!, transformation: { width: w, height: h } }) as unknown as TextRun
        ),
      })
    );
  } else {
    out.push(
      new Paragraph({
        spacing: { before: 600, after: 60 },
        children: [
          ...bookmarked(bookmark, new TextRun({ text: numText, bold: true, color: ORANGE, size: 132, font: { name: "Arial" } })),
          new TextRun({ text: name, color: ORANGE, size: 52 }),
        ],
      })
    );
  }
  if (meta) {
    out.push(
      new Paragraph({
        spacing: { before: 0, after: 360 },
        children: [new TextRun({ text: `风险等级：${meta}`, color: "000000", size: BODY_SIZE })],
      })
    );
  }
  if (conclusion) {
    out.push(
      new Paragraph({
        style: "BrandBody",
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 240, after: 280, line: BODY_LINE, lineRule: "exact" },
        children: phrasingToRuns(conclusion, true, ORANGE).map((r) => r),
      })
    );
  }
  out.push(...(await renderBlocks(rest, BODY_INDENT)));
  return out;
}

const TOC_CELL_CONTENT = Math.floor((11906 - 1202 * 2) / 3) - 400; // 单元格内可用宽度
const TOC_BAR_WIDTH = 1150; // 橙色短横线宽度，约为两位大号数字宽度略多
const TOC_BAR_INDENT = Math.floor((TOC_CELL_CONTENT - TOC_BAR_WIDTH) / 2);

async function contentsPage(items: Array<{ label: string; bookmark: string; page: number }>): Promise<Block[]> {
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
                // 大号数字是该章节的真实页码（PAGEREF 域，缓存值为估算页码，Word 里更新域即得精确值）；
                // 橙色短横线只比数字略宽
                new Paragraph({
                  style: "BrandTocNum",
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 80 },
                  indent: { left: TOC_BAR_INDENT, right: TOC_BAR_INDENT },
                  border: { bottom: { style: BorderStyle.SINGLE, size: 24, color: ORANGE, space: 4 } },
                  // 不能用 `\# "00"` 补零：WPS 导出 PDF/打印时会把整个域显示成"错误！图片开关必须是第一个格式编排开关"。
                  // 改为：估算页码 ≤8（实际不会到两位数）时前面放一个静态"0"，其余不补
                  children: [
                    ...(items[idx]!.page <= 8 ? [new TextRun({ text: "0" })] : []),
                    new SimpleField(`PAGEREF ${items[idx]!.bookmark} \\h`, String(items[idx]!.page)),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 60, after: 0 },
                  children: [new TextRun({ text: items[idx]!.label, size: BODY_SIZE, color: INK })],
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

function formatPhone(phone: string): string {
  const d = phone.replace(/\s+/g, "");
  return /^1\d{10}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}` : phone.trim();
}

/** 报告出具人页：参照手册倒数第二页，"姓名 联系电话 手机号 微信同号"逐行居中，无框线。 */
async function issuerPage(markData: Uint8Array | null, issuers: ReportIssuer[]): Promise<Block[]> {
  const head = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 5600, after: 300 },
    children: [
      ...(markData
        ? [new ImageRun({ type: "png", data: markData, transformation: { width: 33, height: 25 } }), new TextRun({ text: "  " })]
        : []),
      new TextRun({ text: "报告出具人", bold: true, color: ORANGE, size: 24 }),
    ],
  });
  const rows = issuers
    .filter((i) => i.name.trim() || i.phone.trim())
    .map(
      (i) =>
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 160 },
          children: [
            new TextRun({ text: i.name.trim(), color: ISSUER_COLOR, size: 21 }),
            ...(i.phone.trim()
              ? [
                  new TextRun({ text: "　联系电话　", color: ISSUER_COLOR, size: 21 }),
                  new TextRun({ text: formatPhone(i.phone), color: ISSUER_COLOR, size: 21 }),
                  new TextRun({ text: "　　微信同号", color: ISSUER_COLOR, size: 16 }),
                ]
              : []),
          ],
        })
    );
  return [head, ...rows];
}

/* -------------------- 页码估算（目录里 PAGEREF 域的缓存值） -------------------- */

const LINES_PER_PAGE = 27; // 版心高 ≈ 692pt，固定行距 25pt
const CHARS_PER_LINE = 27; // 版心宽 − 正文缩进 ≈ 390pt，四号字一行约 27 个汉字

function blockLines(node: Content): number {
  if (node.type === "paragraph" || node.type === "heading") {
    const text = phrasingToPlain((node as MdParagraph).children as PhrasingContent[]);
    return text
      .split("\n")
      .filter((t) => t.trim())
      .reduce((n, t) => n + Math.max(1, Math.ceil(t.length / CHARS_PER_LINE)), node.type === "heading" ? 0.5 : 0);
  }
  if (node.type === "list") {
    return (node.children as ListItem[]).reduce(
      (n, li) => n + (li.children as Content[]).reduce((m, c) => m + blockLines(c), 0),
      0
    );
  }
  if (node.type === "table") return (node.children?.length ?? 1) * 2;
  return 1;
}

/** 估算一个章节占几页：标题区的固定占位 + 正文行数，每章另起一页。 */
function estimateSectionPages(section: Section, kind: "module" | "right" | "bar"): number {
  const head = kind === "module" ? 6 : kind === "right" ? 5 : 6;
  const lines = head + section.blocks.reduce((n, b) => n + blockLines(b), 0);
  return Math.max(1, Math.ceil(lines / LINES_PER_PAGE));
}

/* -------------------- 组装 -------------------- */

export async function buildBrandReportDocument(
  markdown: string,
  opts: { companyName: string; issueDate: Date; issuers?: ReportIssuer[]; draft?: boolean }
) {

  // 整改建议各阶段标题里的时间窗口（"1 个月内"等）不再显示，旧报告也一并去掉
  const { preamble, sections: parsed } = parseSections(markdown.replace(/（\s*\d+\s*(?:[–\-~～]\s*\d+)?\s*个月内\s*）/g, ""));
  // 手册顺序：摘要 → 三方背景信息 → 各模块 → 整改建议 → 免责声明；报告里三方背景原本排在摘要前，这里对调
  const sections = [...parsed];
  // 免责声明不放在正文末尾，而是单独一页放在目录之前（客户试用后的调整）
  const disclaimerIdx = sections.findIndex((s) => s.title === "免责声明");
  const disclaimer = disclaimerIdx >= 0 ? sections.splice(disclaimerIdx, 1)[0]! : null;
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

  // 章节大数字素材 num-01..08.png（取自手册，与问卷八个章节一一对应）；缺失时回退为文字数字
  const numArts = await Promise.all(Array.from({ length: 8 }, (_, i) => loadAsset(`num-${String(i + 1).padStart(2, "0")}.png`)));

  // 每个章节单独一个 Word 节（新起一页），避免用"段前分页"格式（Word 里会显示成左侧的小黑点）
  const groups: Block[][] = [];
  const tocItems: Array<{ label: string; bookmark: string; page: number }> = [];
  let moduleSeq = 0;
  let nextPage = 1;
  for (const [si2, s] of sections.entries()) {
    const g: Block[] = [];
    const bookmark = `sec_${si2}`;
    const kind = isModule(s.title) ? "module" : isSummary(s.title) || isThirdParty(s.title) ? "right" : "bar";
    tocItems.push({ label: tocLabel(s.title), bookmark, page: nextPage });
    nextPage += estimateSectionPages(s, kind);
    if (isModule(s.title)) {
      moduleSeq += 1;
      g.push(...(await moduleBlocks(s, moduleSeq, bookmark, moduleSeq <= 8 ? numArts[moduleSeq - 1] ?? null : null)));
    } else {
      g.push(...(await sectionTitleBlocks(s.title, kind === "right" ? "right" : "bar", bookmark)));
      if (isSummary(s.title) && scoreLine) {
        g.push(
          new Paragraph({
            spacing: { before: 0, after: 200 },
            indent: { left: BODY_INDENT },
            children: [new TextRun({ text: scoreLine.replace(/\s+/g, " "), color: GRAY, size: BODY_SIZE })],
          })
        );
      }
      g.push(...(await renderBlocks(s.blocks, BODY_INDENT)));
    }
    groups.push(g);
  }
  if (groups.length === 0) groups.push(await renderBlocks(preamble, BODY_INDENT));

  const disclaimerBlocks: Block[] = disclaimer
    ? [...(await sectionTitleBlocks(disclaimer.title, "bar", "sec_disclaimer")), ...(await renderBlocks(disclaimer.blocks, BODY_INDENT))]
    : [];

  const wmBytes = opts.draft ? await loadDraftWatermark() : null;
  const wm = () => (wmBytes ? [watermarkParagraph(DOCX, wmBytes)] : []);
  const makeHeader = () =>
    new Header({
      children: [
        new Paragraph({
          tabStops: [{ type: TabStopType.RIGHT, position: 9500 }],
          border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF", space: 4 } },
          spacing: { after: 0 },
          children: [
            new TextRun({ text: "1+N", bold: true, size: 14, color: "1A1A1A", font: { name: "Arial" } }),
            new TextRun({ text: " Corporate Legal Health Check Report", size: 14, color: "595959", font: { name: "Arial" } }),
            new TextRun({ text: "\t" }),
            ...(logoBytes
              ? [new ImageRun({ type: "png", data: logoBytes, transformation: { width: 62, height: 12.5 } })]
              : []),
          ],
        }),
        ...wm(),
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

  // 无页眉页脚的页（封面、免责声明、出具人、封底）：草稿时页眉里只放水印；每节各用一个新实例
  const blankHeader = () => new Header({ children: [new Paragraph({ children: [] }), ...wm()] });
  const blankFooter = () => new Footer({ children: [new Paragraph({ children: [] })] });
  const noChrome = () => ({ headers: { default: blankHeader() }, footers: { default: blankFooter() } });
  const wmOnly = () => (wmBytes ? { headers: { default: blankHeader() } } : {});
  const page = (margin: { top: number; bottom: number; left: number; right: number }, extra: object = {}) => ({
    page: { margin, ...extra },
  });
  const full = { top: 720, bottom: 720, left: 720, right: 720 };

  return new Document({
    styles: {
      default: {
        document: { run: { font: FONT, size: 20, color: INK }, paragraph: { spacing: { after: 100 } } },
      },
      // 正文：等线、四号（14pt）、固定行距 25 磅、段后 0（段间距与行距一致）
      paragraphStyles: [
        {
          id: "BrandBody",
          name: "Brand Body",
          basedOn: "Normal",
          quickFormat: true,
          run: { font: FONT, size: 28, color: INK },
          paragraph: { spacing: { before: 0, after: 0, line: BODY_LINE, lineRule: "exact" } },
        },
        {
          id: "BrandTocNum",
          name: "Brand Toc Number",
          basedOn: "Normal",
          run: { font: { name: "Arial" }, size: 84, color: "B3B3B3" },
        },
      ],
    },
    sections: [
      {
        properties: page(full),
        ...wmOnly(),
        children: coverBytes ? [await floatingFullPage(coverBytes)] : [new Paragraph({ children: [new TextRun({ text: "企业法律顾问体检报告", size: 56, bold: true })] })],
      },
      ...(disclaimerBlocks.length
        ? [{ properties: page({ top: 1440, bottom: 1440, left: 1202, right: 1202 }), ...wmOnly(), children: disclaimerBlocks }]
        : []),
      { properties: page({ top: 1440, bottom: 1440, left: 1202, right: 1202 }), ...wmOnly(), children: await contentsPage(tocItems) },
      ...groups.map((children, i) => ({
        properties: page({ top: 1700, bottom: 1300, left: 1202, right: 1202 }, i === 0 ? { pageNumbers: { start: 1 } } : {}),
        // 页眉页脚只在第一个正文节声明，后面的节自动沿用
        // 草稿时每个节都要自带页眉（水印），否则后面的节不继承水印
        ...(i === 0
          ? { headers: { default: makeHeader() }, footers: { default: footer } }
          : wmBytes
            ? { headers: { default: makeHeader() } }
            : {}),
        children,
      })),
      { properties: page({ top: 1440, bottom: 1440, left: 1702, right: 1702 }), ...noChrome(), children: await issuerPage(markBytes, opts.issuers ?? []) },
      {
        properties: page(full),
        ...noChrome(),
        children: orangeBytes ? [await floatingFullPage(orangeBytes)] : [new Paragraph({ children: [] })],
      },
    ],
  });
}
