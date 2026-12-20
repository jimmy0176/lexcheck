"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";

/**
 * 已登录但账号还没有密码（首次登录 / 验证码注册后未设密码）时弹出，必须设置密码才能继续使用；
 * 不提供关闭按钮，只能设置密码或退出登录。
 */
export function ForcePasswordDialog() {
  const pathname = usePathname();
  const [needPassword, setNeedPassword] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwd2, setPwd2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((j: { user?: { hasPassword?: boolean } | null }) => {
        if (!cancelled) setNeedPassword(Boolean(j.user) && j.user?.hasPassword === false);
      })
      .catch(() => {
        // 查询失败时不打扰用户
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  if (!needPassword) return null;

  async function submit() {
    if (pwd.length < 6) {
      setErr("密码至少 6 位");
      return;
    }
    if (pwd !== pwd2) {
      setErr("两次输入的密码不一致");
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: pwd }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "设置失败");
      setNeedPassword(false);
      setPwd("");
      setPwd2("");
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/";
  }

  const inputCls =
    "h-10 w-full rounded-lg border border-transparent bg-muted px-3 text-base outline-none focus:border-primary focus:bg-background focus:ring-2 focus:ring-primary/25";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
      <div role="dialog" aria-modal="true" aria-label="设置密码" className="w-full max-w-sm space-y-4 rounded-xl border bg-background p-6 shadow-2xl">
        <div>
          <h2 className="text-lg font-semibold">请先设置登录密码</h2>
          <p className="mt-1 text-sm text-muted-foreground">首次登录需要设置密码，之后可用手机号 + 密码直接登录。</p>
        </div>
        <input
          type="password"
          value={pwd}
          onChange={(e) => setPwd(e.target.value)}
          autoComplete="new-password"
          placeholder="新密码（至少 6 位）"
          className={inputCls}
        />
        <input
          type="password"
          value={pwd2}
          onChange={(e) => setPwd2(e.target.value)}
          autoComplete="new-password"
          placeholder="再次输入新密码"
          className={inputCls}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
          }}
        />
        {err ? <div className="text-sm text-destructive">{err}</div> : null}
        <Button type="button" className="w-full" disabled={busy} onClick={() => void submit()}>
          {busy ? "保存中…" : "设置密码"}
        </Button>
        <button type="button" onClick={() => void logout()} className="w-full text-center text-sm text-muted-foreground hover:underline">
          退出登录
        </button>
      </div>
    </div>
  );
}
