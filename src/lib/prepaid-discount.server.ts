import { isSupabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_PREPAID_DISCOUNT_RULE,
  parsePrepaidDiscountRule,
  type PrepaidDiscountRule,
} from "@/lib/prepaid-discount";

/**
 * Current prepaid discount. Uncached for the same reason as the shipping
 * rule: checkout and order creation must agree, and an admin edit applies at
 * once. Only read on dynamic routes (checkout, order create, admin).
 */
export async function getPrepaidDiscountRule(): Promise<PrepaidDiscountRule> {
  if (!isSupabaseConfigured()) return DEFAULT_PREPAID_DISCOUNT_RULE;
  try {
    const { data } = await createAdminClient()
      .from("content_blocks")
      .select("content")
      .eq("page_key", "store")
      .eq("section_key", "prepaid_discount")
      .maybeSingle();
    return parsePrepaidDiscountRule(data?.content);
  } catch {
    return DEFAULT_PREPAID_DISCOUNT_RULE;
  }
}
