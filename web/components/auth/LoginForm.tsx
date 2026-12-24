"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, KeyRound, Lock, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OFFICES } from "@/lib/offices";

const inputWrapCls = "relative";
const inputIconCls = "pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-primary";
const inputCls =
  "h-11 w-full appearance-none rounded-lg border border-transparent bg-muted pl-10 pr-3 text-base outline-none transition-colors focus:border-primary focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/25 dark:bg-primary/10";
const plainInputCls =
  "h-10 w-full appearance-none rounded-lg border border-transparent bg-muted px-3 text-base outline-none transition-colors focus:border-primary focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/25 dark:bg-primary/10";

type Tab = "login" | "register" | "lawyer";
type AccountKind = "email" | "phone" | "unknown";
type LoginMethod = "code" | "password" | "reset";

function detectAccountKind(raw: string): AccountKind {
  const v = raw.trim();
  if (!v) return "unknown";
  if (v.includes("@")) return "email";
  if (/^1[3-9]\d{9}$/.test(v)) return "phone";
  return "unknown";
}

/** 长条块按钮：鼠标悬停时光晕跟随指针移动；disabled 只挡点击，不做暗色处理，按钮始终保持正常配色。 */
function GlowBarButton({
  type = "button",
  onClick,
  disabled,
  tone = "solid",
  children,
}: {
  type?: "button" | "submit";
  onClick: () => void;
  disabled?: boolean;
  tone?: "solid" | "outline";
  children: ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  function handleMouseMove(e: React.MouseEvent<HTMLButtonElement>) {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--my", `${e.clientY - rect.top}px`);
  }

  return (
    <button
      ref={ref}
      type={type}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      disabled={disabled}
      className={`group relative h-11 w-full overflow-hidden rounded-lg text-base font-medium transition-transform active:scale-[0.99] disabled:cursor-not-allowed ${
        tone === "solid"
          ? "bg-primary text-primary-foreground shadow-md shadow-primary/30 transition-colors duration-300 hover:bg-primary/85"
          : "border border-primary/40 bg-background text-primary dark:border-primary/40"
      }`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background:
            tone === "solid"
              ? "radial-gradient(200px circle at var(--mx, 50%) var(--my, 50%), rgba(255,255,255,0.45), transparent 70%)"
              : "radial-gradient(200px circle at var(--mx, 50%) var(--my, 50%), rgba(233,85,19,0.18), transparent 70%)",
        }}
      />
      <span className="relative z-10 flex w-full items-center justify-start px-5">{children}</span>
    </button>
  );
}

export function LoginForm({
  onSuccess,
}: {
  onSuccess: (user: { id: string; role: string; isAdmin: boolean; name: string | null; companyName: string | null }) => void;
}) {
  const [tab, setTab] = useState<Tab>("login");

  // 登录：一个账号框，自动识别邮箱/手机号
  const [account, setAccount] = useState("");
  const [loginMethod, setLoginMethod] = useState<LoginMethod>("password");
  const [loginCode, setLoginCode] = useState("");
  const [password, setPassword] = useState("");
  // 忘记密码：验证码 + 新密码
  const [resetCode, setResetCode] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetPassword2, setResetPassword2] = useState("");

  // 注册：邮箱必填，手机号选填
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPhone, setRegisterPhone] = useState("");
  const [registerCode, setRegisterCode] = useState("");
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [requireInviteCode, setRequireInviteCode] = useState(false);

  // 注册律师账户：姓名 + 手机号 + 工作区（多选，必选），提交后等管理员审批
  const [lawyerName, setLawyerName] = useState("");
  const [lawyerPhone, setLawyerPhone] = useState("");
  const [lawyerOffices, setLawyerOffices] = useState<string[]>([]);
  const [lawyerDone, setLawyerDone] = useState<{ inContacts: boolean } | null>(null);

  const [busy, setBusy] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const accountKind = useMemo(() => detectAccountKind(account), [account]);
  // 邮箱和手机号都支持密码 / 验证码两种登录方式，由用户自行切换。
  const showPasswordField = loginMethod === "password";
  const isReset = loginMethod === "reset";

  function switchTab(next: Tab) {
    setTab(next);
    setErr(null);
    setNotice(null);
  }

  async function requestLoginCode() {
    if (accountKind === "unknown") {
      setErr("请输入正确的邮箱或手机号");
      return;
    }
    setErr(null);
    setNotice(null);
    setCodeBusy(true);
    try {
      const res = await fetch("/api/auth/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountKind === "email" ? { email: account } : { phone: account }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        isNewEmail?: boolean;
        isNewPhone?: boolean;
        requireInviteCode?: boolean;
        message?: string;
      };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "获取验证码失败");
      const isNew = accountKind === "email" ? Boolean(json.isNewEmail) : Boolean(json.isNewPhone);
      if (isNew && isReset) {
        throw new Error("该账号尚未注册");
      }
      if (isNew) {
        setTab("register");
        setRequireInviteCode(Boolean(json.requireInviteCode));
        if (accountKind === "email") setRegisterEmail(account);
        else setRegisterPhone(account);
        setNotice("该账号尚未注册，已为你切换到注册，请补充信息后重新获取验证码");
        return;
      }
      setNotice("验证码已发送，请查收后填写");
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setCodeBusy(false);
    }
  }

  async function requestRegisterCode() {
    const phone = registerPhone.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      setErr("请先填写正确的手机号");
      return;
    }
    setErr(null);
    setNotice(null);
    setCodeBusy(true);
    try {
      const res = await fetch("/api/auth/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        isNewPhone?: boolean;
        requireInviteCode?: boolean;
        message?: string;
      };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "获取验证码失败");
      if (!json.isNewPhone) {
        setTab("login");
        setAccount(phone);
        setNotice("该手机号已注册，已为你切换到登录");
        return;
      }
      setRequireInviteCode(Boolean(json.requireInviteCode));
      setNotice("验证码已发送，请查收后填写");
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setCodeBusy(false);
    }
  }

  async function submitLogin() {
    if (accountKind === "unknown") {
      setErr("请输入正确的邮箱或手机号");
      return;
    }
    if (loginMethod === "password" && !password.trim()) {
      setErr("请输入密码");
      return;
    }
    if (loginMethod === "code" && !loginCode.trim()) {
      setErr("请输入验证码");
      return;
    }
    setErr(null);
    setNotice(null);
    setBusy(true);
    try {
      const body =
        loginMethod === "password"
          ? accountKind === "email"
            ? { method: "email_password", email: account, password }
            : { method: "phone_password", phone: account, password }
          : accountKind === "email"
            ? { method: "email_code", email: account, code: loginCode }
            : { method: "phone_code", phone: account, code: loginCode };
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        user?: { id: string; role: string; isAdmin: boolean; name: string | null; companyName: string | null };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.user) throw new Error(json.message ?? "登录失败");
      onSuccess(json.user);
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  async function submitReset() {
    if (accountKind === "unknown") {
      setErr("请输入正确的邮箱或手机号");
      return;
    }
    if (!resetCode.trim()) {
      setErr("请输入验证码");
      return;
    }
    if (resetPassword.length < 6) {
      setErr("新密码至少 6 位");
      return;
    }
    if (resetPassword !== resetPassword2) {
      setErr("两次输入的密码不一致");
      return;
    }
    setErr(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(accountKind === "email" ? { email: account } : { phone: account }),
          code: resetCode,
          newPassword: resetPassword,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "重置失败");
      setLoginMethod("password");
      setPassword("");
      setResetCode("");
      setResetPassword("");
      setResetPassword2("");
      setNotice("密码已重置，请使用新密码登录");
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  async function submitRegister() {
    if (!/^1[3-9]\d{9}$/.test(registerPhone.trim())) {
      setErr("请填写正确的手机号");
      return;
    }
    if (!registerCode.trim()) {
      setErr("请填写验证码");
      return;
    }
    if (!name.trim()) {
      setErr("请填写姓名");
      return;
    }
    if (!companyName.trim()) {
      setErr("请填写公司名称");
      return;
    }
    if (registerPassword && registerPassword.length < 6) {
      setErr("密码至少 6 位");
      return;
    }
    setErr(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: "phone_code",
          phone: registerPhone.trim(),
          code: registerCode,
          name,
          companyName,
          email: registerEmail.trim(),
          password: registerPassword,
          inviteCode,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        user?: { id: string; role: string; isAdmin: boolean; name: string | null; companyName: string | null };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.user) throw new Error(json.message ?? "注册失败");
      onSuccess(json.user);
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  async function submitLawyerApply() {
    if (!lawyerName.trim()) return setErr("请填写姓名");
    if (!/^1[3-9]\d{9}$/.test(lawyerPhone.trim())) return setErr("请输入正确的手机号");
    if (lawyerOffices.length === 0) return setErr("请至少选择一个工作区");
    setErr(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/lawyer-apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: lawyerName.trim(), phone: lawyerPhone.trim(), workspaces: lawyerOffices }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        inContacts?: boolean;
        autoApproved?: boolean;
        user?: { id: string; role: string; isAdmin: boolean; name: string | null; companyName: string | null };
        message?: string;
      };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "提交失败");
      // 通讯录一致、管理员开了免审批：已建号并登录，交给外层跳转（没有密码会弹出首次设置密码）
      if (json.autoApproved && json.user) {
        onSuccess(json.user);
        return;
      }
      setLawyerDone({ inContacts: json.inContacts === true });
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {tab === "login" ? (
        <>
          <div className={inputWrapCls}>
            <Mail className={inputIconCls} aria-hidden />
            <input
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              placeholder="手机号（或邮箱）"
              type="text"
              name="lexcheck-account"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={inputCls}
            />
          </div>

          {isReset ? (
            <>
              <div className="flex gap-2">
                <div className={`${inputWrapCls} flex-1`}>
                  <KeyRound className={inputIconCls} aria-hidden />
                  <input
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="验证码"
                    inputMode="numeric"
                    autoComplete="off"
                    className={inputCls}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 shrink-0 px-4 text-sm"
                  onClick={() => void requestLoginCode()}
                  disabled={codeBusy || accountKind === "unknown"}
                >
                  {codeBusy ? "发送中…" : "获取验证码"}
                </Button>
              </div>
              <div className={inputWrapCls}>
                <Lock className={inputIconCls} aria-hidden />
                <input
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  type="password"
                  autoComplete="new-password"
                  placeholder="新密码（至少 6 位）"
                  className={inputCls}
                />
              </div>
              <div className={inputWrapCls}>
                <Lock className={inputIconCls} aria-hidden />
                <input
                  value={resetPassword2}
                  onChange={(e) => setResetPassword2(e.target.value)}
                  type="password"
                  autoComplete="new-password"
                  placeholder="再次输入新密码"
                  className={inputCls}
                />
              </div>
            </>
          ) : showPasswordField ? (
            <div className={inputWrapCls}>
              <Lock className={inputIconCls} aria-hidden />
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                type="password"
                autoComplete="off"
                placeholder="密码"
                className={inputCls}
              />
            </div>
          ) : (
            <div className="flex gap-2">
              <div className={`${inputWrapCls} flex-1`}>
                <KeyRound className={inputIconCls} aria-hidden />
                <input
                  value={loginCode}
                  onChange={(e) => setLoginCode(e.target.value)}
                  placeholder="验证码"
                  inputMode="numeric"
                  className={inputCls}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-11 shrink-0 px-4 text-sm"
                onClick={() => void requestLoginCode()}
                disabled={codeBusy || accountKind === "unknown"}
              >
                {codeBusy ? "发送中…" : "获取验证码"}
              </Button>
            </div>
          )}

          {showPasswordField ? (
            <div className="flex items-center justify-between">
              <button
                type="button"
                className="ml-1 text-sm text-primary hover:underline underline-offset-2"
                onClick={() => {
                  setLoginMethod("code");
                  setErr(null);
                  setNotice(null);
                }}
              >
                验证码登录
              </button>
              <button
                type="button"
                className="text-sm text-muted-foreground hover:text-foreground hover:underline underline-offset-2"
                onClick={() => {
                  setLoginMethod("reset");
                  setErr(null);
                  setNotice(null);
                }}
              >
                忘记密码？
              </button>
            </div>
          ) : (
            <div className="flex justify-start">
              <button
                type="button"
                className="ml-1 text-sm text-primary hover:underline underline-offset-2"
                onClick={() => {
                  setLoginMethod("password");
                  setErr(null);
                  setNotice(null);
                }}
              >
                {isReset ? "返回登录" : "密码登录"}
              </button>
            </div>
          )}

          <GlowBarButton onClick={() => void (isReset ? submitReset() : submitLogin())} disabled={busy}>
            <span className="flex w-full items-center justify-between">
              <span>{busy ? "处理中…" : isReset ? "重置密码" : "登录"}</span>
              <ArrowRight className="h-5 w-5" aria-hidden />
            </span>
          </GlowBarButton>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="text-sm text-muted-foreground">OR</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <GlowBarButton tone="outline" onClick={() => switchTab("lawyer")}>
            注册律师账户
          </GlowBarButton>
          <GlowBarButton tone="outline" onClick={() => switchTab("register")}>
            注册企业账户
          </GlowBarButton>
        </>
      ) : tab === "lawyer" ? (
        lawyerDone ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm leading-relaxed">
              <p className="font-medium text-foreground">申请已提交，请等待管理员审批。</p>
              <p className="mt-1 text-muted-foreground">审批通过后，即可用该手机号通过验证码登录。</p>
            </div>
            {!lawyerDone.inContacts ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive">
                提醒：该手机号不在律所通讯录内。申请已提交，但管理员会重点核实；如号码填写有误，请联系管理员更正。
              </div>
            ) : null}
            <button
              type="button"
              className="w-full text-center text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              onClick={() => {
                setLawyerDone(null);
                setLawyerName("");
                setLawyerPhone("");
                setLawyerOffices([]);
                switchTab("login");
              }}
            >
              返回登录
            </button>
          </div>
        ) : (
          <>
            <label className="block space-y-1">
              <span className="text-sm text-muted-foreground">姓名</span>
              <input value={lawyerName} onChange={(e) => setLawyerName(e.target.value)} className={plainInputCls} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-muted-foreground">手机号（须与通讯录中的手机号一致）</span>
              <input
                value={lawyerPhone}
                onChange={(e) => setLawyerPhone(e.target.value)}
                placeholder="请输入手机号"
                inputMode="numeric"
                autoComplete="off"
                className={plainInputCls}
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-sm text-muted-foreground">工作区（必选，可多选）</span>
              <div className="grid grid-cols-2 gap-2">
                {OFFICES.map((o) => {
                  const on = lawyerOffices.includes(o.key);
                  return (
                    <label
                      key={o.key}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                        on ? "border-primary bg-primary/10 text-foreground" : "border-transparent bg-muted text-muted-foreground"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--primary)]"
                        checked={on}
                        onChange={() =>
                          setLawyerOffices((cur) => (on ? cur.filter((k) => k !== o.key) : [...cur, o.key]))
                        }
                      />
                      {o.label}
                    </label>
                  );
                })}
              </div>
            </div>
            <GlowBarButton onClick={() => void submitLawyerApply()} disabled={busy}>
              {busy ? "提交中…" : "提交申请"}
            </GlowBarButton>
            <button
              type="button"
              className="w-full text-center text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              onClick={() => switchTab("login")}
            >
              已有账号？返回登录
            </button>
          </>
        )
      ) : (
        <>
          <label className="block space-y-1">
            <span className="text-sm text-muted-foreground">手机号</span>
            <div className="flex gap-2">
              <input
                value={registerPhone}
                onChange={(e) => setRegisterPhone(e.target.value)}
                placeholder="请输入手机号"
                inputMode="numeric"
                autoComplete="off"
                className={plainInputCls}
              />
              <Button
                type="button"
                variant="outline"
                className="h-10 shrink-0 px-3 text-sm"
                onClick={() => void requestRegisterCode()}
                disabled={codeBusy || !registerPhone.trim()}
              >
                {codeBusy ? "请求中…" : "获取验证码"}
              </Button>
            </div>
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-muted-foreground">验证码</span>
            <input
              value={registerCode}
              onChange={(e) => setRegisterCode(e.target.value)}
              placeholder="请输入验证码"
              inputMode="numeric"
              className={plainInputCls}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-muted-foreground">设置密码（选填，留空则首次登录后需设置）</span>
            <input
              value={registerPassword}
              onChange={(e) => setRegisterPassword(e.target.value)}
              type="password"
              autoComplete="new-password"
              placeholder="至少 6 位"
              className={plainInputCls}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-muted-foreground">姓名</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={plainInputCls} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-muted-foreground">公司名称</span>
            <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} className={plainInputCls} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-muted-foreground">邮箱（选填）</span>
            <input
              value={registerEmail}
              onChange={(e) => setRegisterEmail(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className={plainInputCls}
            />
          </label>
          {requireInviteCode ? (
            <label className="block space-y-1">
              <span className="text-sm text-muted-foreground">邀请码</span>
              <input value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} className={plainInputCls} />
            </label>
          ) : null}

          <GlowBarButton onClick={() => void submitRegister()} disabled={busy}>
            {busy ? "处理中…" : "注册并登录"}
          </GlowBarButton>

          <button
            type="button"
            className="w-full text-center text-sm text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
            onClick={() => switchTab("login")}
          >
            已有账号？返回登录
          </button>
        </>
      )}

      {notice ? <div className="text-sm text-muted-foreground">{notice}</div> : null}
      {err ? <div className="text-sm text-destructive">{err}</div> : null}
    </div>
  );
}
