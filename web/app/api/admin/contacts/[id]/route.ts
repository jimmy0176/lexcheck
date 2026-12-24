import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { OFFICE_KEYS } from "@/lib/offices";

export const runtime = "nodejs";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await params;
  const b = (await req.json()) as Record<string, unknown>;
  const data: Record<string, string> = {};
  for (const k of ["name", "ext", "phone", "floor", "title"] as const) {
    if (typeof b[k] === "string") data[k] = (b[k] as string).trim();
  }
  if (typeof b.office === "string") {
    if (!OFFICE_KEYS.includes(b.office)) return NextResponse.json({ error: "bad_request", message: "办公区不正确" }, { status: 400 });
    data.office = b.office;
  }
  if ("name" in data && !data.name) return NextResponse.json({ error: "bad_request", message: "姓名不能为空" }, { status: 400 });
  const { prisma } = await import("@/lib/prisma");
  const contact = await prisma.contact.update({ where: { id }, data });
  return NextResponse.json({ ok: true, contact });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await params;
  const { prisma } = await import("@/lib/prisma");
  await prisma.contact.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
