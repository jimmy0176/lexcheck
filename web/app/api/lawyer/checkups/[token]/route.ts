import { NextResponse } from "next/server";
import { requireLawyerApi } from "@/lib/auth";

export const runtime = "nodejs";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const lawyer = await requireLawyerApi();
  if (!lawyer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { token } = await params;
  const { prisma } = await import("@/lib/prisma");
  const checkup = await prisma.checkup.findUnique({
    where: { token },
    select: { id: true, workspace: { select: { finalReport: { select: { finalizedAt: true, finalizedById: true } } } } },
  });
  if (!checkup) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // 保护：已定稿的报告只有定稿人本人或管理员能删（历史定稿没有定稿人记录，只允许管理员）
  const fin = checkup.workspace?.finalReport;
  if (fin?.finalizedAt && !lawyer.isAdmin && fin.finalizedById !== lawyer.id) {
    return NextResponse.json(
      { error: "forbidden", message: "该体检的报告已由其他律师定稿，只有定稿人或管理员可以删除" },
      { status: 403 }
    );
  }

  // 附件 / 工作区草稿与终稿 / 体检报告任务均已在 schema 中配置 onDelete: Cascade，随此次删除一并清理。
  await prisma.checkup.delete({ where: { id: checkup.id } });

  return NextResponse.json({ ok: true });
}
