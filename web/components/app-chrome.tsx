"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ForcePasswordDialog } from "@/components/auth/ForcePasswordDialog";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export function AppChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const hideChrome =
    pathname === "/" ||
    pathname.startsWith("/lawyer/checkups") ||
    pathname.startsWith("/lawyer/clients") ||
    pathname.startsWith("/lawyer/admin");

  return (
    <>
      {!hideChrome ? <SiteHeader /> : null}
      <div className="flex-1">{children}</div>
      {!hideChrome ? <SiteFooter /> : null}
      <ForcePasswordDialog />
    </>
  );
}
