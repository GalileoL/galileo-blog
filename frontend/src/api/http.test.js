import { beforeEach, describe, expect, it, vi } from "vitest";
import { CanceledError } from "axios";
import { http } from "./http.js";
import { setAuthTokenProvider } from "../auth/tokenProvider.js";
import { mockNetwork } from "../test/utils.jsx";

const fast = { _retryDelayBase: 1 };

// a request that stays open until released, and honours abort
function hangingNetwork() {
  const pending = [];
  http.defaults.adapter = vi.fn(
    (config) =>
      new Promise((resolve, reject) => {
        config.signal?.addEventListener("abort", () =>
          reject(new CanceledError("aborted", config))
        );
        pending.push(() =>
          resolve({ status: 200, data: "ok", headers: {}, config })
        );
      })
  );
  return pending;
}

beforeEach(() => setAuthTokenProvider(null));

describe("retry", () => {
  it("returns the body and retries a failing GET twice", async () => {
    let n = 0;
    const adapter = mockNetwork(() =>
      ++n < 3 ? [500, {}] : [200, { ok: true }]
    );
    await expect(http.get("/a", fast)).resolves.toEqual({ ok: true });
    expect(adapter).toHaveBeenCalledTimes(3);
  });

  it.each(["post", "patch", "delete"])("never retries %s", async (method) => {
    const adapter = mockNetwork(() => [500, { message: "boom" }]);
    await expect(
      http.request({ method, url: "/a", ...fast })
    ).rejects.toMatchObject({ status: 500, message: "boom" });
    expect(adapter).toHaveBeenCalledTimes(1);
  });
});

describe("auth", () => {
  it("refreshes the token once after a 401", async () => {
    const getToken = vi.fn(async ({ skipCache }) =>
      skipCache ? "fresh" : "stale"
    );
    setAuthTokenProvider(getToken);
    const adapter = mockNetwork((c) =>
      c.headers.Authorization === "Bearer fresh" ? [200, "ok"] : [401, {}]
    );
    await expect(http.post("/a", {}, { _withAuth: true })).resolves.toBe("ok");
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(getToken).toHaveBeenCalledWith({ skipCache: true });
  });

  describe("when the account changes before a retry", () => {
    const jwt = (sub) => `h.${btoa(JSON.stringify({ sub }))}.s`;
    it.each([
      ["a write after a 401", "post", 401, jwt("user_a")],
      ["a write sent while signed out", "post", 401, null],
      ["a GET after a 500", "get", 500, jwt("user_a")],
    ])("does not resend %s", async (_, method, status, firstToken) => {
      let token = firstToken;
      setAuthTokenProvider(async () => token);
      const adapter = mockNetwork(() => {
        token = jwt("user_b");
        return [status, {}];
      });
      await expect(
        http.request({ method, url: "/a", _withAuth: true, ...fast })
      ).rejects.toMatchObject({ message: "The signed-in account has changed" });
      expect(adapter).toHaveBeenCalledTimes(1);
    });
  });

  it("does not loop when the fresh token is rejected too", async () => {
    setAuthTokenProvider(async () => "t");
    const adapter = mockNetwork(() => [401, {}]);
    await expect(http.get("/a", { _withAuth: true })).rejects.toMatchObject({
      status: 401,
    });
    expect(adapter).toHaveBeenCalledTimes(2);
  });

  it("sends no Authorization header without a token", async () => {
    const adapter = mockNetwork(() => [200, "ok"]);
    await http.get("/a", { _withAuth: true });
    expect(adapter.mock.calls[0][0].headers.Authorization).toBeUndefined();
  });
});

describe("dedupe", () => {
  it("keeps tracking the newest GET after an older one is aborted", async () => {
    const pending = hangingNetwork();
    const first = http.get("/d").catch((e) => e);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const second = http.get("/d").catch((e) => e);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(await first).toBeInstanceOf(CanceledError);

    // the third must still be able to cancel the second
    const third = http.get("/d");
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    expect(await second).toBeInstanceOf(CanceledError);
    pending[2]();
    await expect(third).resolves.toBe("ok");
  });

  it("does not dedupe POSTs", async () => {
    const pending = hangingNetwork();
    const both = Promise.all([http.post("/d", {}), http.post("/d", {})]);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending.forEach((release) => release());
    await expect(both).resolves.toEqual(["ok", "ok"]);
  });

  it("honours a caller supplied signal", async () => {
    const pending = hangingNetwork();
    const controller = new AbortController();
    const request = http.get("/s", { signal: controller.signal });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    controller.abort();
    await expect(request).rejects.toBeInstanceOf(CanceledError);
  });
});
