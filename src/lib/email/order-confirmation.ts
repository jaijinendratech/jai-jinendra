/**
 * Branded "order confirmed" email for the customer. Pure string building so it
 * can be unit tested; sending lives in `resend.ts`. Table layout + inline
 * styles because email clients ignore stylesheets.
 */

export type OrderEmailItem = {
  name: string;
  qty: number;
  unitPricePaise: number;
};

export type OrderEmailAddress = {
  name?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  phone?: string | null;
};

export type OrderConfirmationEmailInput = {
  orderNumber: string;
  customerName?: string | null;
  items: OrderEmailItem[];
  subtotalPaise?: number | null;
  shippingPaise?: number | null;
  discountPaise?: number | null;
  prepaidDiscountPaise?: number | null;
  /** Cash-on-delivery handling fee (₹40); hidden when 0. */
  codFeePaise?: number | null;
  totalPaise: number;
  paymentMethod: string;
  address?: OrderEmailAddress | null;
  siteUrl: string;
};

const BRAND_RED = "#B50A20";
const INK = "#1f1b19";
const BODY = "#4a4543";
const MUTED = "#7a7370";

export function escapeEmailHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatEmailRupees(paise: number) {
  const rupees = Math.round(paise) / 100;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function isCod(method: string) {
  return method.toLowerCase() === "cod";
}

function paymentLabel(method: string) {
  const m = method.toLowerCase();
  if (m === "razorpay") return "Paid online (Razorpay)";
  if (m === "cod") return "Cash on delivery";
  return method.toUpperCase();
}

function totalRow(label: string, value: string, opts: { strong?: boolean; color?: string } = {}) {
  const weight = opts.strong ? "700" : "400";
  const size = opts.strong ? "16px" : "14px";
  const color = opts.color ?? (opts.strong ? INK : BODY);
  return `<tr>
<td style="padding:4px 0;font-size:${size};line-height:22px;color:${color};font-weight:${weight};">${label}</td>
<td align="right" style="padding:4px 0;font-size:${size};line-height:22px;color:${color};font-weight:${weight};white-space:nowrap;">${value}</td>
</tr>`;
}

export function buildOrderConfirmationEmail(input: OrderConfirmationEmailInput) {
  const esc = escapeEmailHtml;
  const site = input.siteUrl.replace(/\/$/, "");
  const firstName = input.customerName?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Namaste ${esc(firstName)},` : "Namaste,";
  const orderNo = esc(input.orderNumber);

  const itemRows = input.items
    .map(
      (item) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid #f1ebe8;font-size:14px;line-height:20px;color:${INK};">${esc(item.name)}<br><span style="font-size:12px;color:${MUTED};">Qty ${item.qty} &times; ${formatEmailRupees(item.unitPricePaise)}</span></td>
<td align="right" valign="top" style="padding:10px 0;border-bottom:1px solid #f1ebe8;font-size:14px;line-height:20px;color:${INK};white-space:nowrap;">${formatEmailRupees(item.qty * item.unitPricePaise)}</td>
</tr>`,
    )
    .join("");

  const subtotal =
    input.subtotalPaise ?? input.items.reduce((s, i) => s + i.qty * i.unitPricePaise, 0);
  const totals = [
    totalRow("Subtotal", formatEmailRupees(subtotal)),
    input.discountPaise && input.discountPaise > 0
      ? totalRow("Coupon discount", `&minus;${formatEmailRupees(input.discountPaise)}`, { color: "#1b7a3d" })
      : "",
    input.prepaidDiscountPaise && input.prepaidDiscountPaise > 0
      ? totalRow("Prepaid discount", `&minus;${formatEmailRupees(input.prepaidDiscountPaise)}`, { color: "#1b7a3d" })
      : "",
    totalRow(
      "Shipping",
      input.shippingPaise && input.shippingPaise > 0 ? formatEmailRupees(input.shippingPaise) : "Free",
    ),
    input.codFeePaise && input.codFeePaise > 0
      ? totalRow("COD handling fee", formatEmailRupees(input.codFeePaise))
      : "",
    `<tr><td colspan="2" style="padding:6px 0 0;"><div style="border-top:1px solid #eee7e3;font-size:0;line-height:0;">&nbsp;</div></td></tr>`,
    totalRow(
      isCod(input.paymentMethod) ? "To pay on delivery" : "Total paid",
      formatEmailRupees(input.totalPaise),
      { strong: true },
    ),
  ].join("");

  const a = input.address;
  const addressLines = a
    ? [
        a.name,
        a.line1,
        a.line2,
        [a.city, a.state].filter(Boolean).join(", ") + (a.pincode ? ` - ${a.pincode}` : ""),
        a.phone ? `Phone: ${a.phone}` : null,
      ]
        .map((l) => l?.trim())
        .filter(Boolean)
        .map((l) => esc(l as string))
        .join("<br>")
    : "";

  const addressBlock = addressLines
    ? `<tr><td style="padding:20px 32px 0;">
<div style="font-size:12px;line-height:18px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${MUTED};padding-bottom:6px;">Delivering to</div>
<div style="font-size:14px;line-height:21px;color:${BODY};">${addressLines}</div>
</td></tr>`
    : "";

  const subject = `Order confirmed: ${input.orderNumber} | Jai Jinendra`;
  const preheader = `Thank you! Your order ${input.orderNumber} for ${formatEmailRupees(input.totalPaise)} is confirmed and being prepared.`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#FEF7F5;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FEF7F5;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e9e1dd;border-radius:16px;overflow:hidden;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
<tr><td style="background:${BRAND_RED};height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td align="center" style="padding:28px 32px 4px;">
<img src="${site}/brand/logo-namkeens.png" alt="Jai Jinendra" width="150" height="75" style="display:block;width:150px;height:auto;border:0;outline:none;text-decoration:none;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:30px;font-weight:700;color:${BRAND_RED};text-align:center;white-space:nowrap;">
</td></tr>
<tr><td style="padding:16px 32px 4px;text-align:center;">
<h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:32px;font-weight:700;color:${BRAND_RED};">Your order is confirmed</h1>
</td></tr>
<tr><td style="padding:10px 32px 0;text-align:center;font-size:15px;line-height:24px;color:${BODY};">
${greeting} thank you for shopping with Jai Jinendra! ${
    isCod(input.paymentMethod)
      ? `Your cash-on-delivery order is confirmed and our kitchen is preparing it fresh. Please keep <strong>${formatEmailRupees(input.totalPaise)}</strong> ready when it arrives.`
      : "We have received your payment and our kitchen is preparing your order fresh."
  }
</td></tr>
<tr><td align="center" style="padding:20px 32px 4px;">
<table role="presentation" cellpadding="0" cellspacing="0" style="background:#faf2ee;border:1px dashed #EF6113;border-radius:12px;">
<tr><td style="padding:12px 24px;text-align:center;">
<div style="font-size:11px;line-height:16px;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">Order number</div>
<div style="font-family:'Courier New',Courier,monospace;font-size:20px;line-height:28px;font-weight:700;color:${INK};">${orderNo}</div>
</td></tr>
</table>
</td></tr>
<tr><td style="padding:20px 32px 0;">
<div style="font-size:12px;line-height:18px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${MUTED};padding-bottom:4px;">Order summary</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${totals}</table>
<div style="font-size:12px;line-height:18px;color:${MUTED};padding-top:4px;">Payment: ${esc(paymentLabel(input.paymentMethod))}</div>
</td></tr>
${addressBlock}
<tr><td align="center" style="padding:26px 32px 4px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="background:${BRAND_RED};border-radius:999px;">
<a href="${site}/account/orders" style="display:inline-block;padding:12px 26px;font-size:14px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;">View your order</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:10px 32px 0;text-align:center;font-size:13px;line-height:20px;color:${MUTED};">
You can <a href="${site}/track-order" style="color:${BRAND_RED};">track your order</a> any time, and download your invoice from your account once it is ready.
</td></tr>
<tr><td style="padding:24px 32px 0;"><div style="border-top:1px solid #eee7e3;font-size:0;line-height:0;">&nbsp;</div></td></tr>
<tr><td style="padding:16px 32px 24px;text-align:center;font-size:12px;line-height:19px;color:${MUTED};">
Questions about your order? Just reply to this email or reach us on <a href="${site}/contact" style="color:${MUTED};">our contact page</a>.
</td></tr>
<tr><td align="center" style="background:#faf2ee;padding:18px 32px;font-size:12px;line-height:18px;color:${MUTED};">
<strong style="color:${BRAND_RED};">Jai Jinendra Namkeens</strong><br>
Heritage Rajasthani namkeens, mithai &amp; gifts<br>
<a href="${site}" style="color:${MUTED};">${esc(site.replace(/^https?:\/\//, ""))}</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    `${greeting.replace(/,$/, "")}, thank you for shopping with Jai Jinendra!`,
    `Your order ${input.orderNumber} is confirmed.`,
    "",
    ...input.items.map(
      (i) => `- ${i.name} x ${i.qty}: ${formatEmailRupees(i.qty * i.unitPricePaise)}`,
    ),
    "",
    `${isCod(input.paymentMethod) ? "To pay on delivery" : "Total paid"}: ${formatEmailRupees(input.totalPaise)}`,
    "",
    `View your order: ${site}/account/orders`,
    `Track your order: ${site}/track-order`,
  ].join("\n");

  return { subject, html, text };
}
