import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin order server actions against a fake Supabase client: no network,
 * no Razorpay. Verifies they return readable results instead of throwing.
 */

type OrderRow = {
  id: string;
  order_number: string;
  status: string;
  payment_method: string;
  payment_status: string;
  razorpay_payment_id: string | null;
};

const state = vi.hoisted(() => ({
  orders: new Map<string, Record<string, unknown>>(),
  updates: [] as Array<Record<string, unknown>>,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcError: null as { message: string } | null,
  updateError: null as { message: string } | null,
}));

const refundMock = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdmin: vi.fn(async () => ({ id: "admin" })) }));
vi.mock("@/lib/env", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/lib/payments/razorpay", () => ({ refundRazorpayPayment: refundMock }));

vi.mock("@/lib/supabase/admin", () => {
  function fromOrders() {
    let patch: Record<string, unknown> | null = null;
    let id = "";
    const builder = {
      select() {
        return builder;
      },
      update(values: Record<string, unknown>) {
        patch = values;
        return builder;
      },
      eq(_col: string, value: string) {
        id = value;
        return builder;
      },
      async maybeSingle() {
        return { data: state.orders.get(id) ?? null, error: null };
      },
      then(resolve: (v: unknown) => void, reject: (e: unknown) => void) {
        // Awaiting an update (optionally followed by .select("id")).
        const run = async () => {
          if (state.updateError) return { data: null, error: state.updateError };
          const row = state.orders.get(id);
          if (!row || !patch) return { data: [], error: null };
          state.updates.push({ id, ...patch });
          Object.assign(row, patch);
          return { data: [{ id }], error: null };
        };
        return run().then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    createAdminClient: () => ({
      from: (table: string) => {
        if (table !== "orders") throw new Error(`unexpected table ${table}`);
        return fromOrders();
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        state.rpcCalls.push({ fn, args });
        if (state.rpcError) return { data: null, error: state.rpcError };
        const row = state.orders.get(String(args.p_order_id));
        if (!row) return { data: null, error: { message: "Order not found" } };
        if (fn === "admin_cancel_order") row.status = "cancelled";
        if (fn === "admin_delete_order") state.orders.delete(String(args.p_order_id));
        return { data: null, error: null };
      },
    }),
  };
});

const {
  updateOrderStatusAction,
  updateOrderPaymentStatusAction,
  deleteOrderAction,
} = await import("@/lib/admin/actions");

function seed(row: Partial<OrderRow> = {}) {
  const order: OrderRow = {
    id: "o1",
    order_number: "JJ-TEST-1",
    status: "confirmed",
    payment_method: "razorpay",
    payment_status: "paid",
    razorpay_payment_id: "pay_1",
    ...row,
  };
  state.orders.set(order.id, order);
  return order;
}

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  state.orders.clear();
  state.updates.length = 0;
  state.rpcCalls.length = 0;
  state.rpcError = null;
  state.updateError = null;
  refundMock.mockReset();
  refundMock.mockResolvedValue({ refundId: "rfnd_1", alreadyRefunded: false });
});

describe("updateOrderStatusAction: cancel", () => {
  it("refunds a paid Razorpay order, records it, then cancels", async () => {
    const order = seed();
    const result = await updateOrderStatusAction(
      form({ orderId: "o1", status: "cancelled" }),
    );
    expect(result.ok).toBe(true);
    expect(refundMock).toHaveBeenCalledWith({
      paymentId: "pay_1",
      orderNumber: "JJ-TEST-1",
    });
    expect(state.updates[0]).toMatchObject({ payment_status: "refunded" });
    expect(state.rpcCalls).toEqual([
      { fn: "admin_cancel_order", args: { p_order_id: "o1" } },
    ]);
    expect(order.status).toBe("cancelled");
  });

  it("cancels an already-refunded order without calling Razorpay", async () => {
    const order = seed({ payment_status: "refunded" });
    const result = await updateOrderStatusAction(
      form({ orderId: "o1", status: "cancelled" }),
    );
    expect(result).toEqual({ ok: true });
    expect(refundMock).not.toHaveBeenCalled();
    expect(order.status).toBe("cancelled");
  });

  it("returns the Razorpay error and leaves the order untouched", async () => {
    refundMock.mockRejectedValue(
      new Error("Razorpay refund failed: insufficient balance"),
    );
    const order = seed();
    const result = await updateOrderStatusAction(
      form({ orderId: "o1", status: "cancelled" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/insufficient balance/);
      expect(result.error).toMatch(/not cancelled/);
    }
    expect(state.rpcCalls).toHaveLength(0);
    expect(order.status).toBe("confirmed");
    expect(order.payment_status).toBe("paid");
  });

  it("tells the admin a retry is safe when the cancel RPC fails after refunding", async () => {
    state.rpcError = { message: "connection reset" };
    seed();
    const result = await updateOrderStatusAction(
      form({ orderId: "o1", status: "cancelled" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/will not refund twice/);
  });

  it("returns a readable error for a missing order", async () => {
    const result = await updateOrderStatusAction(
      form({ orderId: "nope", status: "cancelled" }),
    );
    expect(result).toEqual({
      ok: false,
      error: "This order no longer exists. Refresh the page.",
    });
  });
});

describe("updateOrderStatusAction: other statuses", () => {
  it("updates the status and reports database errors", async () => {
    const order = seed();
    expect(
      await updateOrderStatusAction(form({ orderId: "o1", status: "dispatched" })),
    ).toEqual({ ok: true });
    expect(order.status).toBe("dispatched");

    state.updateError = { message: "permission denied" };
    const failed = await updateOrderStatusAction(
      form({ orderId: "o1", status: "delivered" }),
    );
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error).toMatch(/permission denied/);
  });

  it("refuses to reopen a cancelled order", async () => {
    seed({ status: "cancelled", payment_status: "refunded" });
    const result = await updateOrderStatusAction(
      form({ orderId: "o1", status: "confirmed" }),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects an invalid status value without throwing", async () => {
    seed();
    const result = await updateOrderStatusAction(
      form({ orderId: "o1", status: "shipped" }),
    );
    expect(result.ok).toBe(false);
  });
});

describe("updateOrderPaymentStatusAction", () => {
  it("blocks a manual Refunded on a paid Razorpay order", async () => {
    const order = seed();
    const result = await updateOrderPaymentStatusAction(
      form({ orderId: "o1", status: "refunded" }),
    );
    expect(result.ok).toBe(false);
    expect(order.payment_status).toBe("paid");
  });

  it("updates other payment statuses", async () => {
    const order = seed({ payment_status: "pending", razorpay_payment_id: null });
    expect(
      await updateOrderPaymentStatusAction(form({ orderId: "o1", status: "paid" })),
    ).toEqual({ ok: true });
    expect(order.payment_status).toBe("paid");
  });
});

describe("deleteOrderAction", () => {
  it.each(["confirmed", "cancelled", "pending_payment", "delivered"])(
    "deletes a %s order",
    async (status) => {
      seed({ status });
      const result = await deleteOrderAction(form({ orderId: "o1" }));
      expect(result.ok).toBe(true);
      expect(state.orders.has("o1")).toBe(false);
    },
  );

  it("refreshes the detail route by its route-group pattern", async () => {
    const { revalidatePath } = await import("next/cache");
    seed();
    await deleteOrderAction(form({ orderId: "o1" }));
    // revalidatePath needs the route group in a pattern; "/admin/orders/[id]" never matches.
    expect(revalidatePath).toHaveBeenCalledWith(
      "/admin/(dashboard)/orders/[id]",
      "page",
    );
  });

  it("returns a readable error when the order is already gone", async () => {
    const result = await deleteOrderAction(form({ orderId: "gone" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/no longer exists/);
  });
});
