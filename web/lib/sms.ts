/**
 * 阿里云「号码认证服务」PNVS（Dypnsapi）短信验证码。
 * 验证码由阿里云生成并校验，本系统不存储、不比对。
 * 环境变量：SMS_ACCESS_KEY_ID / SMS_ACCESS_KEY_SECRET / SMS_SIGN_NAME / SMS_TEMPLATE_LOGIN_REGISTER
 * 可选：SMS_ENDPOINT（默认 dypnsapi.aliyuncs.com）。
 */

const VALID_SECONDS = 300;

export function isSmsConfigured(): boolean {
  const e = process.env;
  const vals = [e.SMS_ACCESS_KEY_ID, e.SMS_ACCESS_KEY_SECRET, e.SMS_SIGN_NAME, e.SMS_TEMPLATE_LOGIN_REGISTER];
  return vals.every((v) => !!v && v.trim() !== "" && v !== "demo-disabled");
}

/** 非生产（演示/展示）环境禁止真实发送。 */
function isSmsBlockedEnv(): boolean {
  const env = process.env.APP_ENV;
  return env === "demo" || env === "showcase";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// SDK 的 CJS/ESM 互操作多包了一层，真正的类可能在 mod、mod.default 或 mod.default.default 上
function pick(mod: any, name: string): any {
  return mod?.[name] ?? mod?.default?.[name] ?? mod?.default?.default?.[name];
}

async function getClient() {
  const dyp: any = await import("@alicloud/dypnsapi20170525");
  const openApi: any = await import("@alicloud/openapi-client");
  const util: any = await import("@alicloud/tea-util");
  const ClientCtor = dyp.default?.default ?? dyp.default;
  const Config = pick(openApi, "Config");
  const client = new ClientCtor(
    new Config({
      accessKeyId: process.env.SMS_ACCESS_KEY_ID,
      accessKeySecret: process.env.SMS_ACCESS_KEY_SECRET,
      endpoint: process.env.SMS_ENDPOINT || "dypnsapi.aliyuncs.com",
    })
  );
  return {
    client,
    RuntimeOptions: pick(util, "RuntimeOptions"),
    SendReq: pick(dyp, "SendSmsVerifyCodeRequest"),
    CheckReq: pick(dyp, "CheckSmsVerifyCodeRequest"),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function sendVerificationSms(phone: string): Promise<void> {
  if (isSmsBlockedEnv()) throw new Error("当前环境禁止发送短信");
  const { client, RuntimeOptions, SendReq } = await getClient();
  const req = new SendReq({
    phoneNumber: phone,
    signName: process.env.SMS_SIGN_NAME,
    templateCode: process.env.SMS_TEMPLATE_LOGIN_REGISTER,
    // ##code## 是该 API 的专属占位符，阿里云会替换为其生成的真实验证码
    templateParam: JSON.stringify({ code: "##code##", min: String(VALID_SECONDS / 60) }),
    validTime: VALID_SECONDS,
  });
  const resp = await client.sendSmsVerifyCodeWithOptions(req, new RuntimeOptions({}));
  if (resp.body?.code !== "OK") {
    throw new Error(`短信发送失败：${resp.body?.code} ${resp.body?.message}`);
  }
}

export async function checkVerificationSms(phone: string, code: string): Promise<boolean> {
  if (isSmsBlockedEnv()) return false;
  const { client, RuntimeOptions, CheckReq } = await getClient();
  try {
    const resp = await client.checkSmsVerifyCodeWithOptions(
      new CheckReq({ phoneNumber: phone, verifyCode: code }),
      new RuntimeOptions({})
    );
    return resp.body?.model?.verifyResult === "PASS";
  } catch (e) {
    // 验证码已被用过/无对应记录时 SDK 直接抛 isv.* 错误，视为验证码不对
    const c = (e as { code?: string })?.code ?? "";
    if (/^isv\./i.test(c)) return false;
    throw e;
  }
}
