import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { prisma } = await import("@/lib/prisma");
  const apps = await prisma.lawyerApplication.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
  const contacts = await prisma.contact.findMany({
    where: { phone: { in: apps.map((a) => a.phone) } },
    select: { name: true, office: true, phone: true },
  });
  const items = apps.map((a) => {
    const matched = contacts.filter((c) => c.phone === a.phone);
    return {
      id: a.id,
      name: a.name,
      phone: a.phone,
      workspaces: a.workspaces,
      status: a.status,
      grantedAdmin: a.grantedAdmin,
      createdAt: a.createdAt.toISOString(),
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
      // 实时按通讯录当前内容判断（审批前通讯录可能刚被补录）
      inContacts: matched.length > 0,
      contactName: matched[0]?.name ?? null,
      contactOffices: Array.from(new Set(matched.map((m) => m.office))),
    };
  });
  return NextResponse.json({ items });
}
