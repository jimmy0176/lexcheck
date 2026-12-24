import type { Content, PhrasingContent, Root, Paragraph as MdParagraph, Heading } from "mdast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { AlignmentType, HeadingLevel, Paragraph, Table, TextRun } from "docx";
import { blockToDocx, phrasingToPlain, phrasingToRuns } from "@/lib/quick-exam-markdown-docx";

/**
 * 公文式正文（蓝封面 · 公文正文 / 橙色简约两个版式共用）：宋体正文两端对齐、首行缩进 2 字，
 * 黑体黑色标题，模块标题后的"优先级"用小号常规字。字体和字号的默认值在 report-docx.ts 的样式里定义。
 */

const BODY_INDENT = { firstLine: 480 };
const META_LINE = /^(委托方|出具单位|总分)：/;
const PRIORITY_SUFFIX = /^(.*?)[\s　]+((?:优先级|风险等级)：.*)$/;
const STAGE_LINE = /^第[一二三四五六七八九十]+阶段/;

/** LLM 常用单个换行分段，Markdown 会把它并成一行；这里按换行拆成多段。 */
function splitByLine(nodes: readonly PhrasingContent[]): PhrasingContent[][] {
  const lines: PhrasingContent[][] = [[]];
  for (const n of nodes) {
    if (n.type === "break") {
      lines.push([]);
    } else if (n.type === "text") {
      n.value.split("\n").forEach((value, i) => {
        if (i > 0) lines.push([]);
        if (value) lines[lines.length - 1]!.push({ type: "text", value });
      });
    } else {
      lines[lines.length - 1]!.push(n);
    }
  }
  return lines.filter((line) => phrasingToPlain(line).trim());
}

function headingToDocx(h: Heading): Paragraph {
  const plain = phrasingToPlain(h.children as PhrasingContent[]);
  if (h.depth === 1) {
    return new Paragraph({
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.CENTER,
      children: phrasingToRuns(h.children as PhrasingContent[]),
    });
  }
  const suffix = h.depth === 2 ? PRIORITY_SUFFIX.exec(plain) : null;
  if (suffix) {
    return new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [
        new TextRun({ text: `${suffix[1]} ` }),
        new TextRun({ text: suffix[2]!, bold: false, size: 21, font: "宋体" }),
      ],
    });
  }
  return new Paragraph({
    heading: h.depth === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
    children: phrasingToRuns(h.children as PhrasingContent[]),
  });
}

function paragraphToDocx(p: MdParagraph, beforeFirstSection: boolean): Paragraph[] {
  return splitByLine(p.children as PhrasingContent[]).map((line) => {
    const plain = phrasingToPlain(line).trim();
    const boldOnly = line.length === 1 && line[0]!.type === "strong";
    if (META_LINE.test(plain)) {
      // 抬头两行整行加粗、小一号
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: plain, bold: true, size: 21 })],
      });
    }
    if (boldOnly && STAGE_LINE.test(plain)) {
      return new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun({ text: plain })] });
    }
    return new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      // 加粗的一句话结论和正文开头的信息行顶格，其余正文首行缩进
      indent: boldOnly || beforeFirstSection ? undefined : BODY_INDENT,
      children: phrasingToRuns(line),
    });
  });
}

export function markdownToFormalDocxChildren(markdown: string): (Paragraph | Table)[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root;
  const children: (Paragraph | Table)[] = [];
  let beforeFirstSection = true;
  for (const block of tree.children as Content[]) {
    if (block.type === "heading") {
      if (block.depth > 1) beforeFirstSection = false;
      children.push(headingToDocx(block));
    } else if (block.type === "paragraph") {
      children.push(...paragraphToDocx(block, beforeFirstSection));
    } else {
      children.push(...blockToDocx(block, { tableRowCounts: [], plain: true }));
    }
  }
  return children;
}
