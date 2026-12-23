"use client";

import { buildReportDocxDocument } from "@/lib/report-docx";
import { parseReportLayout } from "@/lib/report-layouts";

function triggerDownload(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function safeBaseName(raw: string) {
  const t = raw.trim().replace(/[/\\?%*:|"<>]/g, "_").slice(0, 80);
  return t || "体检报告";
}

function timeSuffix(d: Date) {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `_${mm}-${dd}_${hh}-${min}`;
}

export function downloadQuickExamMarkdown(text: string, baseName: string, draft = false) {
  const body = draft ? `> 【非正式版 · 草稿】本报告尚未经出具律师定稿确认，请勿对外提供。\n\n${text}` : text;
  const blob = new Blob([body], { type: "text/markdown;charset=utf-8" });
  triggerDownload(blob, `${safeBaseName(baseName)}.md`);
}

export async function downloadQuickExamDocx(
  text: string,
  baseName: string,
  generatedAt: Date = new Date(),
  companyName?: string | null,
  token?: string,
  /** 未定稿时为 true：每页带「非正式版 · 草稿」水印 */
  draft = false
) {
  const { Packer } = await import("docx");
  const res = await fetch("/api/lawyer/me/report-layout");
  if (!res.ok) throw new Error("读取版式设置失败，请刷新页面后重试");
  const { layout } = (await res.json()) as { layout?: string };
  let issuers: Array<{ name: string; phone: string }> | undefined;
  if (token) {
    try {
      const r = await fetch(`/api/lawyer/checkups/${encodeURIComponent(token)}/report`);
      if (r.ok) {
        const j = (await r.json()) as {
          issuers: Array<{ name: string; phone: string }> | null;
          defaultIssuer: { name: string; phone: string };
        };
        issuers = j.issuers ?? [j.defaultIssuer];
      }
    } catch {
      // 读取失败时出具人页只显示标题，不阻断导出
    }
  }
  const doc = await buildReportDocxDocument(text, {
    issuers,
    companyName,
    issueDate: generatedAt,
    layout: parseReportLayout(layout),
    draft,
  });
  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${safeBaseName(baseName)}${timeSuffix(generatedAt)}${draft ? "_草稿" : ""}.docx`);
}

/** 将报告区域截图为多页 PDF（支持中文显示） */
export async function downloadQuickExamPdf(
  element: HTMLElement | null,
  baseName: string
) {
  if (!element) throw new Error("无可导出的内容");
  const html2canvas = (await import("html2canvas")).default;
  const { jsPDF } = await import("jspdf");
  const canvas = await html2canvas(element, {
    scale: 1.25,
    useCORS: true,
    logging: false,
    width: element.scrollWidth,
    height: element.scrollHeight,
    windowWidth: element.scrollWidth,
    windowHeight: element.scrollHeight,
  });
  const imgData = canvas.toDataURL("image/png");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "p" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const imgW = pageW;
  const imgH = (canvas.height * imgW) / canvas.width;
  let heightLeft = imgH;
  let position = 0;
  pdf.addImage(imgData, "PNG", 0, position, imgW, imgH);
  heightLeft -= pageH;
  while (heightLeft >= 0) {
    position = heightLeft - imgH;
    pdf.addPage();
    pdf.addImage(imgData, "PNG", 0, position, imgW, imgH);
    heightLeft -= pageH;
  }
  pdf.save(`${safeBaseName(baseName)}.pdf`);
}
