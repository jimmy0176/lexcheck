import { NextResponse } from "next/server";
import {
  consumeEmailVerificationCode,
  getAuthSettings,
  hashPassword,
  isValidEmail,
  isValidPhone,
} from "@/lib/auth";
import { checkVerificationSms, isSmsConfigured } from "@/lib/sms";

export const runtime = "nodejs";

/** 忘记密码：用邮箱/手机号验证码证明身份后直接重设密码（仅限已注册账号，不会创建账号、也不自动登录）。 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; phone?: string; code?: string; newPassword?: string };
    const email = (body.email ?? "").trim();
    const phone = (body.phone ?? "").trim();
    const code = (body.code ?? "").trim();
    const newPassword = body.newPassword ?? "";

    if (!code) return NextResponse.json({ error: "bad_request", message: "请输入验证码" }, { status: 400 });
    if (newPassword.length < 6) {
      return NextResponse.json({ error: "bad_request", message: "新密码至少 6 位" }, { status: 400 });
    }

    const { prisma } = await import("@/lib/prisma");
    const settings = await getAuthSettings();

    if (email) {
      if (!isValidEmail(email)) {
        return NextResponse.json({ error: "bad_request", message: "请输入正确的邮箱地址" }, { status: 400 });
      }
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) return NextResponse.json({ error: "not_found", message: "账号不存在" }, { status: 400 });
      if (!(await consumeEmailVerificationCode(email, code))) {
        return NextResponse.json({ error: "bad_code", message: "验证码错误或已过期" }, { status: 400 });
      }
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(newPassword) } });
      return NextResponse.json({ ok: true });
    }

    if (!isValidPhone(phone)) {
      return NextResponse.json({ error: "bad_request", message: "请输入正确的手机号或邮箱" }, { status: 400 });
    }
    const user = await prisma.user.findUnique({ where: { phone } });
    if (!user) return NextResponse.json({ error: "not_found", message: "账号不存在" }, { status: 400 });

    if (isSmsConfigured()) {
      if (!(await checkVerificationSms(phone, code))) {
        return NextResponse.json({ error: "bad_code", message: "验证码错误或已过期" }, { status: 400 });
      }
    } else {
      if (!settings.tempCodeEnabled) {
        return NextResponse.json(
          { error: "code_service_unavailable", message: "验证码服务暂未开通，请联系管理员" },
          { status: 400 }
        );
      }
      if (code !== settings.tempCode) {
        return NextResponse.json({ error: "bad_code", message: "验证码错误" }, { status: 400 });
      }
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(newPassword) } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: "server_error", message: String(e) }, { status: 500 });
  }
}
