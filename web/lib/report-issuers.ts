import type { ReportIssuer } from "@/lib/report-docx-brand";

/** 校验并清洗前端提交的出具人列表（最多 10 行，姓名/电话各自限长）。 */
export function normalizeIssuers(input: unknown): ReportIssuer[] | null {
  if (!Array.isArray(input)) return null;
  const out: ReportIssuer[] = [];
  for (const row of input.slice(0, 10)) {
    if (!row || typeof row !== "object") continue;
    const name = typeof (row as ReportIssuer).name === "string" ? (row as ReportIssuer).name.trim().slice(0, 30) : "";
    const phone = typeof (row as ReportIssuer).phone === "string" ? (row as ReportIssuer).phone.trim().slice(0, 30) : "";
    if (name || phone) out.push({ name, phone });
  }
  return out;
}

export function issuersFromJson(value: unknown): ReportIssuer[] | null {
  const list = normalizeIssuers(value);
  return list && list.length > 0 ? list : null;
}
