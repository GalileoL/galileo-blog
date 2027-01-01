import { describe, expect, it, vi } from "vitest";
import { getAuthToken, setAuthTokenProvider } from "./tokenProvider.js";

const provider = () =>
  vi.fn(async ({ skipCache }) => (skipCache ? "fresh" : "cached"));

describe("getAuthToken", () => {
  it("passes force through as skipCache", async () => {
    const getToken = provider();
    setAuthTokenProvider(getToken);
    await expect(getAuthToken({ force: true })).resolves.toBe("fresh");
    expect(getToken).toHaveBeenCalledWith({ skipCache: true });
  });

  it("does not satisfy a forced call with a cached one in flight", async () => {
    setAuthTokenProvider(provider());
    await expect(
      Promise.all([getAuthToken(), getAuthToken({ force: true })])
    ).resolves.toEqual(["cached", "fresh"]);
  });

  it("shares concurrent calls", async () => {
    const getToken = provider();
    setAuthTokenProvider(getToken);
    await Promise.all([getAuthToken(), getAuthToken()]);
    expect(getToken).toHaveBeenCalledTimes(1);
  });
});
