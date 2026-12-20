import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { QuestionnaireClient } from "./QuestionnaireClient";

export default async function QuestionnairePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams?: Promise<{ edit?: string }>;
}) {
  const { token } = await params;
  const sp = searchParams ? await searchParams : undefined;

  const user = await getSessionUser();
  if (!user) {
    redirect(`/?next=${encodeURIComponent(`/q/${token}`)}`);
  }
  const isLawyer = user.role === "lawyer";
  if (user.role !== "client" && !isLawyer) {
    redirect("/lawyer/checkups/lexcheck");
  }

  const { prisma } = await import("@/lib/prisma");
  const checkup = await prisma.checkup.findUnique({
    where: { token },
    select: { clientId: true, client: { select: { companyName: true, name: true, phone: true } } },
  });
  if (isLawyer && !checkup) {
    redirect("/lawyer/checkups/lexcheck?view=questionnaire-config&tab=proxy");
  }
  if (!isLawyer && checkup && checkup.clientId !== user.id) {
    return (
      <main className="min-h-dvh bg-background">
        <div className="mx-auto w-full max-w-lg px-6 py-16">
          <h1 className="text-2xl font-semibold tracking-tight">无权访问</h1>
          <p className="mt-3 text-sm text-muted-foreground">该问卷不属于当前登录的客户账号。</p>
        </div>
      </main>
    );
  }

  // 律师从"已收集"点编辑进入：已提交的问卷也允许修改并保存（状态仍是已提交）
  const editSubmitted = isLawyer && sp?.edit === "1";

  return (
    <QuestionnaireClient
      token={token}
      defaultCompanyName={(isLawyer ? checkup?.client?.companyName : user.companyName) ?? ""}
      defaultContactName={(isLawyer ? checkup?.client?.name : user.name) ?? ""}
      defaultContactPhone={(isLawyer ? checkup?.client?.phone : user.phone) ?? ""}
      proxyBackHref={
        isLawyer
          ? `/lawyer/checkups/lexcheck?view=questionnaire-config&tab=${editSubmitted ? "collected" : "proxy"}`
          : undefined
      }
      lawyerEditSubmitted={editSubmitted}
    />
  );
}

