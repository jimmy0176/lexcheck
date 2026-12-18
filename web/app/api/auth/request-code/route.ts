import { NextResponse } from "next/server";
import { createEmailVerificationCode, getAuthSettings, isValidEmail, isValidPhone } from "@/lib/auth";
import { isEmailConfigured, sendSystemEmail } from "@/lib/email";
import { isSmsConfigured, sendVerificationSms } from "@/lib/sms";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { phone?: string; email?: string };
    const email = (body.email ?? "").trim();
    const phone = (body.phone ?? "").trim();

    const settings = await getAuthSettings();
    const { prisma } = await import("@/lib/prisma");

    if (email) {
      if (!isValidEmail(email)) {
        return NextResponse.json({ error: "bad_request", message: "请输入正确的邮箱地址" }, { status: 400 });
      }
      if (!isEmailConfigured(settings)) {
        return NextResponse.json(
          { error: "code_service_unavailable", message: "系统邮箱尚未配置，请联系管理员或改用手机号登录" },
          { status: 400 }
        );
      }

      const existing = await prisma.user.findUnique({ where: { email } });
      const isNewEmail = !existing;

      const code = await createEmailVerificationCode(email);
      try {
        await sendSystemEmail(settings, {
          to: email,
          subject: "HE Partners 登录验证码",
          text: `您的验证码是：${code}，10 分钟内有效。如非本人操作请忽略此邮件。`,
          html: `<p>您的验证码是：<b style="font-size:18px">${code}</b>，10 分钟内有效。</p><p>如非本人操作请忽略此邮件。</p>`,
        });
      } catch (e) {
        return NextResponse.json(
          { error: "email_send_failed", message: `验证码发送失败：${e instanceof Error ? e.message : String(e)}` },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        isNewEmail,
        requireInviteCode: isNewEmail && settings.registrationMode === "invite_only",
      });
    }

    if (!isValidPhone(phone)) {
      return NextResponse.json({ error: "bad_request", message: "请输入正确的手机号或邮箱" }, { status: 400 });
    }

    const smsOn = isSmsConfigured();
    if (!smsOn && !settings.tempCodeEnabled) {
      return NextResponse.json(
        { error: "code_service_unavailable", message: "验证码服务暂未开通，请联系管理员" },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { phone } });

    if (smsOn) {
      const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
      const now = Date.now();
      const recent = await prisma.smsSendLog.findFirst({
        where: { phone, purpose: "login", createdAt: { gt: new Date(now - 60_000) } },
      });
      if (recent) {
        return NextResponse.json({ error: "too_frequent", message: "发送过于频繁，请 60 秒后再试" }, { status: 429 });
      }
      const dayCount = await prisma.smsSendLog.count({
        where: { phone, purpose: "login", createdAt: { gt: new Date(now - 86_400_000) } },
      });
      if (dayCount >= 10) {
        return NextResponse.json({ error: "too_many", message: "今日验证码发送次数已达上限，请明天再试" }, { status: 429 });
      }
      if (!existing && ip) {
        const ipCount = await prisma.smsSendLog.count({
          where: { ip, createdAt: { gt: new Date(now - 86_400_000) } },
        });
        if (ipCount >= 20) {
          return NextResponse.json({ error: "too_many", message: "操作过于频繁，请稍后再试" }, { status: 429 });
        }
      }
      try {
        await sendVerificationSms(phone);
      } catch (e) {
        console.error("[sms] send failed:", e);
        return NextResponse.json({ error: "sms_send_failed", message: "短信发送失败，请稍后重试" }, { status: 502 });
      }
      await prisma.smsSendLog.create({ data: { phone, purpose: "login", ip } });
    }

    if (existing) {
      return NextResponse.json({ ok: true, isNewPhone: false, requireInviteCode: false });
    }

    // 未注册手机号：只能作为客户账号注册，律师账号一律由管理员添加。
    return NextResponse.json({
      ok: true,
      isNewPhone: true,
      requireInviteCode: settings.registrationMode === "invite_only",
    });
  } catch (e) {
    return NextResponse.json({ error: "server_error", message: String(e) }, { status: 500 });
  }
}
