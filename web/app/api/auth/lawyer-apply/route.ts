import { NextResponse } from "next/server";
import { createSession, getAuthSettings, isValidPhone, setSessionCookie } from "@/lib/auth";
import { findContactsByPhone } from "@/lib/contacts";
import { sanitizeOffices } from "@/lib/offices";

export const runtime = "nodejs";

/** 律师账号注册申请（无需登录）：提交后由管理员在后台审批，通过才会建立账号。 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: string; phone?: string; workspaces?: unknown };
    const name = (body.name ?? "").trim();
    const phone = (body.phone ?? "").trim();
    const workspaces = sanitizeOffices(body.workspaces);

    if (!name) return NextResponse.json({ error: "bad_request", message: "请填写姓名" }, { status: 400 });
    if (!isValidPhone(phone)) return NextResponse.json({ error: "bad_request", message: "请输入正确的手机号" }, { status: 400 });
    if (workspaces.length === 0) {
      return NextResponse.json({ error: "bad_request", message: "请至少选择一个工作区" }, { status: 400 });
    }

    const { prisma } = await import("@/lib/prisma");
    const existing = await prisma.user.findUnique({ where: { phone } });
    if (existing) {
      return NextResponse.json(
        {
          error: "conflict",
          message:
            existing.role === "lawyer"
              ? "该手机号已是律师账号，请直接登录；如需增加工作区请联系管理员"
              : "该手机号已注册为企业账户，请联系管理员处理",
        },
        { status: 409 }
      );
    }
    const pending = await prisma.lawyerApplication.findFirst({ where: { phone, status: "pending" } });
    if (pending) {
      return NextResponse.json({ error: "conflict", message: "该手机号已提交过申请，请等待管理员审批" }, { status: 409 });
    }

    const matches = await findContactsByPhone(phone);

    // 管理员开了"通讯录一致则直接通过"：姓名（忽略空格）与手机号都和通讯录一致 → 立即建账号并登录，
    // 前端随后会因没有密码而弹出"首次登录设置密码"。
    const norm = (t: string) => t.replace(/[\s\u3000]+/g, "");
    const settings = await getAuthSettings();
    const hit = settings.lawyerAutoApprove ? matches.find((m) => norm(m.name) === norm(name)) : undefined;
    if (hit) {
      // 姓名以通讯录为准（避免申请人多打的空格）
      const user = await prisma.user.create({ data: { phone, role: "lawyer", name: hit.name, workspaces } });
      await prisma.lawyerApplication.create({
        data: { name, phone, workspaces, inContacts: true, status: "approved", reviewedAt: new Date(), reviewedBy: "auto" },
      });
      const session = await createSession(user.id);
      await setSessionCookie(session.id, session.expiresAt);
      return NextResponse.json({
        ok: true,
        autoApproved: true,
        inContacts: true,
        user: { id: user.id, role: user.role, isAdmin: user.isAdmin, name: user.name, companyName: user.companyName },
      });
    }

    await prisma.lawyerApplication.create({
      data: { name, phone, workspaces, inContacts: matches.length > 0 },
    });
    return NextResponse.json({ ok: true, inContacts: matches.length > 0 });
  } catch (e) {
    return NextResponse.json({ error: "server_error", message: String(e) }, { status: 500 });
  }
}
