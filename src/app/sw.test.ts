/**
 * SW-01 (v3 stage 3): service-worker behavior tests. The worker source is
 * evaluated in a sandbox that stubs the SW globals (caches, clients,
 * fetch); the tests pin the two review findings:
 *
 * - NAV-03: a navigation that exceeds the network timeout falls back to the
 *   cached shell (lie-fi must not hang the app), while a fast network
 *   response still wins.
 * - CACHE-VER: the cache name is build-versioned and activate deletes every
 *   cache not in the current list (no accumulation between updates).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SW_PATH = join(new URL("../../public/sw.js", import.meta.url).pathname);

/** The test's own fetch stand-in; the SW sandbox receives it explicitly. */
const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  globalThis.fetch(input, init);

type Listener = (event: unknown) => void;

interface FakeCache {
  storage: Map<string, Response>;
  put: (key: string, response: Response) => Promise<void>;
  match: (key: string) => Promise<Response | undefined>;
  addAll: (urls: string[]) => Promise<void>;
}

interface WorkerSandbox {
  listeners: Map<string, Listener[]>;
  cacheName: string;
  caches: Map<string, FakeCache>;
  open: (name: string) => Promise<FakeCache>;
  fireActivate: () => Promise<void>;
  /** Runs the fetch listeners; resolves when respondWith's promise settles. */
  fireFetch: (request: Request) => Promise<Response | undefined>;
}

/** Evaluates public/sw.js with stubbed SW globals; returns the sandbox. */
async function loadWorker(options: { fetchImpl?: typeof fetch } = {}): Promise<WorkerSandbox> {
  const source = readFileSync(SW_PATH, "utf8");
  const listeners = new Map<string, Listener[]>();
  const cachesMap = new Map<string, FakeCache>();

  // Mirrors CacheStorage.open: async, one shared FakeCache per name.
  const open = vi.fn(async (name: string) => {
    let cache = cachesMap.get(name);
    if (!cache) {
      const store = new Map<string, Response>();
      cache = {
        storage: store,
        put: async (key: string, response: Response) => {
          store.set(key, response);
        },
        match: async (key: string) => store.get(key),
        addAll: async (urls: string[]) => {
          for (const url of urls) store.set(url, new Response("x"));
        },
      };
      cachesMap.set(name, cache);
    }
    return cache;
  });

  const sandbox: WorkerSandbox = {
    listeners,
    cacheName: "",
    caches: cachesMap,
    open: async (name: string) => (await open(name)) as FakeCache,
    fireActivate: async () => {
      for (const listener of listeners.get("activate") ?? []) {
        await listener({ waitUntil: (p: Promise<unknown>) => p });
      }
    },
    fireFetch: (request: Request) => {
      return new Promise((resolve) => {
        const respondWith = (p: Promise<Response>) => {
          void p.then(
            (r) => resolve(r),
            () => resolve(undefined),
          );
        };
        for (const listener of listeners.get("fetch") ?? []) listener({ request, respondWith });
      });
    },
  };

  const selfObj: Record<string, unknown> = {
    location: { origin: "https://app.test" },
    navigator: { serviceWorker: { controller: null } },
    clients: { matchAll: async () => [], claim: async () => {} },
    addEventListener: (type: string, listener: Listener) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    __PRECACHE_ASSETS__: ["/assets/app-abc.js"],
    __CACHE_VERSION__: "test1234abcd",
  };

  const wrapped = new Function(
    "self",
    "caches",
    "fetch",
    "Request",
    "Response",
    "AbortController",
    "setTimeout",
    "clearTimeout",
    `
    ${source}
    self.__CACHE_NAME = CACHE;
    `,
  );
  wrapped(
    selfObj,
    {
      open,
      // The SW's cache-first branch falls back to the global caches.match.
      match: async (request: Request | string) => {
        const key = typeof request === "string" ? request : new URL(request.url).pathname;
        for (const cache of cachesMap.values()) {
          const hit = await cache.match(key);
          if (hit) return hit;
        }
        return undefined;
      },
      keys: async () => [...cachesMap.keys()],
      delete: async (name: string) => cachesMap.delete(name),
    },
    options.fetchImpl ?? fetchImpl,
    Request,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
  );
  sandbox.cacheName = selfObj.__CACHE_NAME as string;
  return sandbox;
}

/**
 * A navigation-like request. The Request constructor rejects mode "navigate"
 * (only the browser creates those), so the test stubs the flag the SW reads.
 */
function makeRequest(mode: "navigate" | "cors"): Request {
  const request = new Request("https://app.test/", mode === "navigate" ? {} : { mode });
  if (mode === "navigate") Object.defineProperty(request, "mode", { value: "navigate" });
  return request;
}

describe("SW-01 / CACHE-VER: versioned cache name", () => {
  it("cache name carries the build-injected version", async () => {
    const worker = await loadWorker();
    expect(worker.cacheName).toBe("smetamaster-cache-test1234abcd");
  });

  it("activate deletes caches that are not the current one", async () => {
    const worker = await loadWorker();
    await worker.open(worker.cacheName); // the current build's cache
    worker.caches.set("smetamaster-cache-oldversion", { storage: new Map() } as unknown as FakeCache);
    worker.caches.set("unrelated-cache", { storage: new Map() } as unknown as FakeCache);
    await worker.fireActivate();
    expect([...worker.caches.keys()].sort()).toEqual(["smetamaster-cache-test1234abcd"]);
  });
});

describe("SW-01 / NAV-03: navigation network-first with timeout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a stalled network answers from cache at the timeout, not later", async () => {
    // Lie-fi: the connection never answers but honors the abort signal, like
    // a real fetch would.
    const neverResolves = vi.fn(
      (_input: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted", "AbortError")),
          );
        }),
    );
    const worker = await loadWorker({ fetchImpl: neverResolves as unknown as typeof fetch });
    const cache = await worker.open(worker.cacheName);
    await cache.put("/", new Response("<html>cached shell</html>"));

    const pending = worker.fireFetch(makeRequest("navigate"));
    // Just before the timeout nothing has answered yet...
    await vi.advanceTimersByTimeAsync(2400);
    // ...and the abort at 2500 ms makes the cached shell take over.
    await vi.advanceTimersByTimeAsync(200);
    const response = await pending;
    expect(response).toBeDefined();
    expect(await response!.text()).toBe("<html>cached shell</html>");
    expect(neverResolves).toHaveBeenCalledTimes(1);
  });

  it("a network error also falls back to the cached shell", async () => {
    const failing = vi.fn(() => Promise.reject(new TypeError("network down")));
    const worker = await loadWorker({ fetchImpl: failing as unknown as typeof fetch });
    const cache = await worker.open(worker.cacheName);
    await cache.put("/", new Response("<html>cached shell</html>"));
    const response = await worker.fireFetch(makeRequest("navigate"));
    expect(await response!.text()).toBe("<html>cached shell</html>");
  });

  it("a fast network response wins and refreshes the cached shell", async () => {
    const worker = await loadWorker({
      fetchImpl: vi.fn(() => Promise.resolve(new Response("<html>fresh</html>"))) as unknown as typeof fetch,
    });
    const cache = await worker.open(worker.cacheName);
    await cache.put("/", new Response("<html>cached shell</html>"));
    const response = await worker.fireFetch(makeRequest("navigate"));
    expect(await response!.text()).toBe("<html>fresh</html>");
    expect(await cache.match("/")).toBeDefined();
  });

  it("non-navigations still go cache-first", async () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response("net")));
    const worker = await loadWorker({ fetchImpl: fetchSpy as unknown as typeof fetch });
    const cache = await worker.open(worker.cacheName);
    await cache.put("/assets/app-abc.js", new Response("cached"));
    const response = await worker.fireFetch(new Request("https://app.test/assets/app-abc.js", { mode: "cors" }));
    expect(await response!.text()).toBe("cached");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("SW-01 / v4: navigation caches only a genuine app-shell page", () => {
  /** Lets the SW's floating cache.put promise settle before the assertions. */
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  afterEach(() => {
    vi.useRealTimers();
  });

  it("a 200 with a non-HTML body (captive portal stub) is shown but never cached", async () => {
    const worker = await loadWorker({
      fetchImpl: vi.fn(() =>
        Promise.resolve(new Response("captive portal stub", { headers: { "Content-Type": "text/plain" } })),
      ) as unknown as typeof fetch,
    });
    const cache = await worker.open(worker.cacheName);
    await cache.put("/", new Response("<html>cached shell</html>"));

    const response = await worker.fireFetch(makeRequest("navigate"));
    await flush();

    // The user still sees what the network answered...
    expect(response).toBeDefined();
    expect(await response!.text()).toBe("captive portal stub");
    // ...but the cached shell is untouched — it keeps serving offline.
    const cachedShell = await cache.match("/");
    expect(await cachedShell!.text()).toBe("<html>cached shell</html>");
  });

  it("an error-status navigation response is never cached either", async () => {
    const worker = await loadWorker({
      fetchImpl: vi.fn(() => Promise.resolve(new Response("<html>hosting error</html>", { status: 500 }))) as unknown as typeof fetch,
    });
    const cache = await worker.open(worker.cacheName);
    await cache.put("/", new Response("<html>cached shell</html>"));

    const response = await worker.fireFetch(makeRequest("navigate"));
    await flush();

    expect(response!.status).toBe(500);
    const cachedShell = await cache.match("/");
    expect(await cachedShell!.text()).toBe("<html>cached shell</html>");
  });

  it("a 200 text/html navigation refreshes the cached shell", async () => {
    const worker = await loadWorker({
      fetchImpl: vi.fn(() =>
        Promise.resolve(new Response("<html>fresh shell</html>", { headers: { "Content-Type": "text/html; charset=utf-8" } })),
      ) as unknown as typeof fetch,
    });
    const cache = await worker.open(worker.cacheName);
    await cache.put("/", new Response("<html>cached shell</html>"));

    const response = await worker.fireFetch(makeRequest("navigate"));
    await flush();

    expect(await response!.text()).toBe("<html>fresh shell</html>");
    const cachedShell = await cache.match("/");
    expect(await cachedShell!.text()).toBe("<html>fresh shell</html>");
  });
});
