import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { OFFICE_KEYS } from "@/lib/offices";

export const runtime = "nodejs";

export async function GET() {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { prisma } = await import("@/lib/prisma");
  const contacts = await prisma.contact.findMany({ orderBy: [{ office: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] });
  return NextResponse.json({ contacts });
}

export async function POST(req: Request) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = (await req.json()) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const office = str(b.office);
  const name = str(b.name);
  if (!OFFICE_KEYS.includes(office)) return NextResponse.json({ error: "bad_request", message: "请选择办公区" }, { status: 400 });
  if (!name) return NextResponse.json({ error: "bad_request", message: "请填写姓名" }, { status: 400 });
  const { prisma } = await import("@/lib/prisma");
  const last = await prisma.contact.aggregate({ where: { office }, _max: { sortOrder: true } });
  const contact = await prisma.contact.create({
    data: { office, name, ext: str(b.ext), phone: str(b.phone), floor: str(b.floor), title: str(b.title), sortOrder: (last._max.sortOrder ?? 0) + 1 },
  });
  return NextResponse.json({ ok: true, contact });
}
