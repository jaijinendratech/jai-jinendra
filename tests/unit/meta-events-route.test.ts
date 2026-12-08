import { afterEach, describe, expect, it, vi } from "vitest";

const queueMetaEvent = vi.fn();

async function loadRoute(configured: boolean) {
  vi.resetModules();
  queueMetaEvent.mockReset();
  vi.doMock("@/lib/meta/capi", () => ({
    isMetaCapiConfigured: () => configured,
    queueMetaEvent,
    readMetaBrowserContext: async () => ({ ip: "1.2.3.4" }),
  }));
  vi.doMock("@/lib/auth", () => ({ getSessionUser: async () => null }));
  vi.doMock("@/lib/rate-limit", () => ({
    clientIp: () => "1.2.3.4",
    rateLimit: async () => ({ success: true }),
  }));
  return import("@/app/api/meta/events/route");
}

function post(body: unknown) {
  return new Request("http://localhost/api/meta/events", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.doUnmock("@/lib/meta/capi");
  vi.doUnmock("@/lib/auth");
  vi.doUnmock("@/lib/rate-limit");
});

describe("POST /api/meta/events", () => {
  it("is a no-op when CAPI is not configured", async () => {
    const { POST } = await loadRoute(false);
    const res = await POST(post({ eventName: "AddToCart", eventId: "evt_12345678" }));
    expect(res.status).toBe(204);
    expect(queueMetaEvent).not.toHaveBeenCalled();
  });

  it("queues a valid mirrored event", async () => {
    const { POST } = await loadRoute(true);
    const res = await POST(
      post({
        eventName: "AddToCart",
        eventId: "evt_12345678",
        customData: { currency: "INR", value: 99 },
      }),
    );
    expect(res.status).toBe(204);
    expect(queueMetaEvent).toHaveBeenCalledOnce();
  });

  it("rejects Purchase from the browser", async () => {
    const { POST } = await loadRoute(true);
    const res = await POST(post({ eventName: "Purchase", eventId: "evt_12345678" }));
    expect(res.status).toBe(400);
    expect(queueMetaEvent).not.toHaveBeenCalled();
  });

  it("rejects unknown custom data keys", async () => {
    const { POST } = await loadRoute(true);
    const res = await POST(
      post({ eventName: "Lead", eventId: "evt_12345678", customData: { email: "a@b.c" } }),
    );
    expect(res.status).toBe(400);
  });
});
