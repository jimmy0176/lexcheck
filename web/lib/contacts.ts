/** 查通讯录里手机号相同的条目（只看手机号完全一致的条目，总机等"Tel:"条目不会命中）。 */
export async function findContactsByPhone(phone: string) {
  const { prisma } = await import("@/lib/prisma");
  return prisma.contact.findMany({ where: { phone }, select: { id: true, name: true, office: true } });
}
