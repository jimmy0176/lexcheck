"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { OFFICES, officeLabel } from "@/lib/offices";

type Item = {
  id: string;
  name: string;
  phone: string;
  workspaces: string[];
  status: string;
  grantedAdmin: boolean;
  createdAt: string;
  reviewedAt: string | null;
  inContacts: boolean;
  contactName: string | null;
  contactOffices: string[];
};

/** 律师注册申请审批：未在通讯录内的号码用红色标出，批准前再确认一次。 */
export function AdminLawyerApplications({ onPendingChange }: { onPendingChange?: (n: number) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // 审批时的临时选择：是否授予管理员、调整后的工作区
  const [admins, setAdmins] = useState<Record<string, boolean>>({});
  const [offices, setOffices] = useState<Record<string, string[]>>({});

  const [autoApprove, setAutoApprove] = useState<boolean | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/settings");
        const json = (await res.json()) as { settings?: { lawyerAutoApprove?: boolean } };
        setAutoApprove(json.settings?.lawyerAutoApprove === true);
      } catch {
        setAutoApprove(false);
      }
    })();
  }, []);

  async function toggleAutoApprove(next: boolean) {
    setAutoBusy(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lawyerAutoApprove: next }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "保存失败");
      setAutoApprove(next);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setAutoBusy(false);
    }
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/lawyer-applications");
      const json = (await res.json()) as { items?: Item[]; message?: string };
      if (!res.ok || !json.items) throw new Error(json.message ?? "加载失败");
      setItems(json.items);
      onPendingChange?.(json.items.filter((i) => i.status === "pending").length);
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    }
  }, [onPendingChange]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(item: Item, action: "approve" | "reject") {
    const ws = offices[item.id] ?? item.workspaces;
    if (action === "approve") {
      if (ws.length === 0) return window.alert("请至少保留一个工作区");
      const warn = !item.inContacts
        ? `⚠ 手机号 ${item.phone} 不在通讯录内！\n\n`
        : "";
      if (!window.confirm(`${warn}确认通过 ${item.name}（${item.phone}）的律师账号申请${admins[item.id] ? "，并授予管理员权限" : ""}？`)) return;
    } else if (!window.confirm(`确认驳回 ${item.name} 的申请？`)) {
      return;
    }
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/admin/lawyer-applications/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, isAdmin: admins[item.id] === true, workspaces: ws }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "操作失败");
      await load();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  }

  if (err) return <p className="text-sm text-destructive">{err}</p>;
  if (!items) return <p className="text-sm text-muted-foreground">加载中…</p>;

  const pending = items.filter((i) => i.status === "pending");
  const done = items.filter((i) => i.status !== "pending");

  return (
    <div className="space-y-6">
      <section className="space-y-1.5 rounded-md border p-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox
            checked={autoApprove === true}
            disabled={autoApprove === null || autoBusy}
            onCheckedChange={(v) => void toggleAutoApprove(v === true)}
          />
          姓名和手机号与通讯录一致时，直接通过
        </label>
        <p className="text-xs leading-relaxed text-muted-foreground">
          开启后，申请人提交时若姓名和手机号都与通讯录一致，立即建立律师账号（非管理员）并登录，随后进入首次登录设置密码；不一致或不在通讯录内的，仍进入下面的待审批列表。注意：此流程不校验手机验证码。
        </p>
      </section>

      <section className="space-y-3 rounded-md border p-4">
        <h2 className="text-base font-medium">待审批（{pending.length}）</h2>
        {pending.length === 0 ? <p className="text-sm text-muted-foreground">暂无待审批的申请</p> : null}
        {pending.map((it) => {
          const ws = offices[it.id] ?? it.workspaces;
          return (
            <div
              key={it.id}
              className={`space-y-2 rounded-md border p-3 ${it.inContacts ? "" : "border-destructive/50 bg-destructive/5"}`}
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-medium">{it.name}</span>
                <span>{it.phone}</span>
                <span className="text-muted-foreground">申请时间 {new Date(it.createdAt).toLocaleString()}</span>
              </div>
              {it.inContacts ? (
                <p className="text-xs text-muted-foreground">
                  通讯录匹配：{it.contactName}（{it.contactOffices.map(officeLabel).join("、")}）
                  {it.contactName !== it.name ? <span className="ml-2 text-destructive">姓名与通讯录不一致</span> : null}
                  {ws.every((w) => !it.contactOffices.includes(w)) ? (
                    <span className="ml-2 text-destructive">所选工作区与通讯录办公区不一致</span>
                  ) : null}
                </p>
              ) : (
                <p className="text-sm font-medium text-destructive">
                  ⚠ 该手机号不在通讯录内，请核实申请人身份后再审批（可先在「通讯录」标签页补录）。
                </p>
              )}
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span className="text-muted-foreground">工作区：</span>
                {OFFICES.map((o) => (
                  <label key={o.key} className="flex items-center gap-1.5">
                    <Checkbox
                      checked={ws.includes(o.key)}
                      onCheckedChange={(v) =>
                        setOffices((cur) => ({
                          ...cur,
                          [it.id]: v === true ? [...ws, o.key] : ws.filter((k) => k !== o.key),
                        }))
                      }
                    />
                    {o.label}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-sm">
                  <Checkbox
                    checked={admins[it.id] === true}
                    onCheckedChange={(v) => setAdmins((cur) => ({ ...cur, [it.id]: v === true }))}
                  />
                  授予管理员权限
                </label>
                <Button type="button" size="sm" disabled={busyId === it.id} onClick={() => void act(it, "approve")}>
                  通过并建立账号
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={busyId === it.id} onClick={() => void act(it, "reject")}>
                  驳回
                </Button>
              </div>
            </div>
          );
        })}
      </section>

      {done.length > 0 ? (
        <section className="space-y-2 rounded-md border p-4">
          <h2 className="text-base font-medium">已处理（{done.length}）</h2>
          <div className="overflow-x-auto rounded-sm border">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/30 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">姓名</th>
                  <th className="px-3 py-2 font-medium">手机号</th>
                  <th className="px-3 py-2 font-medium">工作区</th>
                  <th className="px-3 py-2 font-medium">结果</th>
                  <th className="px-3 py-2 font-medium">处理时间</th>
                </tr>
              </thead>
              <tbody>
                {done.map((it) => (
                  <tr key={it.id} className="border-b last:border-0">
                    <td className="px-3 py-2">{it.name}</td>
                    <td className="px-3 py-2">{it.phone}</td>
                    <td className="px-3 py-2">{it.workspaces.map(officeLabel).join("、")}</td>
                    <td className="px-3 py-2">
                      {it.status === "approved" ? `已通过${it.grantedAdmin ? "（管理员）" : ""}` : "已驳回"}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {it.reviewedAt ? new Date(it.reviewedAt).toLocaleString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
