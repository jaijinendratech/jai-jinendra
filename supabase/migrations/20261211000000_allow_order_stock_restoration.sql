-- Record the stock deduction and the stock return as distinct inventory events.
CREATE UNIQUE INDEX inventory_logs_order_variant_reason_unique
  ON public.inventory_logs (order_id, variant_id, reason)
  WHERE order_id IS NOT NULL;

DROP INDEX public.inventory_logs_order_variant_unique;
