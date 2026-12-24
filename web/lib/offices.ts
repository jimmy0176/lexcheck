/** 律所办公区 = 系统里的「工作区」。取自《剑桥颐华通讯录》，律师注册申请只能从这里选。 */
export const OFFICES = [
  { key: "suzhou-center", label: "苏州中心办公区" },
  { key: "suzhou-bay", label: "苏州湾办公区" },
  { key: "zhangjiagang", label: "张家港办公区" },
  { key: "changshu", label: "常熟办公区" },
] as const;

export type OfficeKey = (typeof OFFICES)[number]["key"];

export const OFFICE_KEYS: string[] = OFFICES.map((o) => o.key);

export function officeLabel(key: string): string {
  return OFFICES.find((o) => o.key === key)?.label ?? key;
}

/** 只保留合法的办公区 key，去重并保持通讯录里的顺序。 */
export function sanitizeOffices(input: unknown): string[] {
  const set = new Set(Array.isArray(input) ? input.filter((x): x is string => typeof x === "string") : []);
  return OFFICE_KEYS.filter((k) => set.has(k));
}
