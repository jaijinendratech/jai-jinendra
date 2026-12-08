import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import {
  isMetaCapiConfigured,
  queueMetaEvent,
  readMetaBrowserContext,
} from "@/lib/meta/capi";
import { BROWSER_MIRRORED_EVENTS } from "@/lib/meta/events";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const contentSchema = z.object({
  id: z.string().trim().min(1).max(100),
  quantity: z.number().int().min(1).max(1000),
  item_price: z.number().min(0).max(10_000_000).optional(),
});

const bodySchema = z.object({
  eventName: z.enum(BROWSER_MIRRORED_EVENTS),
  eventId: z.string().trim().min(8).max(120),
  sourceUrl: z.string().url().max(2000).optional(),
  customData: z
    .object({
      currency: z.literal("INR").optional(),
      value: z.number().min(0).max(10_000_000).optional(),
      content_ids: z.array(z.string().trim().max(100)).max(100).optional(),
      content_name: z.string().trim().max(200).optional(),
      content_category: z.string().trim().max(100).optional(),
      content_type: z.enum(["product", "product_group"]).optional(),
      contents: z.array(contentSchema).max(100).optional(),
      num_items: z.number().int().min(0).max(10_000).optional(),
      search_string: z.string().trim().max(200).optional(),
    })
    .strict()
    .default({}),
});

/**
 * Browser → Conversions API mirror for intent events (ViewContent,
 * AddToCart, InitiateCheckout, …). Purchase is not accepted here; it is sent
 * only from the confirmed-order path on the server.
 */
export async function POST(request: Request) {
  if (!isMetaCapiConfigured()) {
    return new NextResponse(null, { status: 204 });
  }

  const limited = await rateLimit({
    key: `meta-events:${clientIp(request)}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!limited.success) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  }
  const { eventName, eventId, sourceUrl, customData } = parsed.data;

  const [browser, user] = await Promise.all([
    readMetaBrowserContext(sourceUrl),
    getSessionUser().catch(() => null),
  ]);

  queueMetaEvent({
    eventName,
    eventId,
    customData,
    browser,
    customer: user
      ? { email: user.email, phone: user.phone, externalId: user.id }
      : undefined,
  });

  return new NextResponse(null, { status: 204 });
}
