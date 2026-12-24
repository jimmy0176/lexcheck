"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { OFFICES, officeLabel } from "@/lib/offices";

type Contact = { id: string; office: string; name: string; ext: string; phone: string; floor: string; title: string };

const inputCls = "h-8 w-full rounded-sm border bg-background px-2 text-sm";

/** 通讯录（来自《剑桥颐华通讯录》）：按办公区筛选、搜索，可补录/修改/删除。 */
export function AdminContacts() {
  const [list, setList] = useState<Contact[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [office, setOffice] = useState<string>("all");
  const [q, setQ] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Contact>>({});
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/contacts");
        const json = (await res.json()) as { contacts?: Contact[]; message?: string };
        if (!res.ok || !json.contacts) throw new Error(json.message ?? "加载失败");
        setList(json.contacts);
      } catch (e) {
        setErr(String(e instanceof Error ? e.message : e));
      }
    })();
  }, []);

  const shown = useMemo(() => {
    const kw = q.trim();
    return (list ?? []).filter(
      (c) =>
        (office === "all" || c.office === office) &&
        (!kw || c.name.includes(kw) || c.phone.includes(kw) || c.ext.includes(kw))
    );
  }, [list, office, q]);

  async function save() {
    const isNew = editId === "new";
    try {
      const res = await fetch(isNew ? "/api/admin/contacts" : `/api/admin/contacts/${editId}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const json = (await res.json()) as { ok?: boolean; contact?: Contact; message?: string };
      if (!res.ok || !json.ok || !json.contact) throw new Error(json.message ?? "保存失败");
      setList((cur) => (isNew ? [...(cur ?? []), json.contact!] : (cur ?? []).map((c) => (c.id === editId ? json.contact! : c))));
      setEditId(null);
      setAdding(false);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    }
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    if (list && list.length > 0 && !window.confirm(`导入会覆盖现有的 ${list.length} 条通讯录，确认继续？`)) return;
    try {
      const contacts = JSON.parse(await file.text()) as unknown;
      const res = await fetch("/api/admin/contacts/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contacts }),
      });
      const json = (await res.json()) as { ok?: boolean; count?: number; skipped?: number; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "导入失败");
      const again = (await (await fetch("/api/admin/contacts")).json()) as { contacts?: Contact[] };
      setList(again.contacts ?? []);
      window.alert(`已导入 ${json.count} 条${json.skipped ? `，跳过 ${json.skipped} 条无效条目` : ""}`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "文件不是有效的 JSON");
    }
  }

  async function remove(c: Contact) {
    if (!window.confirm(`确认删除通讯录条目「${c.name}」？`)) return;
    const res = await fetch(`/api/admin/contacts/${c.id}`, { method: "DELETE" });
    if (res.ok) setList((cur) => (cur ?? []).filter((x) => x.id !== c.id));
    else window.alert("删除失败");
  }

  if (err) return <p className="text-sm text-destructive">{err}</p>;
  if (!list) return <p className="text-sm text-muted-foreground">加载中…</p>;

  const editRow = (key: string) => (
    <tr key={key} className="border-b bg-muted/20">
      <td className="px-3 py-2">
        <select value={draft.office ?? ""} onChange={(e) => setDraft({ ...draft, office: e.target.value })} className={inputCls}>
          <option value="">选择办公区</option>
          {OFFICES.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
      </td>
      {(["name", "ext", "phone", "floor", "title"] as const).map((k) => (
        <td key={k} className="px-3 py-2">
          <input
            value={draft[k] ?? ""}
            onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
            placeholder={k === "name" ? "姓名" : k === "ext" ? "分机" : k === "phone" ? "手机" : k === "floor" ? "楼层" : "备注"}
            className={inputCls}
          />
        </td>
      ))}
      <td className="px-3 py-2">
        <div className="flex gap-2">
          <button type="button" className="text-primary underline underline-offset-2" onClick={() => void save()}>
            保存
          </button>
          <button
            type="button"
            className="text-muted-foreground underline underline-offset-2"
            onClick={() => {
              setEditId(null);
              setAdding(false);
            }}
          >
            取消
          </button>
        </div>
      </td>
    </tr>
  );

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-medium">通讯录（{shown.length}/{list.length}）</h2>
        <select value={office} onChange={(e) => setOffice(e.target.value)} className="h-8 rounded-sm border bg-background px-2 text-sm">
          <option value="all">全部办公区</option>
          {OFFICES.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索姓名 / 手机 / 分机"
          className="h-8 w-56 rounded-sm border bg-background px-2 text-sm"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setAdding(true);
            setEditId("new");
            setDraft({ office: office === "all" ? "" : office });
          }}
        >
          新增条目
        </Button>
        <label className="cursor-pointer rounded-md border px-3 py-1 text-sm hover:bg-muted">
          导入通讯录（JSON）
          <input
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void importFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-xs text-muted-foreground">律师注册申请的手机号会与这里核对，号码不在此处会被标红提醒。</span>
      </div>
      <div className="max-h-[60vh] overflow-auto rounded-sm border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 border-b bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">办公区</th>
              <th className="px-3 py-2 font-medium">姓名</th>
              <th className="px-3 py-2 font-medium">分机</th>
              <th className="px-3 py-2 font-medium">手机 / 电话</th>
              <th className="px-3 py-2 font-medium">楼层</th>
              <th className="px-3 py-2 font-medium">备注</th>
              <th className="px-3 py-2 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && !adding ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                  通讯录为空：请点上方「导入通讯录（JSON）」上传，或点「新增条目」逐条添加。
                </td>
              </tr>
            ) : null}
            {adding ? editRow("new") : null}
            {shown.map((c) =>
              editId === c.id ? (
                editRow(c.id)
              ) : (
                <tr key={c.id} className="border-b last:border-0">
                  <td className="px-3 py-2">{officeLabel(c.office)}</td>
                  <td className="px-3 py-2">{c.name}</td>
                  <td className="px-3 py-2">{c.ext || "—"}</td>
                  <td className="px-3 py-2">{c.phone || "—"}</td>
                  <td className="px-3 py-2">{c.floor || "—"}</td>
                  <td className="px-3 py-2">{c.title || "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="text-muted-foreground underline underline-offset-2"
                        onClick={() => {
                          setAdding(false);
                          setEditId(c.id);
                          setDraft(c);
                        }}
                      >
                        编辑
                      </button>
                      <button type="button" className="text-destructive underline underline-offset-2" onClick={() => void remove(c)}>
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
