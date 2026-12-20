"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { CHECKUP_REPORT_GUARDRAILS } from "@/lib/dd-segment-default-templates";
import {
  REPORT_MODES,
  REPORT_MODE_META,
  createTemplate,
  defaultTextOfMode,
  deleteTemplate,
  ensureTemplatesSeeded,
  getActiveTemplateId,
  loadTemplates,
  setActiveTemplateId,
  upsertTemplate,
  type ReportMode,
  type ReportTemplate,
} from "@/lib/checkup-report-templates";

type Draft = { name: string; mode: ReportMode; text: string; llmSource: string };

function toDraft(t: ReportTemplate): Draft {
  return { name: t.name, mode: t.mode, text: t.text, llmSource: t.llmSource };
}

/**
 * "AI配置 → 模版设置"：左侧列出全部模版（卡片带大模型参与度），右侧编辑当前模版。
 * 没有"只读默认版"：新建时选好参与度，自动预填该参与度的默认内容，之后随意修改，想要原始默认内容再新建即可。
 */
export function TemplateSettingsPanel({ token }: { token: string }) {
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [profiles, setProfiles] = useState<Array<{ source: string; model: string }>>([]);
  const [ready, setReady] = useState(false);

  // localStorage 只能在客户端读取，挂载后再初始化，避免和服务端渲染的初始内容不一致。
  useEffect(() => {
    ensureTemplatesSeeded(token);
    const list = loadTemplates();
    const act = getActiveTemplateId();
    const first = list.find((t) => t.id === act) ?? list[0] ?? null;
    /* eslint-disable react-hooks/set-state-in-effect -- 必须挂载后读 localStorage，否则与服务端渲染不一致 */
    setTemplates(list);
    setActiveId(act);
    setPickedId(first?.id ?? null);
    setDraft(first ? toDraft(first) : null);
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [token]);

  useEffect(() => {
    fetch("/api/lawyer/llm/profiles")
      .then((res) => res.json())
      .then((json: { profiles?: Array<{ source: string; model: string }> }) => setProfiles(json.profiles ?? []))
      .catch(() => {
        // 拿不到列表时只保留"自动"选项，不影响编辑
      });
  }, []);

  const picked = useMemo(() => templates.find((t) => t.id === pickedId) ?? null, [templates, pickedId]);
  const dirty = Boolean(
    picked &&
      draft &&
      (draft.name !== picked.name ||
        draft.mode !== picked.mode ||
        draft.text !== picked.text ||
        draft.llmSource !== picked.llmSource)
  );

  function refresh(selectId: string | null) {
    const list = loadTemplates();
    setTemplates(list);
    setActiveId(getActiveTemplateId());
    const sel = list.find((t) => t.id === selectId) ?? null;
    setPickedId(sel?.id ?? null);
    setDraft(sel ? toDraft(sel) : null);
  }

  function confirmDiscard(): boolean {
    return !dirty || window.confirm("当前模版有未保存的修改，切换后将丢弃，是否继续？");
  }

  function handleSelect(id: string) {
    if (id === pickedId || !confirmDiscard()) return;
    refresh(id);
  }

  function handleNew() {
    if (!confirmDiscard()) return;
    // 默认按中参与度新建；在右侧顶部切换参与度即可换成对应的默认内容
    const t = createTemplate("fusion");
    refresh(t.id);
  }

  function handleModeChange(next: ReportMode) {
    if (!draft || next === draft.mode) return;
    const curDefault = defaultTextOfMode(draft.mode).trim();
    const untouched = draft.text.trim() === "" || draft.text.trim() === curDefault;
    if (!untouched && !window.confirm("切换参与度将用新参与度的默认内容替换当前正文，是否继续？")) return;
    setDraft({ ...draft, mode: next, text: defaultTextOfMode(next) });
  }

  function save(): ReportTemplate | null {
    if (!picked || !draft) return null;
    const saved = upsertTemplate({
      ...picked,
      name: draft.name.trim() || "未命名模版",
      mode: draft.mode,
      text: draft.text,
      llmSource: draft.llmSource,
    });
    refresh(saved.id);
    return saved;
  }

  function handleEnable() {
    const saved = dirty ? save() : picked;
    if (!saved) return;
    setActiveTemplateId(saved.id);
    setActiveId(saved.id);
  }

  function handleDelete() {
    if (!picked) return;
    if (!window.confirm(`确认删除模版「${picked.name}」？此操作不可撤销。`)) return;
    deleteTemplate(picked.id);
    const rest = loadTemplates();
    refresh(rest[0]?.id ?? null);
  }

  if (!ready) return null;

  const isActive = Boolean(picked && picked.id === activeId);
  const guardrail = draft ? (CHECKUP_REPORT_GUARDRAILS[REPORT_MODE_META[draft.mode].sectionKey] ?? "") : "";

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-lg border bg-background">
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="flex min-h-0 w-full shrink-0 flex-col border-b lg:w-[min(30%,300px)] lg:border-b-0 lg:border-r">
          <div className="shrink-0 border-b px-3 py-2.5 sm:px-4">
            <Button type="button" size="sm" variant="outline" className="w-full gap-1" onClick={handleNew}>
              <Plus className="h-4 w-4" />
              新建模版
            </Button>
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4">
            {templates.length === 0 ? (
              <p className="px-1 py-6 text-center text-xs text-muted-foreground">
                还没有模版，点击上方「新建模版」，会按所选参与度预填默认内容。
              </p>
            ) : null}
            {templates.map((t) => {
              const sel = t.id === pickedId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelect(t.id)}
                  className={cn(
                    "block w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
                    sel
                      ? "border-primary bg-primary/5 shadow-sm"
                      : "border-border/80 bg-card hover:border-primary/40 hover:bg-muted/40"
                  )}
                >
                  <div className="text-sm font-medium leading-snug text-foreground">{t.name}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                      {REPORT_MODE_META[t.mode].label}
                    </span>
                    {t.id === activeId ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                        <span aria-hidden>✓</span> 已启用
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {draft ? (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5">
                <div className="space-y-1.5">
                  <span className="text-xs text-muted-foreground">大模型参与度</span>
                  <div className="grid gap-2 md:grid-cols-3">
                    {REPORT_MODES.map((m) => {
                      const meta = REPORT_MODE_META[m];
                      const on = draft.mode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => handleModeChange(m)}
                          className={cn(
                            "rounded-lg border px-3 py-2 text-left transition-colors",
                            on ? "border-primary bg-primary/5" : "border-border/80 hover:border-primary/40 hover:bg-muted/40"
                          )}
                        >
                          <div className={cn("text-sm font-medium", on ? "text-primary" : "text-foreground")}>
                            {meta.level}
                          </div>
                          <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{meta.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">模版名称</span>
                    <input
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">使用的模型</span>
                    <select
                      value={draft.llmSource}
                      onChange={(e) => setDraft({ ...draft, llmSource: e.target.value })}
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="">自动（按默认顺序）</option>
                      {profiles.map((p) => (
                        <option key={p.source} value={p.source}>
                          {p.model}-{p.source === "own" ? "自用" : p.source === "shared" ? "共用" : "共用备用"}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {guardrail ? (
                  <div className="mt-3 rounded-md border border-border/80 bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground">系统固定要求（不可修改）：</span>
                    <div className="mt-1 whitespace-pre-wrap">{guardrail}</div>
                  </div>
                ) : null}

                <label className="mt-3 flex min-h-0 flex-1 flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">提示词内容</span>
                  <Textarea
                    value={draft.text}
                    onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                    className="min-h-[360px] flex-1 resize-y text-sm leading-relaxed"
                    placeholder="语气、结构、分段等与生成效果相关的说明"
                  />
                </label>
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-background px-4 py-3 sm:px-5">
                <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={handleDelete}>
                  删除
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  {dirty ? <span className="text-xs text-amber-600">有未保存的修改</span> : null}
                  <Button type="button" variant="outline" size="sm" disabled={!dirty} onClick={save}>
                    保存
                  </Button>
                  <Button type="button" size="sm" disabled={isActive && !dirty} onClick={handleEnable}>
                    {isActive ? (dirty ? "保存并更新启用" : "已启用") : dirty ? "保存并启用" : "启用"}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              选择左侧模版进行编辑，或新建一个模版。
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
