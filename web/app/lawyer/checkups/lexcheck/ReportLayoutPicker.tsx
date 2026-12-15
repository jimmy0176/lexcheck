"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { REPORT_LAYOUTS, parseReportLayout, type ReportLayoutId } from "@/lib/report-layouts";

/** "AI配置 → 版式设计"：选择 Word 导出和邮件附件使用的版式，按律师账号保存。 */
export function ReportLayoutPicker() {
  const [selected, setSelected] = useState<ReportLayoutId | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/lawyer/me/report-layout")
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const json = (await res.json()) as { layout?: string };
        if (!cancelled) setSelected(parseReportLayout(json.layout));
      })
      .catch(() => {
        if (!cancelled) setMsg("读取版式设置失败，请刷新页面后重试");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function choose(layout: ReportLayoutId) {
    if (busy || layout === selected) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/lawyer/me/report-layout", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layout }),
      });
      if (!res.ok) throw new Error();
      setSelected(layout);
      setMsg("已保存，之后导出和发送的 Word 报告使用该版式");
    } catch {
      setMsg("保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <p className="text-sm text-muted-foreground">
        版式决定 Word 报告的封面和正文样式，对你名下所有报告生效（包括已生成的报告），不改变报告内容和网页预览。
      </p>
      <div className="mt-3 grid gap-4 lg:grid-cols-3">
        {REPORT_LAYOUTS.map((layout) => (
          <button
            key={layout.id}
            type="button"
            aria-pressed={selected === layout.id}
            disabled={busy || selected === null}
            onClick={() => void choose(layout.id)}
            className={cn(
              "rounded-lg border-2 p-3 text-left transition-colors",
              selected === layout.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/assets/layout-${layout.id}.png`}
              alt={`${layout.label}版式的封面和正文示例`}
              className="w-full rounded border border-border bg-white"
            />
            <div className="mt-2 text-base font-medium">
              {layout.label}
              {selected === layout.id ? <span className="ml-2 text-sm text-primary">使用中</span> : null}
            </div>
            <div className="mt-1 text-sm text-muted-foreground">{layout.description}</div>
          </button>
        ))}
      </div>
      {msg ? <div className="mt-3 text-sm text-muted-foreground">{msg}</div> : null}
    </div>
  );
}
