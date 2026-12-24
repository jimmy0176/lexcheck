import {
  SKIPPED_NA_SCORE,
  type Answers,
  type QuestionnaireConfig,
  type QuestionnaireSection,
} from "@/lib/questionnaire-types";

export type PriorityThresholds = { low: number; mid: number; midHigh: number };

/** 默认优先级阈值（得分/满分占比）；律师端可在「配置中心」覆盖，存浏览器 localStorage。 */
export const DEFAULT_PRIORITY_THRESHOLDS: PriorityThresholds = {
  low: 0.9,
  mid: 0.75,
  midHigh: 0.5,
};

export const PRIORITY_THRESHOLDS_STORAGE_KEY = "lexcheck:report:priority-thresholds";

export type PriorityLabel = "高" | "中高" | "中" | "低";

export function computePriorityLabel(
  ratio: number,
  t: PriorityThresholds = DEFAULT_PRIORITY_THRESHOLDS
): PriorityLabel {
  if (ratio >= t.low) return "低";
  if (ratio >= t.mid) return "中";
  if (ratio >= t.midHigh) return "中高";
  return "高";
}

export type HealthLabel = "优" | "良" | "中" | "差";

/** 总分整体评价：复用优先级阈值，但按"健康程度"而非"风险优先级"措辞，避免总分行读起来像风险提示。 */
export function computeHealthLabel(
  ratio: number,
  t: PriorityThresholds = DEFAULT_PRIORITY_THRESHOLDS
): HealthLabel {
  if (ratio >= t.low) return "优";
  if (ratio >= t.mid) return "良";
  if (ratio >= t.midHigh) return "中";
  return "差";
}

export type RiskItem = {
  qid: string;
  question: string;
  riskText: string;
  adviceText: string;
};

export type ModuleAssembly = {
  sectionId: string;
  title: string;
  score: number;
  maxScore: number;
  ratio: number;
  priority: PriorityLabel;
  riskItems: RiskItem[];
  bodyMarkdown: string;
};

/**
 * 标记哪些计分题留空时按"不涉及"自动计满分。两种来源：
 * 1. 门槛题触发跳过（与问卷填写页同一套规则）；
 * 2. 本节所有计分题均未作答——视为该节对企业不适用，整节按满分处理，不生成风险项。
 */
function computeSkippedQids(section: QuestionnaireSection, answers: Answers): Set<string> {
  const skipped = new Set<string>();
  for (const q of section.questions) {
    if (q.type !== "single_choice" || !q.skipGate) continue;
    const a = answers[q.qid];
    if (a?.kind === "single_choice" && a.value === q.skipGate.triggerValue) {
      for (const sq of q.skipGate.skipQids) skipped.add(sq);
    }
  }

  const scoredQids = section.questions.filter((q) => q.type === "single_choice").map((q) => q.qid);
  const anyAnswered = scoredQids.some((qid) => {
    const a = answers[qid];
    return a?.kind === "single_choice" && !!a.value;
  });
  if (!anyAnswered) {
    for (const qid of scoredQids) skipped.add(qid);
  }

  return skipped;
}

function resolveQuestionScore(
  q: QuestionnaireSection["questions"][number],
  answers: Answers,
  skipped: Set<string>
): { score: number; riskText: string | null; adviceText: string | null } {
  if (q.type !== "single_choice") return { score: 1, riskText: null, adviceText: null };

  const a = answers[q.qid];
  if (a?.kind === "single_choice" && a.value) {
    const opt = q.options.find((o) => o.value === a.value);
    if (opt && typeof opt.score === "number") {
      return { score: opt.score, riskText: opt.riskText ?? null, adviceText: opt.adviceText ?? null };
    }
  }

  if (skipped.has(q.qid)) {
    return { score: SKIPPED_NA_SCORE, riskText: null, adviceText: null };
  }

  return {
    score: 0,
    riskText: "该题客户尚未填写，暂无法判断相关风险，建议核实后补充。",
    adviceText: "请企业方补充填写本题答案，避免报告因数据缺失而遗漏相关风险。",
  };
}

/** 逐题计分并收集风险项；供 assembleSection 与 computeTotalScore 共用，避免重复计分逻辑。 */
function computeSectionScore(
  section: QuestionnaireSection,
  answers: Answers
): { score: number; riskItems: RiskItem[] } {
  const skipped = computeSkippedQids(section, answers);
  let score = 0;
  const riskItems: RiskItem[] = [];

  for (const q of section.questions) {
    if (q.type !== "single_choice") continue;
    const r = resolveQuestionScore(q, answers, skipped);
    score += r.score;
    if (r.score < 1 && r.riskText) {
      riskItems.push({
        qid: q.qid,
        question: q.question,
        riskText: r.riskText,
        adviceText: r.adviceText ?? "",
      });
    }
  }

  return { score, riskItems };
}

/** 本章节无风险项时正文使用的固定一句话（章节不跳过，保持章节编号与问卷章节一一对应）。 */
export const NO_RISK_MODULE_TEXT = "本章节不涉及风险事项。";

/** 单个章节拼装为一个报告模块；本节所有题目均满分（无风险项）时 riskItems 为空，正文为固定的"不涉及"一句话。 */
export function assembleSection(
  section: QuestionnaireSection,
  answers: Answers,
  thresholds: PriorityThresholds = DEFAULT_PRIORITY_THRESHOLDS
): ModuleAssembly | null {
  if (typeof section.maxScore !== "number") return null;

  const { score, riskItems } = computeSectionScore(section, answers);

  const maxScore = section.maxScore;
  const ratio = maxScore > 0 ? score / maxScore : 1;
  const priority = computePriorityLabel(ratio, thresholds);

  const riskLines = riskItems
    .map((item, i) => `${i + 1}. **${item.question}**：${item.riskText}`)
    .join("\n");
  const adviceItems = riskItems.filter((item) => item.adviceText.trim());
  const adviceLines = adviceItems
    .map((item, i) => `${i + 1}. **${item.question}**：${item.adviceText}`)
    .join("\n");
  const bodyMarkdown =
    riskItems.length === 0
      ? NO_RISK_MODULE_TEXT
      : adviceItems.length > 0
      ? `风险分析：\n${riskLines}\n\n建议：\n${adviceLines}`
      : `风险分析：\n${riskLines}`;

  return { sectionId: section.sectionId, title: section.title, score, maxScore, ratio, priority, riskItems, bodyMarkdown };
}

export type TotalScoreResult = {
  score: number;
  maxScore: number;
  ratio: number;
  healthLabel: HealthLabel;
};

/** 全部章节汇总总分，用于报告开头呈现企业总体法律健康程度。不适用章节已在计分阶段按满分处理。 */
export function computeTotalScore(
  config: QuestionnaireConfig,
  answers: Answers,
  thresholds: PriorityThresholds = DEFAULT_PRIORITY_THRESHOLDS
): TotalScoreResult {
  let score = 0;
  let maxScore = 0;
  for (const section of config.sections) {
    if (typeof section.maxScore !== "number") continue;
    score += computeSectionScore(section, answers).score;
    maxScore += section.maxScore;
  }
  const ratio = maxScore > 0 ? score / maxScore : 1;
  return { score, maxScore, ratio, healthLabel: computeHealthLabel(ratio, thresholds) };
}

/** 按问卷章节原有顺序拼装全部模块；无风险的章节也保留（riskItems 为空），不再跳过。 */
export function assembleAllModules(
  config: QuestionnaireConfig,
  answers: Answers,
  thresholds: PriorityThresholds = DEFAULT_PRIORITY_THRESHOLDS
): ModuleAssembly[] {
  const modules: ModuleAssembly[] = [];
  for (const section of config.sections) {
    const m = assembleSection(section, answers, thresholds);
    if (m) modules.push(m);
  }
  return modules;
}

const CN_DIGITS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

/** 1-99 的中文序号，用于模块编号。 */
function cnOrdinal(n: number): string {
  if (n <= 10) return CN_DIGITS[n - 1]!;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${tens > 1 ? CN_DIGITS[tens - 1] : ""}十${ones ? CN_DIGITS[ones - 1] : ""}`;
}

export type ModuleNarrative = { conclusion?: string; risk?: string; advice?: string };

/** 把多条预设文案连成一段：去掉各自的句末标点，用分号连接。 */
function joinSentences(items: string[]): string {
  const parts = items.map((t) => t.trim().replace(/[。；;.]+$/, "")).filter(Boolean);
  return parts.length > 0 ? `${parts.join("；")}。` : "";
}

/** 去掉模型偶尔带回的列表符号和加粗标记，并让每行独立成段。 */
function cleanNarrative(text: string): string {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*•]\s+|#+\s*|\d{1,2}(?:、|[.)]\s+))/, "").trim())
    .filter(Boolean)
    .join("\n\n");
}

/**
 * 融合模式的模块正文：连续编号标题 → 加粗的一句话结论 → 风险分析 → 建议。
 * 模型没给出的部分用问卷预设文案补齐（`anyFallback` 置真），保证每个模块的建议不会丢。
 */
export function buildNarrativeModulesMarkdown(
  modules: ModuleAssembly[],
  narratives: Record<string, ModuleNarrative>
): { markdown: string; anyFallback: boolean } {
  let anyFallback = false;
  // 大模型只收到有风险的模块，返回的 moduleBodies 下标按"有风险模块"的顺序编；章节编号则按全部章节
  let riskIdx = 0;
  const markdown = modules
    .map((m, i) => {
      const title0 = m.title.replace(/^\s*[一二三四五六七八九十\d]+\s*[、.．]\s*/, "").replace(/模块\s*$/, "");
      if (m.riskItems.length === 0) {
        return [
          `## ${cnOrdinal(i + 1)}、${title0}模块　风险等级：${m.priority}（${m.score}/${m.maxScore} 分）`,
          NO_RISK_MODULE_TEXT,
        ].join("\n\n");
      }
      const ai = narratives[String(riskIdx++)] ?? {};
      const conclusion = (ai.conclusion ?? "").replace(/\*\*/g, "").replace(/\s*\n\s*/g, "").trim();
      let risk = cleanNarrative(ai.risk ?? "");
      let advice = cleanNarrative(ai.advice ?? "");
      const presetAdvice = joinSentences(m.riskItems.map((r) => r.adviceText));
      if (!conclusion || !risk || (!advice && presetAdvice)) anyFallback = true;
      risk ||= joinSentences(m.riskItems.map((r) => r.riskText));
      advice ||= presetAdvice;
      // 问卷章节标题可能自带序号和"模块"二字，先去掉，按实际出现顺序重新连续编号
      const title = m.title.replace(/^\s*[一二三四五六七八九十\d]+\s*[、.．]\s*/, "").replace(/模块\s*$/, "");
      const blocks = [`## ${cnOrdinal(i + 1)}、${title}模块　风险等级：${m.priority}（${m.score}/${m.maxScore} 分）`];
      if (conclusion) blocks.push(`**${conclusion}**`);
      blocks.push("### 风险分析：", risk);
      if (advice) blocks.push("### 建议：", advice);
      return blocks.join("\n\n");
    })
    .join("\n\n");
  return { markdown, anyFallback };
}

export function buildModulesMarkdown(modules: ModuleAssembly[]): string {
  return modules
    .map((m) => `## ${m.title}模块　风险等级：${m.priority}（${m.score}/${m.maxScore} 分）\n\n${m.bodyMarkdown}`)
    .join("\n\n");
}

export type QuestionDetail = {
  qid: string;
  question: string;
  /** 客户实际选中的选项文案；未作答为 null */
  selectedLabel: string | null;
  score: number;
  riskText: string | null;
  adviceText: string | null;
};

export type ModuleFullAssembly = {
  sectionId: string;
  title: string;
  score: number;
  maxScore: number;
  priority: PriorityLabel;
  /** 本节全部单选题的完整明细，不管是否扣分——供高级模式一次性把问卷全量数据交给大模型判断 */
  questions: QuestionDetail[];
};

/**
 * 按章节输出全部单选题的完整明细（含拿满分、不扣分的题目），不像 `assembleAllModules` 那样只保留扣分项。
 * 专供「高级模式」使用，让大模型能看到与人工把问卷原文（含每题实际选项）交给通用大模型时等量的信息。
 */
export function assembleAllModulesFull(
  config: QuestionnaireConfig,
  answers: Answers,
  thresholds: PriorityThresholds = DEFAULT_PRIORITY_THRESHOLDS
): ModuleFullAssembly[] {
  const modules: ModuleFullAssembly[] = [];
  for (const section of config.sections) {
    if (typeof section.maxScore !== "number") continue;
    const skipped = computeSkippedQids(section, answers);
    let score = 0;
    const questions: QuestionDetail[] = [];
    for (const q of section.questions) {
      if (q.type !== "single_choice") continue;
      const r = resolveQuestionScore(q, answers, skipped);
      score += r.score;
      const a = answers[q.qid];
      const selectedLabel =
        a?.kind === "single_choice" && a.value ? (q.options.find((o) => o.value === a.value)?.label ?? null) : null;
      questions.push({
        qid: q.qid,
        question: q.question,
        selectedLabel,
        score: r.score,
        riskText: r.riskText,
        adviceText: r.adviceText,
      });
    }
    const maxScore = section.maxScore;
    const ratio = maxScore > 0 ? score / maxScore : 1;
    const priority = computePriorityLabel(ratio, thresholds);
    modules.push({ sectionId: section.sectionId, title: section.title, score, maxScore, priority, questions });
  }
  return modules;
}

/** 全部开放题（textarea 类型）已填写的答案，供 LLM 撰写报告摘要时参考。不假设固定的题目数量或所在章节。 */
export function extractFreeformAnswers(config: QuestionnaireConfig, answers: Answers) {
  const items: Array<{ question: string; value: string }> = [];
  for (const section of config.sections) {
    for (const q of section.questions) {
      if (q.type !== "textarea") continue;
      const a = answers[q.qid];
      const value = a?.kind === "textarea" ? a.value.trim() : "";
      if (value) items.push({ question: q.question, value });
    }
  }
  return items;
}
