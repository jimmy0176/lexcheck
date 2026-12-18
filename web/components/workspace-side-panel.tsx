import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 律师工作台左列底板：白底 + 细边框，内部内容用分隔线分段。 */
export function WorkspaceSidePanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative flex h-full flex-col overflow-hidden rounded-xl border border-sidebar-border bg-sidebar text-sidebar-foreground shadow-sm",
        className
      )}
    >
      <div className="relative flex min-h-0 flex-1 flex-col divide-y divide-sidebar-border overflow-y-auto">
        {children}
      </div>
    </div>
  );
}

export function WorkspaceSidePanelSection({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`px-4 py-4 ${className ?? ""}`}>{children}</div>;
}
