"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Settings2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CHECKUP_REPORT_THIRDPARTY_SECTION_KEY,
  CHECKUP_REPORT_DISCLAIMER_SECTION_KEY,
  CHECKUP_REPORT_PROMPT_DEFAULTS,
  CHECKUP_REPORT_PROMPT_VERSION,
  isLegacyCheckupPromptDefault,
} from "@/lib/dd-segment-default-templates";
import { DEFAULT_PRIORITY_THRESHOLDS, PRIORITY_THRESHOLDS_STORAGE_KEY } from "@/lib/checkup-report-assemble";
import type { Answers, QuestionnaireSection } from "@/lib/questionnaire-types";
import {
  REPORT_MODE_META,
  ensureTemplatesSeeded,
  resolveActiveTemplate,
  type ResolvedTemplate,
} from "@/lib/checkup-report-templates";
import { PromptConfigPanel } from "./PromptConfigPanel";
import { QuestionnaireCompactText } from "./QuestionnaireCompactText";
import { CheckupReportHistoryPanel } from "./CheckupReportHistoryPanel";
import { downloadQuickExamDocx, downloadQuickExamMarkdown } from "./export-quick-exam-report";
import { QuickExamReportMarkdown } from "./QuickExamReportMarkdown";
import { ThirdPartyReportBox } from "./ThirdPartyReportBox";

function checkupReportStorageKey(t: string) {
  return `lexcheck:checkup-report:text:v1:${t}`;
}

/** generatedAt 为 null 表示旧格式缓存（改造前只存纯文本，没有时间戳），没法参与"谁更新"的比较。 */
type CachedReport = { text: string; generatedAt: string | null };

function readCachedReport(token: string): CachedReport | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(checkupReportStorageKey(token));
  if (!raw) return null;
  if (raw.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as Partial<{ text: string; generatedAt: string }>;
      if (typeof parsed.text === "string") {
        return { text: parsed.text, generatedAt: parsed.generatedAt ?? null };
      }
    } catch {
      // 落到下面按纯文本处理
    }
  }
  return { text: raw, generatedAt: null };
}

function writeCachedReport(token: string, text: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    checkupReportStorageKey(token),
    JSON.stringify({ text, generatedAt: new Date().toISOString() })
  );
}

/**
 * 页面初次打开、或从历史版本"返回最新"时，应该显示的到底是哪一份：
 * 数据库里已保存的报告，和本地缓存的最近一次生成结果，谁的时间更新就用谁——
 * 之前的逻辑是"只要数据库有保存过的报告就一律用它"，导致律师生成了新报告但没点"保存"时，
 * 刷新页面反而看到更早之前保存的旧版本，只有绕一圈去历史报告点开再点"返回最新"才能看到真正最新的内容。
 *
 * 旧格式缓存（generatedAt 为 null，即这次改造之前写入、还没被新一次生成覆盖掉的缓存）没法比较时间，
 * 这里改用一个更保守但更实用的判断：内容和数据库已保存版本不一样，就大概率是一次没保存的更新生成，
 * 优先展示它——总比让律师"感觉丢了最近一次生成结果"要好；内容和已保存版本一样则无所谓，直接用数据库版本。
 * 这只是一次性的兼容处理，缓存一旦被新一次生成覆盖（带上真实时间戳），就会走上面的精确比较分支。
 */
function resolveLatestReportText(
  token: string,
  initialFinalReport: { reportText: string; updatedAt: string } | null
): string {
  const cached = readCachedReport(token);
  if (!initialFinalReport?.reportText) return cached?.text ?? "";
  if (!cached) return initialFinalReport.reportText;
  if (cached.generatedAt == null) {
    return cached.text !== initialFinalReport.reportText ? cached.text : initialFinalReport.reportText;
  }
  const cachedTime = new Date(cached.generatedAt).getTime();
  const savedTime = new Date(initialFinalReport.updatedAt).getTime();
  if (Number.isFinite(cachedTime) && Number.isFinite(savedTime) && cachedTime > savedTime) {
    return cached.text;
  }
  return initialFinalReport.reportText;
}

const GEN_DURATION_HISTORY_SIZE = 10;

function genDurationStorageKey(mode: string) {
  return `lexcheck:checkup-report:gen-duration:${mode}`;
}

function readAvgGenDurationMs(mode: string): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(genDurationStorageKey(mode));
    if (!raw) return null;
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const nums = arr.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (nums.length === 0) return null;
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  } catch {
    return null;
  }
}

/** 只记录成功生成的耗时——失败/未调用大模型的情况耗时没有参考意义，会拉偏平均值。 */
function recordGenDuration(mode: string, durationMs: number) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(genDurationStorageKey(mode));
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    const prev = Array.isArray(arr) ? arr.filter((v): v is number => typeof v === "number") : [];
    const next = [...prev, durationMs].slice(-GEN_DURATION_HISTORY_SIZE);
    localStorage.setItem(genDurationStorageKey(mode), JSON.stringify(next));
  } catch {
    // 忽略，不影响生成本身
  }
}

function checkupPromptStorageKey(token: string, sectionKey: string) {
  return `lexcheck:dd-segment:${token}:${sectionKey}:prompt`;
}

function checkupPromptVersionStorageKey(token: string, sectionKey: string) {
  return `lexcheck:dd-segment:${token}:${sectionKey}:version`;
}

/** 读取律师在"AI配置"页面为该模式启用的效果文案；从未打开过该标签页时，用默认版兜底并顺手写入本地存储。 */
function readOrSeedCheckupPrompt(token: string, sectionKey: string): string {
  if (typeof window === "undefined") return "";
  const pk = checkupPromptStorageKey(token, sectionKey);
  const vk = checkupPromptVersionStorageKey(token, sectionKey);
  const storedVersion = localStorage.getItem(vk) ?? "";
  const stored = localStorage.getItem(pk) ?? "";
  const current = storedVersion === CHECKUP_REPORT_PROMPT_VERSION && stored.trim();
  if (current && !isLegacyCheckupPromptDefault(sectionKey, stored)) return stored;
  const fallback = CHECKUP_REPORT_PROMPT_DEFAULTS[sectionKey] ?? "";
  localStorage.setItem(pk, fallback);
  localStorage.setItem(vk, CHECKUP_REPORT_PROMPT_VERSION);
  return fallback;
}

function readPriorityThresholds() {
  if (typeof window === "undefined") return DEFAULT_PRIORITY_THRESHOLDS;
  try {
    const raw = localStorage.getItem(PRIORITY_THRESHOLDS_STORAGE_KEY);
    if (!raw) return DEFAULT_PRIORITY_THRESHOLDS;
    const parsed = JSON.parse(raw) as Partial<typeof DEFAULT_PRIORITY_THRESHOLDS>;
    return {
      low: typeof parsed.low === "number" ? parsed.low : DEFAULT_PRIORITY_THRESHOLDS.low,
      mid: typeof parsed.mid === "number" ? parsed.mid : DEFAULT_PRIORITY_THRESHOLDS.mid,
      midHigh: typeof parsed.midHigh === "number" ? parsed.midHigh : DEFAULT_PRIORITY_THRESHOLDS.midHigh,
    };
  } catch {
    return DEFAULT_PRIORITY_THRESHOLDS;
  }
}

function isQuestionAnswered(a: Answers[string] | undefined): boolean {
  if (!a) return false;
  if (a.kind === "single_choice") return !!a.value;
  if (a.kind === "textarea") return a.value.trim().length > 0;
  if (a.kind === "multi_choice_with_other") {
    return a.values.length > 0 || (a.otherText ?? "").trim().length > 0;
  }
  return false;
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "00:00";
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

type FinalReportState = {
  reportText: string;
  updatedAt: string;
  finalizedAt: string | null;
  emailSentAt: string | null;
  emailSentTo: string | null;
};

export function CheckupReportPanel({
  token,
  sections,
  answers,
  companyName,
  contactName,
  contactPhone,
  questionnaireStatus,
  submittedAt,
  questionnaireVersion,
  initialFinalReport,
  clientEmail,
}: {
  token: string;
  sections: QuestionnaireSection[];
  answers: Answers;
  companyName: string | null;
  contactName: string | null;
  contactPhone: string | null;
  questionnaireStatus: "draft" | "submitted";
  submittedAt: Date | null;
  questionnaireVersion: string | null;
  initialFinalReport: FinalReportState | null;
  clientEmail: string | null;
}) {
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"questionnaire" | "report" | "history">("report");
  const [qDetailMode, setQDetailMode] = useState<"risk-only" | "all">("risk-only");
  // 生成模式、提示词、模型来源都来自"AI配置 → 模版设置"里当前启用的模版；挂载后（以及关闭 AI配置 弹窗时）再读 localStorage
  const [activeTpl, setActiveTpl] = useState<ResolvedTemplate | null>(null);
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [reportText, setReportText] = useState(initialFinalReport?.reportText ?? "");
  const [editMode, setEditMode] = useState(false);
  const [savedReportText, setSavedReportText] = useState(initialFinalReport?.reportText ?? "");
  const [savingReport, setSavingReport] = useState(false);
  const [finalizedAt, setFinalizedAt] = useState<string | null>(initialFinalReport?.finalizedAt ?? null);
  const [finalizing, setFinalizing] = useState(false);
  const [emailSentAt, setEmailSentAt] = useState<string | null>(initialFinalReport?.emailSentAt ?? null);
  const [emailSentTo, setEmailSentTo] = useState<string | null>(initialFinalReport?.emailSentTo ?? null);
  const [showSendPanel, setShowSendPanel] = useState(false);
  const [sendTo, setSendTo] = useState(clientEmail ?? "");
  const [sendSubject, setSendSubject] = useState("");
  const [sendMessage, setSendMessage] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [selectedHistoryJobId, setSelectedHistoryJobId] = useState<string | null>(null);
  const [selectedHistoryCreatedAt, setSelectedHistoryCreatedAt] = useState<string | null>(null);
  const [runDetail, setRunDetail] = useState<{
    moduleCount: number | null;
    startedAt: number | null;
    endedAt: number | null;
  }>({ moduleCount: null, startedAt: null, endedAt: null });
  const [genStage, setGenStage] = useState<string | null>(null);
  const [avgDurationMs, setAvgDurationMs] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const reportBodyRef = useRef<HTMLDivElement | null>(null);
  const stageTimersRef = useRef<number[]>([]);

  const { answeredQuestions, totalQuestions } = useMemo(() => {
    let total = 0;
    let answered = 0;
    for (const section of sections) {
      for (const q of section.questions) {
        total += 1;
        if (isQuestionAnswered(answers[q.qid])) answered += 1;
      }
    }
    return { answeredQuestions: answered, totalQuestions: total };
  }, [sections, answers]);

  function clearStageTimers() {
    stageTimersRef.current.forEach((id) => window.clearTimeout(id));
    stageTimersRef.current = [];
  }

  useEffect(() => () => clearStageTimers(), []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setReportText(resolveLatestReportText(token, initialFinalReport));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    const onEvt = (e: Event) => {
      const ce = e as CustomEvent<{ token?: string; jobId?: string; reportText?: string; createdAt?: string }>;
      if (ce.detail?.token !== token || !ce.detail.reportText) return;
      setReportText(ce.detail.reportText);
      setSelectedHistoryJobId(ce.detail.jobId ?? null);
      setSelectedHistoryCreatedAt(ce.detail.createdAt ?? null);
      setActiveTab("report");
      setErr(null);
    };
    window.addEventListener("lexcheck:load-history-report", onEvt as EventListener);
    return () => window.removeEventListener("lexcheck:load-history-report", onEvt as EventListener);
  }, [token]);

  useEffect(() => {
    if (!genBusy || runDetail.endedAt != null) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [genBusy, runDetail.endedAt]);

  useEffect(() => {
    ensureTemplatesSeeded(token);
    setActiveTpl(resolveActiveTemplate());
  }, [token]);

  function closeAiConfig() {
    setAiConfigOpen(false);
    setActiveTpl(resolveActiveTemplate());
  }

  const genAbortRef = useRef<AbortController | null>(null);

  function stopGenerate() {
    genAbortRef.current?.abort();
  }

  async function generateReport() {
    // 以生成时刻启用的模版为准（刚在 AI配置 里改完也能立即生效）
    const tpl = resolveActiveTemplate();
    setActiveTpl(tpl);
    if (!tpl.template) {
      setErr("当前没有启用的生成模版，请先点击「AI配置」新建并启用一个模版。");
      return;
    }
    const reportMode = tpl.mode;
    const controller = new AbortController();
    genAbortRef.current = controller;
    setErr(null);
    setMsg(null);
    clearStageTimers();
    const startedAt = Date.now();
    setRunDetail({ moduleCount: null, startedAt, endedAt: null });
    setAvgDurationMs(readAvgGenDurationMs(reportMode));
    setGenBusy(true);
    setGenStage("正在校验模型与模板配置…");
    // 高级模式是一次调用直接生成完整正文，不存在"先写摘要、再写整改建议"这种分步骤过程，
    // 用拼装/融合模式的措辞描述会失真；这里按模式分别给出准确一点的说明。
    const midStageLabel =
      reportMode === "advanced"
        ? `正在综合问卷作答内容（已作答 ${answeredQuestions}/${totalQuestions} 题）、客户自述与三方报告，交给大模型撰写完整报告正文…`
        : `正在按问卷作答内容（已作答 ${answeredQuestions}/${totalQuestions} 题）拼装风险与建议…`;
    const lateStageLabel = reportMode === "advanced" ? null : "正在调用大模型生成开头概述与整改建议…";
    stageTimersRef.current = [
      window.setTimeout(() => setGenStage(midStageLabel), 500),
      ...(lateStageLabel ? [window.setTimeout(() => setGenStage(lateStageLabel), 1800)] : []),
    ];
    try {
      const promptMd = tpl.text;
      const thirdPartyPromptMd = readOrSeedCheckupPrompt(token, CHECKUP_REPORT_THIRDPARTY_SECTION_KEY);
      const disclaimerText = readOrSeedCheckupPrompt(token, CHECKUP_REPORT_DISCLAIMER_SECTION_KEY);

      const res = await fetch(`/api/lawyer/checkups/${encodeURIComponent(token)}/checkup-report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          promptMd,
          thirdPartyPromptMd,
          disclaimerText,
          thresholds: readPriorityThresholds(),
          mode: reportMode,
          llmSource: tpl.llmSource || undefined,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        reportText?: string;
        moduleCount?: number;
        usedAi?: boolean;
        degraded?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.message ?? json.error ?? `生成失败 ${res.status}`);
      }
      if (!json.reportText?.trim()) {
        throw new Error(json.message ?? json.error ?? "未返回报告正文");
      }

      setReportText(json.reportText);
      setEditMode(false);
      setSelectedHistoryJobId(null);
      setSelectedHistoryCreatedAt(null);
      setRunDetail((d) => ({ ...d, moduleCount: json.moduleCount ?? null }));
      if (typeof window !== "undefined") {
        writeCachedReport(token, json.reportText);
        if (json.usedAi !== false) recordGenDuration(reportMode, Date.now() - startedAt);
        window.dispatchEvent(
          new CustomEvent("lexcheck:quick-exam-history-updated", { detail: { token } })
        );
      }
      // 生成的原稿自动当作已保存，律师没有手动编辑时也能直接定稿，不用多点一次"保存"；
      // 静默失败不影响报告展示，律师仍可以用"保存"按钮手动补救。
      try {
        const saveRes = await fetch(`/api/lawyer/checkups/${encodeURIComponent(token)}/report`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reportText: json.reportText }),
        });
        const saveJson = (await saveRes.json()) as {
          ok?: boolean;
          finalReport?: { reportText: string };
        };
        if (saveRes.ok && saveJson.ok && saveJson.finalReport) {
          setSavedReportText(saveJson.finalReport.reportText);
        }
      } catch {
        // 忽略：自动保存失败不阻断报告展示
      }
      if (json.usedAi === false) {
        setMsg("体检报告已生成（未使用大模型，仅拼接预设文案）");
      } else if (json.degraded) {
        setMsg("体检报告已生成（部分内容未完全生成，已用预设内容兜底，建议人工核对）");
      } else {
        setMsg("体检报告已生成");
      }
      setGenStage(null);
    } catch (e) {
      if (controller.signal.aborted) {
        setMsg("已中止生成，本次未产生新版本");
        setGenStage(null);
      } else {
        setErr(String(e));
        // 保留最后一次进度提示，便于判断卡在哪一步
      }
    } finally {
      genAbortRef.current = null;
      clearStageTimers();
      setGenBusy(false);
      setRunDetail((d) => (d.startedAt == null || d.endedAt != null ? d : { ...d, endedAt: Date.now() }));
    }
  }

  async function exportReportDocx() {
    const text = reportText.trim();
    if (!text) {
      setErr("请先生成报告内容");
      return;
    }
    setErr(null);
    const base = companyName?.trim() || `体检报告-${token.slice(0, 8)}`;
    const generatedAt = selectedHistoryCreatedAt
      ? new Date(selectedHistoryCreatedAt)
      : runDetail.endedAt != null
        ? new Date(runDetail.endedAt)
        : new Date();
    try {
      await downloadQuickExamDocx(text, base, generatedAt, companyName, token, !finalizedAt);
      setMsg(finalizedAt ? "Word 已导出" : "已导出草稿版 Word（带「非正式版」水印），定稿后可导出正式版");
    } catch (e) {
      setErr(String(e));
    }
  }

  function exportReportMarkdown() {
    const text = reportText.trim();
    if (!text) {
      setErr("请先生成报告内容");
      return;
    }
    setErr(null);
    const base = companyName?.trim() || `体检报告-${token.slice(0, 8)}`;
    downloadQuickExamMarkdown(text, base, !finalizedAt);
    setMsg(finalizedAt ? "Markdown 已导出" : "已导出草稿版 Markdown（文首标注非正式版）");
  }

  async function saveReport() {
    const text = reportText.trim();
    if (!text) {
      setErr("没有可保存的内容");
      return;
    }
    setSavingReport(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/lawyer/checkups/${encodeURIComponent(token)}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportText: text }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        finalReport?: { reportText: string; finalizedAt: string | null };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.finalReport) throw new Error(json.message ?? "保存失败");
      setSavedReportText(json.finalReport.reportText);
      setFinalizedAt(json.finalReport.finalizedAt ?? null);
      setEditMode(false);
      setMsg("已保存");
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSavingReport(false);
    }
  }

  type IssuerRow = { key: number; name: string; phone: string };
  const [issuerDialogOpen, setIssuerDialogOpen] = useState(false);
  const [finalizeConfirmed, setFinalizeConfirmed] = useState(false);
  const [issuerRows, setIssuerRows] = useState<IssuerRow[]>([]);
  const issuerKeyRef = useRef(0);
  const nextIssuerKey = () => (issuerKeyRef.current += 1);

  /** 点"定稿"先弹窗确认报告出具人：默认预填已保存的名单，没有则预填当前律师本人。 */
  async function openFinalizeDialog() {
    setErr(null);
    let rows: IssuerRow[] = [{ key: nextIssuerKey(), name: "", phone: "" }];
    try {
      const res = await fetch(`/api/lawyer/checkups/${encodeURIComponent(token)}/report`);
      if (res.ok) {
        const j = (await res.json()) as {
          issuers: Array<{ name: string; phone: string }> | null;
          defaultIssuer: { name: string; phone: string };
        };
        const list = j.issuers ?? [j.defaultIssuer];
        rows = list.map((i) => ({ key: nextIssuerKey(), name: i.name, phone: i.phone }));
      }
    } catch {
      // 读取失败时给一行空白，律师手动填写
    }
    setIssuerRows(rows);
    setFinalizeConfirmed(false);
    setIssuerDialogOpen(true);
  }

  function moveIssuer(index: number, delta: number) {
    setIssuerRows((rows) => {
      const to = index + delta;
      if (to < 0 || to >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[to]] = [next[to]!, next[index]!];
      return next;
    });
  }

  async function confirmFinalize() {
    if (!finalizeConfirmed) return;
    const issuers = issuerRows
      .map((r) => ({ name: r.name.trim(), phone: r.phone.trim() }))
      .filter((r) => r.name || r.phone);
    setIssuerDialogOpen(false);
    await toggleFinalize(true, issuers);
  }

  async function toggleFinalize(next: boolean, issuers?: Array<{ name: string; phone: string }>) {
    setFinalizing(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/lawyer/checkups/${encodeURIComponent(token)}/report`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ finalize: next, ...(next ? { confirmed: true } : {}), ...(issuers ? { issuers } : {}) }),
      });
      const json = (await res.json()) as { ok?: boolean; finalizedAt?: string | null; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "操作失败");
      setFinalizedAt(json.finalizedAt ?? null);
      setMsg(next ? "已定稿" : "已取消定稿");
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setFinalizing(false);
    }
  }

  async function sendReportEmail() {
    setSendingEmail(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/lawyer/checkups/${encodeURIComponent(token)}/report/send-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: sendTo, subject: sendSubject, message: sendMessage }),
      });
      const json = (await res.json()) as { ok?: boolean; sentTo?: string; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "发送失败");
      setEmailSentAt(new Date().toISOString());
      setEmailSentTo(json.sentTo ?? sendTo);
      setShowSendPanel(false);
      setMsg(`已发送至 ${json.sentTo ?? sendTo}`);
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSendingEmail(false);
    }
  }

  function backToLatestReport() {
    setSelectedHistoryJobId(null);
    setSelectedHistoryCreatedAt(null);
    if (typeof window !== "undefined") {
      setReportText(resolveLatestReportText(token, initialFinalReport));
    }
  }

  return (
    <div className="flex h-full flex-col">
      {issuerDialogOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-lg border bg-background p-5 shadow-xl">
            <h3 className="text-base font-semibold">确认报告出具人</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              出具人会显示在 Word 报告倒数第二页（姓名、联系电话、微信同号）。可添加多行、调整顺序，默认预填你本人；某一行留空则不显示。
            </p>
            <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">
              {issuerRows.map((row, i) => (
                <div key={row.key} className="flex items-center gap-2">
                  <input
                    value={row.name}
                    onChange={(e) =>
                      setIssuerRows((rows) => rows.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r)))
                    }
                    placeholder="姓名"
                    maxLength={30}
                    className="h-9 w-28 rounded-md border bg-background px-2.5 text-sm"
                  />
                  <input
                    value={row.phone}
                    onChange={(e) =>
                      setIssuerRows((rows) => rows.map((r) => (r.key === row.key ? { ...r, phone: e.target.value } : r)))
                    }
                    placeholder="联系电话"
                    maxLength={30}
                    className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2.5 text-sm"
                  />
                  <button
                    type="button"
                    aria-label="上移"
                    disabled={i === 0}
                    onClick={() => moveIssuer(i, -1)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                  >
                    <ArrowUp className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="下移"
                    disabled={i === issuerRows.length - 1}
                    onClick={() => moveIssuer(i, 1)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                  >
                    <ArrowDown className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="删除"
                    onClick={() => setIssuerRows((rows) => rows.filter((r) => r.key !== row.key))}
                    className="rounded p-1.5 text-destructive hover:bg-muted"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={issuerRows.length >= 10}
              onClick={() => setIssuerRows((rows) => [...rows, { key: nextIssuerKey(), name: "", phone: "" }])}
              className="mt-3 inline-flex items-center gap-1 text-sm text-primary disabled:opacity-40"
            >
              <Plus className="size-4" />
              添加一行
            </button>
            <label className="mt-4 flex cursor-pointer items-start gap-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-[var(--primary)]"
                checked={finalizeConfirmed}
                onChange={(e) => setFinalizeConfirmed(e.target.checked)}
              />
              <span>
                本人作为报告出具人，已完整阅读并核对本报告全部内容，必要的修改已完成，确认报告内容准确无误，同意据此定稿并向客户披露。
              </span>
            </label>
            <p className="mt-1.5 text-xs text-muted-foreground">
              未定稿的报告只能导出带「非正式版 · 草稿」水印的版本，且不能发送给客户。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setIssuerDialogOpen(false)}>
                取消
              </Button>
              <Button type="button" size="sm" disabled={!finalizeConfirmed} onClick={() => void confirmFinalize()}>
                确认并定稿
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-8 py-4">
        <div className="flex min-h-0 flex-1 flex-col gap-4">
          <div className="shrink-0 space-y-3">
            <div className="flex items-center gap-2">
              <Link
                href="/lawyer/checkups/lexcheck?view=report"
                className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="返回选择问卷"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
              <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground">
                {companyName?.trim() || "未填写公司名称"}
              </h1>
            </div>
            <div className="grid grid-cols-3 gap-x-8 gap-y-2">
              {[
                { label: "联系人", value: contactName?.trim() || "未填写" },
                { label: "电话号码", value: contactPhone?.trim() || "未填写" },
                { label: "问卷状态", value: questionnaireStatus === "submitted" ? "已提交" : "草稿" },
                { label: "提交时间", value: submittedAt ? submittedAt.toLocaleString() : "未提交" },
                { label: "问卷版本", value: questionnaireVersion?.trim() || "未知" },
              ].map((f) => (
                <div key={f.label} className="flex items-baseline gap-1 text-base">
                  <span className="w-24 shrink-0 text-muted-foreground">{f.label}:</span>
                  <span className="min-w-0 truncate text-foreground">{f.value}</span>
                </div>
              ))}
            </div>
          </div>
          <ThirdPartyReportBox token={token} />
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-stretch gap-4 border-b border-border">
              <button
                type="button"
                onClick={() => setActiveTab("questionnaire")}
                className={`-mb-px shrink-0 border-b-2 px-1 py-2 text-base font-medium transition-colors ${
                  activeTab === "questionnaire"
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                问卷详情
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("report")}
                className={`-mb-px shrink-0 border-b-2 px-1 py-2 text-base font-medium transition-colors ${
                  activeTab === "report"
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                报告制作
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={`-mb-px shrink-0 border-b-2 px-1 py-2 text-base font-medium transition-colors ${
                  activeTab === "history"
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                历史报告
              </button>
            </div>

            {activeTab === "questionnaire" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 items-center justify-end gap-1 py-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={`h-8 border-0 text-xs ${
                      qDetailMode === "risk-only" ? "text-primary" : "text-muted-foreground"
                    }`}
                    onClick={(e) => {
                      e.preventDefault();
                      setQDetailMode("risk-only");
                    }}
                  >
                    仅风险项
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={`h-8 border-0 text-xs ${
                      qDetailMode === "all" ? "text-primary" : "text-muted-foreground"
                    }`}
                    onClick={(e) => {
                      e.preventDefault();
                      setQDetailMode("all");
                    }}
                  >
                    全文
                  </Button>
                </div>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto text-xs">
                  <QuestionnaireCompactText sections={sections} answers={answers} mode={qDetailMode} />
                </div>
              </div>
            ) : activeTab === "history" ? (
              <div className="min-h-0 flex-1 overflow-y-auto py-3">
                <CheckupReportHistoryPanel token={token} companyName={companyName} />
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                {selectedHistoryJobId ? (
                  <div className="mb-2 mt-3 flex shrink-0 items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-100">
                    <span>正在查看历史版本</span>
                    <button
                      type="button"
                      className="font-medium underline underline-offset-2"
                      onClick={backToLatestReport}
                    >
                      返回最新
                    </button>
                  </div>
                ) : null}

                {finalizedAt ? (
                  <div className="mb-2 mt-3 flex shrink-0 items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-900 dark:text-emerald-100">
                    <span>
                      已定稿于 {new Date(finalizedAt).toLocaleString()}
                      {emailSentAt ? ` · 已发送至 ${emailSentTo}（${new Date(emailSentAt).toLocaleString()}）` : null}
                    </span>
                    <button
                      type="button"
                      className="font-medium underline underline-offset-2 disabled:opacity-50"
                      disabled={finalizing}
                      onClick={() => void toggleFinalize(false)}
                    >
                      取消定稿
                    </button>
                  </div>
                ) : null}

                {editMode ? (
                  <textarea
                    value={reportText}
                    onChange={(e) => setReportText(e.target.value)}
                    className="min-h-0 flex-1 resize-none overflow-y-auto rounded-md border bg-background px-3 py-2 font-mono text-xs leading-relaxed"
                  />
                ) : reportText.trim() ? (
                  <div ref={reportBodyRef} className="min-h-0 flex-1 overflow-y-auto py-3 text-xs">
                    <QuickExamReportMarkdown markdown={reportText} />
                  </div>
                ) : (
                  <div className="min-h-0 flex-1" />
                )}

                {showSendPanel ? (
                  <div className="mt-2 shrink-0 space-y-2 rounded-md border border-border px-3 py-2.5">
                    <div className="text-xs font-medium text-foreground">发送报告到客户邮箱</div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-muted-foreground">收件邮箱</span>
                        <input
                          value={sendTo}
                          onChange={(e) => setSendTo(e.target.value)}
                          placeholder="name@example.com"
                          className="h-8 w-full rounded-sm border bg-background px-2 text-xs"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-muted-foreground">邮件主题（留空则自动生成）</span>
                        <input
                          value={sendSubject}
                          onChange={(e) => setSendSubject(e.target.value)}
                          className="h-8 w-full rounded-sm border bg-background px-2 text-xs"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-muted-foreground">邮件正文（留空则自动生成，报告以 Word 附件发送）</span>
                      <textarea
                        value={sendMessage}
                        onChange={(e) => setSendMessage(e.target.value)}
                        rows={3}
                        className="w-full resize-none rounded-sm border bg-background px-2 py-1.5 text-xs"
                      />
                    </label>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={sendingEmail || !sendTo.trim()}
                        onClick={() => void sendReportEmail()}
                      >
                        {sendingEmail ? "发送中…" : "发送"}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setShowSendPanel(false)}>
                        取消
                      </Button>
                    </div>
                  </div>
                ) : null}

                {runDetail.startedAt != null ? (
                  <div className="mt-2 shrink-0 space-y-1 rounded-sm border border-border px-2.5 py-2 text-[11px] leading-snug text-muted-foreground">
                    <div className="text-sm">
                      <span className="text-muted-foreground">耗时：</span>
                      {formatDuration((runDetail.endedAt ?? Date.now()) - runDetail.startedAt)}
                      {genBusy ? " · 进行中" : " · 已结束"}
                      {genBusy && avgDurationMs != null
                        ? ` · 该模式近期平均约 ${formatDuration(avgDurationMs)}`
                        : null}
                      {runDetail.moduleCount != null ? ` · 命中 ${runDetail.moduleCount} 个风险模块` : null}
                    </div>
                    {genStage ? <div>{genStage}</div> : null}
                  </div>
                ) : null}

                <div className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 py-1.5 text-base">
                  <div className="min-w-0 flex-1 truncate">
                    {err ? (
                      <span className="text-destructive">{err}</span>
                    ) : msg ? (
                      <span className="text-muted-foreground">{msg}</span>
                    ) : (
                      <span className="text-muted-foreground">
                        {!reportText.trim()
                          ? "尚未生成体检报告"
                          : reportText !== savedReportText
                            ? "有未保存的修改"
                            : "体检报告已生成"}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 text-sm"
                      disabled={!reportText.trim() || Boolean(finalizedAt)}
                      onClick={() => setEditMode((v) => !v)}
                    >
                      {editMode ? "预览" : "编辑"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 text-sm"
                      disabled={savingReport || !reportText.trim() || Boolean(finalizedAt) || reportText === savedReportText}
                      onClick={() => void saveReport()}
                    >
                      {savingReport ? "保存中…" : "保存"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 text-sm"
                      disabled={finalizing}
                      onClick={() => void openFinalizeDialog()}
                    >
                      {finalizing ? "处理中…" : "定稿"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 text-sm"
                      disabled={!finalizedAt}
                      title={finalizedAt ? undefined : "报告定稿后才能发送给客户"}
                      onClick={() => setShowSendPanel((v) => !v)}
                    >
                      发送客户邮箱
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 max-w-[260px] gap-1.5 text-sm"
                      disabled={genBusy || Boolean(finalizedAt)}
                      title="AI配置"
                      onClick={() => setAiConfigOpen(true)}
                    >
                      <Settings2 className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        AI配置
                        {activeTpl
                          ? `：${REPORT_MODE_META[activeTpl.mode].level}参与度${activeTpl.template ? ` · ${activeTpl.template.name}` : ""}`
                          : ""}
                      </span>
                    </Button>
                    <Button
                      type="button"
                      size="default"
                      className="h-9 rounded-lg border border-primary/30 bg-gradient-to-b from-primary to-primary/85 px-4 text-sm font-medium text-primary-foreground shadow-sm shadow-primary/30 transition-all hover:from-primary/95 hover:to-primary/80 hover:shadow-md"
                      disabled={genBusy || Boolean(finalizedAt)}
                      onClick={(e) => {
                        e.preventDefault();
                        void generateReport();
                      }}
                    >
                      {genBusy ? "生成中…" : "生成报告"}
                    </Button>
                    {genBusy ? (
                      <Button
                        type="button"
                        size="default"
                        variant="outline"
                        className="h-9 rounded-lg px-4 text-sm"
                        onClick={(e) => {
                          e.preventDefault();
                          stopGenerate();
                        }}
                      >
                        中止
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="link"
                      className="h-9 text-sm"
                      disabled={!reportText.trim()}
                      onClick={(e) => {
                        e.preventDefault();
                        exportReportMarkdown();
                      }}
                    >
                      导出 md
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="link"
                      className="h-9 text-sm"
                      disabled={!reportText.trim()}
                      onClick={(e) => {
                        e.preventDefault();
                        void exportReportDocx();
                      }}
                    >
                      导出 Word
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {aiConfigOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeAiConfig();
          }}
        >
          <div
            className="h-[min(88vh,860px)] w-[min(1200px,96vw)] overflow-hidden rounded-xl border bg-background shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="AI配置"
          >
            <PromptConfigPanel token={token} companyName={companyName} onBack={closeAiConfig} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
