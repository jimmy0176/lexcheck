import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { OFFICE_KEYS } from "@/lib/offices";

export const runtime = "nodejs";

type Item = { office?: unknown; name?: unknown; ext?: unknown; phone?: unknown; floor?: unknown; title?: unknown };

/**
 * 导入通讯录（JSON 数组，每项含 office/name/ext/phone/floor/title），整体覆盖现有通讯录。
 * 通讯录含个人手机号，所以不放进（公开的）代码仓库，由管理员在后台上传。
 */
export async function POST(req: Request) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  let items: Item[];
  try {
    const body = (await req.json()) as { contacts?: unknown };
    if (!Array.isArray(body.contacts)) throw new Error();
    items = body.contacts as Item[];
  } catch {
    return NextResponse.json({ error: "bad_request", message: "文件格式不正确，需要是通讯录 JSON 数组" }, { status: 400 });
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const rows = items
    .map((c, i) => ({
      office: str(c.office),
      name: str(c.name),
      ext: str(c.ext),
      phone: str(c.phone),
      floor: str(c.floor),
      title: str(c.title),
      sortOrder: i,
    }))
    .filter((c) => c.name && OFFICE_KEYS.includes(c.office));
  if (rows.length === 0) {
    return NextResponse.json({ error: "bad_request", message: "没有可导入的条目（办公区或姓名不正确）" }, { status: 400 });
  }
  const { prisma } = await import("@/lib/prisma");
  await prisma.$transaction([prisma.contact.deleteMany({}), prisma.contact.createMany({ data: rows })]);
  return NextResponse.json({ ok: true, count: rows.length, skipped: items.length - rows.length });
}
