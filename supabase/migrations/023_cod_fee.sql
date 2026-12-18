-- Flat cash-on-delivery handling fee (₹40 = 4000 paise), stored per order so the
-- breakdown (subtotal - discounts + shipping + cod fee = total) stays auditable.
-- 0 for online (Razorpay) orders and for every order placed before this column.
--
-- Apply before deploying the app version that places COD orders with a fee:
-- the order insert writes cod_fee_paise for COD orders only.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS cod_fee_paise INT NOT NULL DEFAULT 0
  CHECK (cod_fee_paise >= 0);
