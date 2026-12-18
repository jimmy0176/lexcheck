import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { HomeLoginPanel } from "./HomeLoginPanel";
import { REPORT_FIRM_NAME } from "@/lib/report-layouts";

/** 只接受站内相对路径，避免 next 参数被用来跳到外部地址（开放重定向）。 */
function safeNextPath(raw: string | undefined): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  return raw;
}

/**
 * next 必须和当前登录角色匹配才采用，否则忽略、退回角色默认落地页。
 * 避免律师账号带着客户专用的 next（如 /q）登录时被送进一个自己无权访问的页面，
 * 那边的鉴权又会把他们送回这里、重新套用同一个 next——形成死循环。
 */
function nextPathForRole(nextPath: string | null, role: string): string | null {
  if (!nextPath) return null;
  const isLawyerPath = nextPath.startsWith("/lawyer");
  return role === "lawyer" ? (isLawyerPath ? nextPath : null) : isLawyerPath ? null : nextPath;
}

export default async function Home({
  searchParams,
}: {
  searchParams?: Promise<{ next?: string }>;
}) {
  const nextPath = safeNextPath((await searchParams)?.next);
  const user = await getSessionUser();
  if (user) {
    redirect(nextPathForRole(nextPath, user.role) ?? (user.role === "lawyer" ? "/lawyer/checkups/lexcheck" : "/q"));
  }

  return (
    <main className="flex min-h-dvh">
      <div className="flex w-full flex-col items-center justify-center bg-muted/12 px-8 py-16 sm:w-1/2 sm:px-16 lg:px-24">
        <div className="w-full max-w-[35rem] rounded-2xl bg-white p-10 shadow-xl sm:p-12 lg:p-14">
          <h1 className="text-3xl font-normal tracking-tight text-primary">欢迎回来</h1>
          <div className="mt-8">
            <HomeLoginPanel next={nextPath ?? undefined} />
          </div>
        </div>
      </div>

      {/* 版式比例参照《1+N 法律顾问赋能手册》封面：上方英文、中部标识+标题+1N 图形、底部业务领域；下半部分改为靠左对齐。尺寸用 vh 按视口高度等比缩放。 */}
      <div className="relative hidden min-h-dvh overflow-hidden bg-primary text-primary-foreground sm:block sm:w-1/2">
        <div className="absolute left-[10%] right-[6%] top-[5.8%] text-[clamp(13px,1.6vh,16.5px)] leading-[1.55] text-[#0a0000]">
          <p>1+N Legal Counsel Empowerment Manual</p>
          <p>First Edition · November 2025</p>
        </div>

        <div className="absolute left-[10%] right-[6%] top-[35%]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-white.svg" alt="HE Partners" className="h-[3.4vh] min-h-7 w-auto" />
          <h2 className="mt-[3.2vh] text-[clamp(35px,4.85vh,57px)] font-bold leading-none tracking-tight">1+N</h2>
          <p
            className="mt-[1.4vh] text-[clamp(22px,3.1vh,35px)] font-normal leading-none tracking-[0.12em]"
            style={{ fontFamily: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif' }}
          >
            法律顾问赋能
          </p>
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/mark-1n.svg"
          alt=""
          aria-hidden
          className="absolute left-[calc(10%-0.4vh)] top-[54.5%] h-[29.2vh] w-auto select-none"
        />

        <div className="absolute bottom-[5.5%] left-[10%] right-[6%] text-[clamp(13px,1.6vh,16.5px)] leading-[1.55] text-[#0a0000]">
          <p>HR • Contract • IP • Tax • Inheritance • International</p>
          <p>Criminal • Restructuring</p>
          <p className="mt-[1.2vh] font-medium">{REPORT_FIRM_NAME}</p>
        </div>
      </div>
    </main>
  );
}
