import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  getEnv: (name: string) =>
    ({ SHIPROCKET_EMAIL: "api@example.com", SHIPROCKET_PASSWORD: "wrong" })[name],
  isSupabaseConfigured: () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { getShiprocketToken, resetShiprocketLoginStateForTests } from "@/lib/shiprocket";

const fetchMock = vi.fn();

beforeEach(() => {
  resetShiprocketLoginStateForTests();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const reject = () =>
  new Response(JSON.stringify({ message: "Invalid email and password combination" }), {
    status: 400,
  });

describe("Shiprocket login cool-down", () => {
  it("does not hit Shiprocket again after a rejected login", async () => {
    fetchMock.mockResolvedValue(reject());
    await expect(getShiprocketToken()).rejects.toThrow("Invalid email and password combination");
    for (let i = 0; i < 5; i++) {
      await expect(getShiprocketToken()).rejects.toThrow(/not retrying for \d+ min/);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("tries again once the cool-down has passed", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(reject());
    await expect(getShiprocketToken()).rejects.toThrow();
    vi.advanceTimersByTime(16 * 60 * 1000);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ token: "t1" }), { status: 200 }));
    await expect(getShiprocketToken()).resolves.toBe("t1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not start a cool-down for network errors", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(getShiprocketToken()).rejects.toThrow("Could not reach Shiprocket");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ token: "t2" }), { status: 200 }));
    await expect(getShiprocketToken()).resolves.toBe("t2");
  });
});
