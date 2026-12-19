import { AsyncLocalStorage } from "node:async_hooks";

/**
 * 把"请求被客户端中止"的信号带进深层调用（大模型请求等），避免逐层传参。
 * 路由用 runWithAbortSignal(req.signal, fn) 包住生成逻辑；callChatCompletions 自动读取并中断 fetch，
 * 生成流程在写入历史记录前调用 throwIfAborted()，被中止的这次生成不会留下历史版本。
 */
const als = new AsyncLocalStorage<{ signal: AbortSignal }>();

export function runWithAbortSignal<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  return als.run({ signal }, fn);
}

export function currentAbortSignal(): AbortSignal | undefined {
  return als.getStore()?.signal;
}

export function throwIfAborted(): void {
  if (als.getStore()?.signal.aborted) throw new Error("aborted");
}
