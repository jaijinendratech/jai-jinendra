import { createHash } from "crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

async function loadCapi() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
  vi.stubEnv("META_CONVERSIONS_API_TOKEN", "test-token");
  vi.stubEnv("META_TEST_EVENT_CODE", "TEST123");
  return import("@/lib/meta/capi");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sendMetaEvent", () => {
  it("hashes normalised customer data and posts to the pixel endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendMetaEvent } = await loadCapi();

    const ok = await sendMetaEvent({
      eventName: "Purchase",
      eventId: "purchase_abc",
      customData: { currency: "INR", value: 499 },
      customer: {
        email: "  Ravi.Jain@Example.COM ",
        phone: "098765 43210",
        name: "Ravi Kumar Jain",
        city: "New Delhi",
        state: "Delhi",
        pincode: "110 001",
        externalId: "user-1",
      },
      browser: { fbp: "fb.1.1.1", ip: "1.2.3.4", userAgent: "UA" },
    });

    expect(ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/graph\.facebook\.com\/v[\d.]+\/1234567890\/events$/);
    const body = JSON.parse(init.body);
    expect(body.test_event_code).toBe("TEST123");
    expect(body.access_token).toBe("test-token");

    const event = body.data[0];
    expect(event.event_id).toBe("purchase_abc");
    expect(event.action_source).toBe("website");
    const ud = event.user_data;
    expect(ud.em).toEqual([sha("ravi.jain@example.com")]);
    expect(ud.ph).toEqual([sha("919876543210")]);
    expect(ud.fn).toEqual([sha("ravi")]);
    expect(ud.ln).toEqual([sha("jain")]);
    expect(ud.ct).toEqual([sha("newdelhi")]);
    expect(ud.zp).toEqual([sha("110001")]);
    expect(ud.country).toEqual([sha("in")]);
    expect(ud.external_id).toEqual([sha("user-1")]);
    expect(ud.fbp).toBe("fb.1.1.1");
    expect(ud.client_ip_address).toBe("1.2.3.4");
    expect(ud).not.toHaveProperty("fbc");
  });

  it("returns false instead of throwing when Meta rejects the event", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("bad", { status: 400 })),
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { sendMetaEvent } = await loadCapi();
    await expect(
      sendMetaEvent({ eventName: "AddToCart", eventId: "atc_1" }),
    ).resolves.toBe(false);
    warn.mockRestore();
  });

  it("is a no-op without a token", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    vi.stubEnv("META_CONVERSIONS_API_TOKEN", "");
    const { sendMetaEvent } = await import("@/lib/meta/capi");
    await expect(
      sendMetaEvent({ eventName: "ViewContent", eventId: "vc_1" }),
    ).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
