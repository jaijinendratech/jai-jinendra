"use client";

import { Download, FileText } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  fieldClassName,
  labelClassName,
  primaryBtnClassName,
  secondaryBtnClassName,
} from "@/components/admin/styles";

type Props = {
  from: string;
  to: string;
  /** Today in India time (YYYY-MM-DD), from the server so presets match the data. */
  today: string;
  products: { id: string; name: string }[];
};

function shift(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

function presets(today: string) {
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = shift(monthStart, -1);
  const lastMonthStart = `${lastMonthEnd.slice(0, 8)}01`;
  return [
    { label: "Today", from: today, to: today },
    { label: "7 days", from: shift(today, -6), to: today },
    { label: "30 days", from: shift(today, -29), to: today },
    { label: "This month", from: monthStart, to: today },
    { label: "Last month", from: lastMonthStart, to: lastMonthEnd },
    { label: "90 days", from: shift(today, -89), to: today },
  ];
}

/**
 * Report period picker (drives the stat cards through `?from&to`) and the
 * two PDF downloads: order summary and item-wise sales.
 */
export function OrdersReportPanel({ from, to, today, products }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const [product, setProduct] = useState("all");
  const ranges = useMemo(() => presets(today), [today]);

  function go(nextFrom: string, nextTo: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("from", nextFrom);
    params.set("to", nextTo);
    params.delete("page");
    setStart(nextFrom);
    setEnd(nextTo);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const dirty = start !== from || end !== to;
  const invalid = !start || !end || start > end;
  const range = `from=${from}&to=${to}`;
  const itemHref = `/api/admin/reports/items?${range}&product=${encodeURIComponent(product)}`;

  return (
    <div className="space-y-4 rounded-xl border border-outline-variant/25 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className={`${labelClassName()} min-w-36`}>
          From
          <input
            type="date"
            value={start}
            max={today}
            onChange={(e) => setStart(e.target.value)}
            className={fieldClassName()}
          />
        </label>
        <label className={`${labelClassName()} min-w-36`}>
          To
          <input
            type="date"
            value={end}
            max={today}
            onChange={(e) => setEnd(e.target.value)}
            className={fieldClassName()}
          />
        </label>
        <button
          type="button"
          disabled={!dirty || invalid}
          onClick={() => go(start, end)}
          className={`${primaryBtnClassName()} disabled:opacity-50`}
        >
          Apply
        </button>
        <div className="flex flex-wrap gap-1.5">
          {ranges.map((r) => {
            const active = r.from === from && r.to === to;
            return (
              <button
                key={r.label}
                type="button"
                onClick={() => go(r.from, r.to)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  active
                    ? "border-primary bg-primary text-white"
                    : "border-outline-variant/40 text-on-surface-variant hover:bg-surface-container-low"
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>
      {invalid ? (
        <p className="text-xs font-semibold text-error">The start date must be on or before the end date.</p>
      ) : null}

      <div className="grid gap-3 border-t border-outline-variant/20 pt-4 lg:grid-cols-[auto_minmax(0,1fr)]">
        <a
          href={`/api/admin/reports/orders?${range}`}
          download
          className={`${secondaryBtnClassName()} inline-flex items-center justify-center gap-2`}
        >
          <FileText className="h-4 w-4" aria-hidden />
          Order summary PDF
        </a>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            className={`${fieldClassName()} mt-0! min-w-0 sm:max-w-sm`}
            aria-label="Item for the item-wise sales report"
          >
            <option value="all">All items (ranked)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <a
            href={itemHref}
            download
            className={`${primaryBtnClassName()} inline-flex items-center justify-center gap-2 whitespace-nowrap`}
          >
            <Download className="h-4 w-4" aria-hidden />
            Item-wise sales PDF
          </a>
        </div>
      </div>
      <p className="text-xs text-on-surface-variant">
        Reports and the cards below cover the selected period in India time. Net sales count paid and cash-on-delivery
        orders that were not cancelled.
      </p>
    </div>
  );
}
