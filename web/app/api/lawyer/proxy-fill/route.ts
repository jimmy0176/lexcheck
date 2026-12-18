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

  const body = (await req.json().catch(() => ({}))) as { clientId?: unknown; templateId?: unknown };
  const clientId = typeof body.clientId === "string" ? body.clientId : "";
  const templateId = typeof body.templateId === "string" ? body.templateId : "";
  if (!clientId || !templateId) {
    return NextResponse.json({ error: "bad_request", message: "请选择客户和问卷" }, { status: 400 });
  }

  const { prisma } = await import("@/lib/prisma");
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
