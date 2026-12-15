import { NextResponse } from "next/server";
import { requireLawyerApi } from "@/lib/auth";
import { parseReportLayout } from "@/lib/report-layouts";

export const runtime = "nodejs";

export async function GET() {
  const lawyer = await requireLawyerApi();
  if (!lawyer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ layout: parseReportLayout(lawyer.reportLayout) });
}

export async function PATCH(req: Request) {
  const lawyer = await requireLawyerApi();
  if (!lawyer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const body = (await req.json()) as { layout?: string };
    const layout = parseReportLayout(body.layout);
    const { prisma } = await import("@/lib/prisma");
    await prisma.user.update({ where: { id: lawyer.id }, data: { reportLayout: layout } });
    return NextResponse.json({ ok: true, layout });
  } catch (e) {
    return NextResponse.json({ error: "server_error", message: String(e) }, { status: 500 });
  }
}
