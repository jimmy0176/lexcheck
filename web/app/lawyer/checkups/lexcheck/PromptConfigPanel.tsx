"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import {
  CHECKUP_REPORT_THIRDPARTY_SECTION_KEY,
  CHECKUP_REPORT_DISCLAIMER_SECTION_KEY,
  CHECKUP_REPORT_GUARDRAILS,
  CHECKUP_REPORT_PROMPT_DEFAULTS,
  CHECKUP_REPORT_PROMPT_VERSION,
} from "@/lib/dd-segment-default-templates";
import { CheckupPromptEditor } from "./CheckupPromptEditor";
import { ReportLayoutPicker } from "./ReportLayoutPicker";
import { TemplateSettingsPanel } from "./TemplateSettingsPanel";

const TABS: Array<{
  key: string;
  label: string;
  sectionKey: string;
  contentLabel?: string;
  placeholder?: string;
}> = [
  { key: "thirdparty", label: "三方报告提取", sectionKey: CHECKUP_REPORT_THIRDPARTY_SECTION_KEY },
  {
    key: "disclaimer",
    label: "免责声明",
    sectionKey: CHECKUP_REPORT_DISCLAIMER_SECTION_KEY,
    contentLabel: "免责声明正文",
    placeholder: "报告末尾固定展示的免责声明文字，不经过大模型，逐字插入报告",
  },
];

/** 模版设置（三种大模型参与度的模版）与版式设计不走 CheckupPromptEditor，单独渲染。 */
const TEMPLATE_TAB = "templates";
const LAYOUT_TAB = "layout";

export function PromptConfigPanel({
  token,
  onBack,
}: {
  token: string;
  companyName: string | null;
  /** 在弹窗里打开时传入，标题前显示返回箭头，点击回到打开前的页面 */
  onBack?: () => void;
}) {
  const [activeTab, setActiveTab] = useState(TEMPLATE_TAB);

  return (
    <div className="flex h-full flex-col overflow-hidden px-8 py-4">
      <div className="flex shrink-0 items-center gap-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            title="返回"
            aria-label="返回"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        ) : null}
        <h1 className="text-2xl font-semibold tracking-tight">AI配置</h1>
      </div>

      <div className="mt-3 mb-3 flex shrink-0 items-stretch gap-4 border-b border-border">
        <button
          type="button"
          onClick={() => setActiveTab(TEMPLATE_TAB)}
          className={`-mb-px shrink-0 border-b-2 px-1 py-2 text-base font-medium transition-colors ${
            activeTab === TEMPLATE_TAB
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          模版设置
        </button>
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`-mb-px shrink-0 border-b-2 px-1 py-2 text-base font-medium transition-colors ${
              activeTab === tab.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setActiveTab(LAYOUT_TAB)}
          className={`-mb-px shrink-0 border-b-2 px-1 py-2 text-base font-medium transition-colors ${
            activeTab === LAYOUT_TAB
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          版式设计
        </button>
      </div>

      <div className="min-h-0 flex-1">
        {activeTab === TEMPLATE_TAB ? <TemplateSettingsPanel token={token} /> : null}
        {activeTab === LAYOUT_TAB ? <ReportLayoutPicker /> : null}
        {TABS.map((tab) =>
          tab.key === activeTab ? (
            <CheckupPromptEditor
              key={`${token}:${tab.sectionKey}`}
              token={token}
              sectionKey={tab.sectionKey}
              guardrail={CHECKUP_REPORT_GUARDRAILS[tab.sectionKey] ?? ""}
              defaultText={CHECKUP_REPORT_PROMPT_DEFAULTS[tab.sectionKey] ?? ""}
              version={CHECKUP_REPORT_PROMPT_VERSION}
              contentLabel={tab.contentLabel}
              placeholder={tab.placeholder}
            />
          ) : null
        )}
      </div>
    </div>
  );
}
