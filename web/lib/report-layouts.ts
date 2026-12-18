/** 体检报告 Word 版式（封面 + 正文样式）。只影响导出和邮件附件，不影响报告内容。 */
export type ReportLayoutId = "brand" | "classic" | "navy" | "orange";

export const DEFAULT_REPORT_LAYOUT: ReportLayoutId = "brand";

/** 各版式统一使用的落款名称。 */
export const REPORT_FIRM_NAME = "江苏剑桥颐华（苏州）律师事务所";

export const REPORT_LAYOUTS: Array<{ id: ReportLayoutId; label: string; description: string }> = [
  { id: "brand", label: "1+N 手册风（默认）", description: "参照《1+N 法律顾问赋能手册》：橙色封面、目录页、模块大序号页、报告出具人页与橙色封底。" },
  { id: "classic", label: "经典蓝", description: "深蓝封面，Arial 正文、彩色标题，无页码。" },
  { id: "navy", label: "蓝封面 · 公文正文", description: "深蓝封面，宋体正文、黑体黑色标题、首行缩进，带页码。" },
  { id: "orange", label: "橙色简约", description: "白底橙色封面，宋体正文、黑体黑色标题、首行缩进，带页码。" },
];

export function parseReportLayout(value: unknown): ReportLayoutId {
  return REPORT_LAYOUTS.some((l) => l.id === value) ? (value as ReportLayoutId) : DEFAULT_REPORT_LAYOUT;
}
