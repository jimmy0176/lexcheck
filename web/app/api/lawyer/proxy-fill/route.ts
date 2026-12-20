import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireLawyerApi } from "@/lib/auth";

export const runtime = "nodejs";

/**
 * 问卷代填：律师为指定客户账号 + 指定模板开始填写。
 * 该客户在此模板下已有未提交草稿则直接续填；否则新建一份草稿（不受客户端的提交冷却期限制）。
 * 问卷归属仍是该客户账号，客户登录后可以看到律师代填的内容。
 */
export async function POST(req: Request) {
  const lawyer = await requireLawyerApi();
  if (!lawyer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { clientId?: unknown; templateId?: unknown; newCompanyName?: unknown };
  let clientId = typeof body.clientId === "string" ? body.clientId : "";
  const templateId = typeof body.templateId === "string" ? body.templateId : "";
  const newCompanyName = typeof body.newCompanyName === "string" ? body.newCompanyName.trim() : "";
  if ((!clientId && !newCompanyName) || !templateId) {
    return NextResponse.json({ error: "bad_request", message: "请选择客户（或填写新客户的企业名称）和问卷" }, { status: 400 });
  }

  const { prisma } = await import("@/lib/prisma");
  if (!clientId) {
    // 新建客户：只需企业名称。已有同名企业账号时直接复用，不重复创建；
    // 新建的账号没有手机号/邮箱，暂时无法登录，之后可在客户管理里补充联系方式。
    const same = await prisma.user.findFirst({ where: { role: "client", companyName: newCompanyName } });
    clientId = same
      ? same.id
      : (await prisma.user.create({ data: { role: "client", companyName: newCompanyName } })).id;
  }
  const [client, template] = await Promise.all([
    prisma.user.findFirst({ where: { id: clientId, role: "client" } }),
    prisma.questionnaireTemplate.findUnique({ where: { id: templateId } }),
  ]);
  if (!client) return NextResponse.json({ error: "not_found", message: "客户不存在" }, { status: 404 });
  if (!template) return NextResponse.json({ error: "not_found", message: "问卷模板不存在" }, { status: 404 });

  const draft = await prisma.checkup.findFirst({
    where: { clientId, templateId, status: "draft" },
    orderBy: { updatedAt: "desc" },
  });
  if (draft) return NextResponse.json({ ok: true, token: draft.token, resumed: true });

  const token = randomUUID().replace(/-/g, "").slice(0, 12);
  const created = await prisma.checkup.create({
    data: {
      token,
      status: "draft",
      companyName: client.companyName ?? "",
      contactName: client.name ?? "",
      contactPhone: client.phone ?? "",
      answersJson: {},
      clientId,
      templateId,
    },
  });
  return NextResponse.json({ ok: true, token: created.token, resumed: false });
}
