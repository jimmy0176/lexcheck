/**
 * 体检报告「模版」的浏览器端存储（localStorage）。
 *
 * 一个模版 = 生成模式（大模型参与度 低/中/高）+ 提示词正文 + 可选的模型来源。
 * 库沿用旧的 `lexcheck:checkup-report:saved-prompts:v1`（每条带 sectionKey，模式由 sectionKey 推出），
 * 三方报告提取、免责声明两个标签页仍共用同一个库，这里读写时保留它们的条目不动。
 */
import {
  CHECKUP_REPORT_ADVANCED_SECTION_KEY,
  CHECKUP_REPORT_CONCAT_SECTION_KEY,
  CHECKUP_REPORT_FUSION_SECTION_KEY,
  CHECKUP_REPORT_PROMPT_DEFAULTS,
  CHECKUP_REPORT_PROMPT_VERSION,
  isLegacyCheckupPromptDefault,
} from "@/lib/dd-segment-default-templates";

export type ReportMode = "concat" | "fusion" | "advanced";

export const REPORT_MODE_META: Record<
  ReportMode,
  { sectionKey: string; level: "低" | "中" | "高"; label: string; desc: string }
> = {
  concat: {
    sectionKey: CHECKUP_REPORT_CONCAT_SECTION_KEY,
    level: "低",
    label: "低参与度",
    desc: "各模块的风险与建议按问卷预设文案直接拼装，大模型只写报告摘要和整改顺序建议，最稳定可控。",
  },
  fusion: {
    sectionKey: CHECKUP_REPORT_FUSION_SECTION_KEY,
    level: "中",
    label: "中参与度",
    desc: "大模型在预设风险与建议的基础上，逐模块整合润色成连贯正文，缺失的部分自动用预设文案补齐。",
  },
  advanced: {
    sectionKey: CHECKUP_REPORT_ADVANCED_SECTION_KEY,
    level: "高",
    label: "高参与度",
    desc: "大模型通读全部问卷作答和三方报告原文，自行归并风险主题、撰写整篇报告，最灵活，建议人工核对。",
  },
};

export const REPORT_MODES: ReportMode[] = ["concat", "fusion", "advanced"];

export function modeOfSectionKey(sectionKey: string): ReportMode | null {
  return REPORT_MODES.find((m) => REPORT_MODE_META[m].sectionKey === sectionKey) ?? null;
}

export function defaultTextOfMode(mode: ReportMode): string {
  return CHECKUP_REPORT_PROMPT_DEFAULTS[REPORT_MODE_META[mode].sectionKey] ?? "";
}

export type ReportTemplate = {
  id: string;
  name: string;
  mode: ReportMode;
  text: string;
  /** 模型来源（own/shared/…）；空串表示自动按默认顺序 */
  llmSource: string;
  updatedAt: number;
};

type StoredEntry = {
  id: string;
  name: string;
  sectionKey: string;
  text: string;
  updatedAt?: number;
  llmSource?: string;
};

const LIBRARY_KEY = "lexcheck:checkup-report:saved-prompts:v1";
const ACTIVE_KEY = "lexcheck:checkup-report:active-template:v1";
const SEEDED_KEY = "lexcheck:checkup-report:templates-seeded:v1";

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `t_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function readLibrary(): StoredEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const arr = JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? "[]") as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (x): x is StoredEntry =>
        Boolean(x) &&
        typeof (x as StoredEntry).id === "string" &&
        typeof (x as StoredEntry).name === "string" &&
        typeof (x as StoredEntry).sectionKey === "string" &&
        typeof (x as StoredEntry).text === "string"
    );
  } catch {
    return [];
  }
}

function writeLibrary(list: StoredEntry[]) {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
}

function toTemplate(e: StoredEntry): ReportTemplate | null {
  const mode = modeOfSectionKey(e.sectionKey);
  if (!mode) return null;
  return { id: e.id, name: e.name, mode, text: e.text, llmSource: e.llmSource ?? "", updatedAt: e.updatedAt ?? 0 };
}

function toEntry(t: ReportTemplate): StoredEntry {
  return {
    id: t.id,
    name: t.name,
    sectionKey: REPORT_MODE_META[t.mode].sectionKey,
    text: t.text,
    llmSource: t.llmSource,
    updatedAt: t.updatedAt,
  };
}

export function loadTemplates(): ReportTemplate[] {
  return readLibrary()
    .map(toTemplate)
    .filter((t): t is ReportTemplate => t !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 新增或覆盖一条模版（按 id），其他标签页的库条目保持不动。 */
export function upsertTemplate(t: ReportTemplate): ReportTemplate {
  const next: ReportTemplate = { ...t, updatedAt: Date.now() };
  const lib = readLibrary();
  const idx = lib.findIndex((e) => e.id === t.id);
  if (idx >= 0) lib[idx] = toEntry(next);
  else lib.unshift(toEntry(next));
  writeLibrary(lib);
  return next;
}

export function createTemplate(mode: ReportMode, name?: string): ReportTemplate {
  return upsertTemplate({
    id: newId(),
    name: name ?? `新模版 · ${REPORT_MODE_META[mode].label}`,
    mode,
    text: defaultTextOfMode(mode),
    llmSource: "",
    updatedAt: Date.now(),
  });
}

export function deleteTemplate(id: string) {
  writeLibrary(readLibrary().filter((e) => e.id !== id));
  if (getActiveTemplateId() === id) localStorage.removeItem(ACTIVE_KEY);
}

export function getActiveTemplateId(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACTIVE_KEY);
}

export function setActiveTemplateId(id: string) {
  localStorage.setItem(ACTIVE_KEY, id);
}

/**
 * 首次使用时（浏览器里没有标记过）：
 * 1. 把该问卷下旧版"已启用"的三个模式文案里，不等于默认版、也不在库里的自定义内容迁移成模版，不丢律师以前启用过的内容；
 * 2. 没有任何模版的模式补一份该模式默认版模版，保证打开即可用；
 * 3. 旧版默认生成模式是融合（中），启用其对应模版。
 * 只执行一次；之后用户删光模版也不会再被强行补回。
 */
export function ensureTemplatesSeeded(token: string) {
  if (typeof window === "undefined") return;
  if (localStorage.getItem(SEEDED_KEY)) return;

  const lib = readLibrary();
  const find = (mode: ReportMode, text: string) =>
    lib.find((e) => e.sectionKey === REPORT_MODE_META[mode].sectionKey && e.text.trim() === text.trim());
  let activeId: string | null = null;

  for (const mode of REPORT_MODES) {
    const sk = REPORT_MODE_META[mode].sectionKey;
    const stored = localStorage.getItem(`lexcheck:dd-segment:${token}:${sk}:prompt`) ?? "";
    const storedVersion = localStorage.getItem(`lexcheck:dd-segment:${token}:${sk}:version`) ?? "";
    const def = defaultTextOfMode(mode);
    const isCustomEnabled =
      storedVersion === CHECKUP_REPORT_PROMPT_VERSION &&
      stored.trim() !== "" &&
      stored.trim() !== def.trim() &&
      !isLegacyCheckupPromptDefault(sk, stored);

    let entry: StoredEntry | undefined = isCustomEnabled ? find(mode, stored) : undefined;
    if (isCustomEnabled && !entry) {
      entry = {
        id: newId(),
        name: `迁移的${REPORT_MODE_META[mode].label}模版`,
        sectionKey: sk,
        text: stored,
        updatedAt: Date.now(),
        llmSource: "",
      };
      lib.unshift(entry);
    }
    if (!lib.some((e) => e.sectionKey === sk)) {
      entry = {
        id: newId(),
        name: `${REPORT_MODE_META[mode].label} · 默认`,
        sectionKey: sk,
        text: def,
        updatedAt: Date.now(),
        llmSource: "",
      };
      lib.push(entry);
    }
    if (mode === "fusion") {
      activeId = (entry ?? lib.find((e) => e.sectionKey === sk))?.id ?? null;
    }
  }

  writeLibrary(lib);
  if (activeId && !getActiveTemplateId()) setActiveTemplateId(activeId);
  localStorage.setItem(SEEDED_KEY, "1");
}

export type ResolvedTemplate = {
  /** 当前启用的模版；null 表示没有可用模版（用户删光了或未启用），此时不能生成，需先到 AI配置 新建并启用 */
  template: ReportTemplate | null;
  mode: ReportMode;
  text: string;
  llmSource: string;
};

export function resolveActiveTemplate(): ResolvedTemplate {
  const id = getActiveTemplateId();
  const t = id ? (loadTemplates().find((x) => x.id === id) ?? null) : null;
  if (t && t.text.trim()) return { template: t, mode: t.mode, text: t.text, llmSource: t.llmSource };
  return { template: null, mode: "fusion", text: defaultTextOfMode("fusion"), llmSource: "" };
}
