// 地圖下載的網路容錯(2026-11-21 審查 H6,decisions/0057):逾時、重試與指數退避。

/** 單一請求逾時(毫秒);手機網路慢時 1 MB 分區也應在這之內下載完 */
export const FETCH_TIMEOUT_MS = 15000;

/** HTTP 錯誤(帶狀態碼;限流和暫時逾時應退避重試) */
export class HttpError extends Error {
  constructor(readonly status: number, readonly url: string, message?: string) {
    super(message ?? `HTTP ${status}: ${url}`);
  }
  get permanent(): boolean {
    return this.status >= 400 && this.status < 500 && ![408, 425, 429].includes(this.status);
  }
}

/** 加上逾時的 fetch:超過 timeoutMs 就中止並丟出錯誤 */
export function fetchWithTimeout(doFetch: typeof fetch, url: string, timeoutMs?: number) {
  return request(doFetch, url, timeoutMs, async r => r);
}

async function request<T>(
  doFetch: typeof fetch,
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  read: (response: Response) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  signal?.throwIfAborted();
  const abort = () => ctrl?.abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl?.abort();
      reject(new Error(`逾時 ${timeoutMs} ms: ${url}`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([doFetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(read), timeout]);
  } finally {
    signal?.removeEventListener('abort', abort);
    clearTimeout(timer);
  }
}

export interface RetryOptions {
  /** 失敗後再試幾次(預設 2,也就是最多 3 次) */
  signal?: AbortSignal;
  retries?: number;
  timeoutMs?: number;
  /** 第一次重試前等待毫秒數,之後每次加倍(預設 1000) */
  baseDelayMs?: number;
  /** 測試注入用 */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * 逾時 + 重試的 fetch,回傳 ok 的 Response。
 * 網路錯誤、逾時、限流、5xx 會重試。
 */
export function fetchRetry(doFetch: typeof fetch, url: string, opts: RetryOptions = {}) {
  return retry(doFetch, url, opts, async r => r);
}

/** 計時器包含等待標頭、下載本體和 JSON 讀取，發生中斷時整份重試。 */
export function fetchJson<T>(doFetch: typeof fetch, url: string, opts: RetryOptions = {}): Promise<T> {
  return retry(doFetch, url, opts, r => r.json() as Promise<T>);
}

async function retry<T>(doFetch: typeof fetch, url: string, opts: RetryOptions, read: (r: Response) => Promise<T>): Promise<T> {
  const retries = opts.retries ?? 2;
  const base = opts.baseDelayMs ?? 1000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(base * 2 ** (attempt - 1));
    try {
      return await request(doFetch, url, opts.timeoutMs, async r => {
        if (r.ok) return read(r);
        void r.body?.cancel().catch(() => {});
        throw new HttpError(r.status, url);
      }, opts.signal);
    } catch (e) {
      opts.signal?.throwIfAborted();
      if (e instanceof HttpError && e.permanent) throw e;
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** 串流分區失敗後的等待時間:2 s、4 s、8 s… 最多 60 s */
export function retryBackoffMs(failures: number): number {
  return Math.min(60000, 2000 * 2 ** Math.max(0, failures - 1));
}
