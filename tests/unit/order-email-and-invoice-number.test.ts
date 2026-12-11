import { describe, expect, it } from "vitest";
import { buildOrderConfirmationEmail } from "@/lib/email/order-confirmation";
import { invoiceNumberFor } from "@/lib/invoice/order-invoice";

describe("buildOrderConfirmationEmail", () => {
  const email = buildOrderConfirmationEmail({
    orderNumber: "JJ-ABC123",
    customerName: "Asha <b>Jain</b>",
    items: [
      { name: "Bhujia · 250 GM", qty: 2, unitPricePaise: 12500 },
      { name: "Gajak <script>", qty: 1, unitPricePaise: 30000 },
    ],
    subtotalPaise: 55000,
    shippingPaise: 7900,
    discountPaise: 5500,
    totalPaise: 57400,
    paymentMethod: "razorpay",
    address: { name: "Asha", line1: "12 Main Rd", city: "Kota", state: "Rajasthan", pincode: "324005" },
    siteUrl: "https://www.jaijinendrasweets.com/",
  });

  it("lists items, totals and links", () => {
    expect(email.subject).toBe("Order confirmed: JJ-ABC123 | Jai Jinendra");
    expect(email.html).toContain("JJ-ABC123");
    expect(email.html).toContain("Bhujia · 250 GM");
    expect(email.html).toContain("₹574");
    expect(email.html).toContain("&minus;₹55");
    expect(email.html).toContain("₹79");
    expect(email.html).toContain("Kota, Rajasthan - 324005");
    expect(email.html).toContain("https://www.jaijinendrasweets.com/account/orders");
    expect(email.text).toContain("Total paid: ₹574");
  });

  it("escapes customer-controlled text", () => {
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<b>Jain</b>");
    expect(email.html).toContain("Namaste Asha,");
  });
});

describe("cash on delivery email", () => {
  const cod = buildOrderConfirmationEmail({
    orderNumber: "JJ-COD-1",
    items: [{ name: "Gajak", qty: 1, unitPricePaise: 30000 }],
    shippingPaise: 7900,
    totalPaise: 37900,
    paymentMethod: "cod",
    siteUrl: "https://www.jaijinendrasweets.com",
  });
  it("asks for cash on delivery instead of confirming a payment", () => {
    expect(cod.html).toContain("To pay on delivery");
    expect(cod.html).toContain("Cash on delivery");
    expect(cod.html).not.toContain("received your payment");
    expect(cod.text).toContain("To pay on delivery: ₹379");
  });
});

describe("invoiceNumberFor", () => {
  it("uses the JJW number when assigned, else the legacy format", () => {
    expect(invoiceNumberFor({ order_number: "JJ-1", invoice_number: "JJW-1226-00042" })).toBe("JJW-1226-00042");
    expect(invoiceNumberFor({ order_number: "JJ-1", invoice_number: null })).toBe("INV-JJ-1");
    expect(invoiceNumberFor({ order_number: "JJ-1" })).toBe("INV-JJ-1");
  });
});
