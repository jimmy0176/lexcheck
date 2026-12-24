import { NextResponse } from "next/server";
import { isValidEmail, isValidPhone, requireAdminApi } from "@/lib/auth";
import { sanitizeOffices } from "@/lib/offices";

export const runtime = "nodejs";

export async function GET() {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { prisma } = await import("@/lib/prisma");
  const users = await prisma.user.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ users });
}

export async function POST(req: Request) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  try {
    const body = (await req.json()) as {
      email?: string;
      phone?: string;
      role?: string;
      name?: string;
      companyName?: string;
      isAdmin?: boolean;
      workspaces?: unknown;
    };
    const email = (body.email ?? "").trim();
    const phone = (body.phone ?? "").trim();
    const role = body.role === "lawyer" ? "lawyer" : body.role === "client" ? "client" : null;
    const name = (body.name ?? "").trim();
    const companyName = (body.companyName ?? "").trim();

    if (!isValidPhone(phone)) {
      return NextResponse.json({ error: "bad_request", message: "请输入正确的手机号" }, { status: 400 });
    }
    if (email && !isValidEmail(email)) {
      return NextResponse.json({ error: "bad_request", message: "邮箱格式不正确" }, { status: 400 });
    }
    if (!role) {
      return NextResponse.json({ error: "bad_request", message: "请选择账号角色" }, { status: 400 });
    }
    if (role === "client" && !companyName) {
      return NextResponse.json({ error: "bad_request", message: "客户账号需填写公司名称" }, { status: 400 });
    }

    const workspaces = role === "lawyer" ? sanitizeOffices(body.workspaces) : [];
    if (role === "lawyer" && workspaces.length === 0) {
      return NextResponse.json({ error: "bad_request", message: "律师账号需至少选择一个工作区" }, { status: 400 });
    }

    const { prisma } = await import("@/lib/prisma");
    if (email) {
      const existingEmail = await prisma.user.findUnique({ where: { email } });
      if (existingEmail) {
        return NextResponse.json({ error: "conflict", message: "该邮箱已存在账号" }, { status: 409 });
      }
    }
    const existingPhone = await prisma.user.findUnique({ where: { phone } });
    if (existingPhone) {
      return NextResponse.json({ error: "conflict", message: "该手机号已存在账号" }, { status: 409 });
    }

    const user = await prisma.user.create({
      data: {
        email: email || null,
        phone,
        role,
        name: name || null,
        companyName: role === "client" ? companyName : null,
        isAdmin: role === "lawyer" ? Boolean(body.isAdmin) : false,
        workspaces,
      },
    });
    return NextResponse.json({ ok: true, user });
  } catch (e) {
    return NextResponse.json({ error: "server_error", message: String(e) }, { status: 500 });
  }
}
