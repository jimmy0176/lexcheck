import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { sanitizeOffices } from "@/lib/offices";

export const runtime = "nodejs";

/** 审批：approve（可同时授予管理员、调整工作区）建立律师账号；reject 驳回。 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await params;
  try {
    const body = (await req.json()) as { action?: string; isAdmin?: boolean; workspaces?: unknown };
    const { prisma } = await import("@/lib/prisma");
    const app = await prisma.lawyerApplication.findUnique({ where: { id } });
    if (!app) return NextResponse.json({ error: "not_found", message: "申请不存在" }, { status: 404 });
    if (app.status !== "pending") {
      return NextResponse.json({ error: "bad_request", message: "该申请已处理" }, { status: 400 });
    }

    if (body.action === "reject") {
      await prisma.lawyerApplication.update({
        where: { id },
        data: { status: "rejected", reviewedAt: new Date(), reviewedBy: admin.id },
      });
      return NextResponse.json({ ok: true });
    }
    if (body.action !== "approve") {
      return NextResponse.json({ error: "bad_request", message: "未知操作" }, { status: 400 });
    }

    const workspaces = body.workspaces === undefined ? app.workspaces : sanitizeOffices(body.workspaces);
    if (workspaces.length === 0) {
      return NextResponse.json({ error: "bad_request", message: "请至少保留一个工作区" }, { status: 400 });
    }
    const isAdmin = body.isAdmin === true;
    const existing = await prisma.user.findUnique({ where: { phone: app.phone } });
    if (existing && existing.role !== "lawyer") {
      return NextResponse.json(
        { error: "conflict", message: "该手机号已注册为企业账户，不能直接开通律师账号，请先处理该账号" },
        { status: 409 }
      );
    }
    // 申请期间该号码若已被开成律师账号：不重复建，把工作区合并进去
    const user = existing
      ? await prisma.user.update({
          where: { id: existing.id },
          data: {
            workspaces: Array.from(new Set([...existing.workspaces, ...workspaces])),
            ...(isAdmin ? { isAdmin: true } : {}),
          },
        })
      : await prisma.user.create({
          data: { phone: app.phone, role: "lawyer", name: app.name, workspaces, isAdmin },
        });
    await prisma.lawyerApplication.update({
      where: { id },
      data: { status: "approved", grantedAdmin: isAdmin, workspaces, reviewedAt: new Date(), reviewedBy: admin.id },
    });
    return NextResponse.json({ ok: true, userId: user.id });
  } catch (e) {
    return NextResponse.json({ error: "server_error", message: String(e) }, { status: 500 });
  }
}
