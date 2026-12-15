"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Search, Trash2 } from "lucide-react";
import { fieldClassName } from "@/components/admin/ui";

export type FestiveProductOption = {
  id: string;
  name: string;
  category: string;
  image: string | null;
};

/**
 * Ordered product picker shown as a table (order, image, name, category,
 * actions). Submits the chosen ids as JSON in a hidden field.
 */
export function FestiveProductPicker({
  options,
  selected,
  onChange,
  max,
  fallbackTag,
}: {
  options: FestiveProductOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  max: number;
  /** Tag whose products show when none are picked. */
  fallbackTag: string;
}) {
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const chosen = selected
    .map((id) => byId.get(id))
    .filter((o): o is FestiveProductOption => Boolean(o));
  const full = chosen.length >= max;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return options
      .filter((o) => !selected.includes(o.id) && o.name.toLowerCase().includes(q))
      .slice(0, 8);
  }, [options, selected, query]);

  function move(index: number, dir: -1 | 1) {
    const next = [...selected];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  return (
    <div className="space-y-3">
      <input
        type="hidden"
        name="festiveProductIds"
        value={JSON.stringify(selected)}
      />

      {full ? (
        <p className="text-xs text-on-surface-variant">
          Maximum of {max} products shown. Remove one to add another.
        </p>
      ) : (
        <div className="relative max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-on-surface-variant"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products by name to add…"
            aria-label="Search products to add"
            className={`${fieldClassName()} pl-9`}
          />
          {matches.length > 0 ? (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-outline-variant/40 bg-white shadow-lg">
              {matches.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange([...selected, m.id]);
                      setQuery("");
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-container-low"
                  >
                    <Plus className="h-4 w-4 text-primary" />
                    <span className="flex-1 truncate">{m.name}</span>
                    <span className="text-xs text-on-surface-variant">
                      {m.category}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-outline-variant/25">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="bg-surface-container-low text-left text-xs font-semibold text-on-surface-variant">
            <tr>
              <th className="w-16 px-3 py-2">Order</th>
              <th className="w-14 px-1 py-2">
                <span className="sr-only">Image</span>
              </th>
              <th className="px-3 py-2">Product name</th>
              <th className="px-3 py-2">Category</th>
              <th className="w-28 px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {chosen.map((p, i) => (
              <tr key={p.id} className="border-t border-outline-variant/15">
                <td className="px-3 py-2">
                  <span className="inline-flex h-7 w-9 items-center justify-center rounded-md border border-outline-variant/40 text-xs font-semibold">
                    {i + 1}
                  </span>
                </td>
                <td className="px-1 py-2">
                  {p.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.image}
                      alt=""
                      className="h-9 w-9 rounded-md object-cover"
                    />
                  ) : (
                    <span className="block h-9 w-9 rounded-md bg-surface-container-low" />
                  )}
                </td>
                <td className="px-3 py-2 font-semibold">{p.name}</td>
                <td className="px-3 py-2">
                  <span className="rounded-md bg-primary/8 px-2 py-0.5 text-xs font-medium text-primary">
                    {p.category}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      aria-label={`Move ${p.name} up`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      className="rounded p-1 hover:bg-surface-container-low disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${p.name} down`}
                      disabled={i === chosen.length - 1}
                      onClick={() => move(i, 1)}
                      className="rounded p-1 hover:bg-surface-container-low disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${p.name}`}
                      onClick={() => onChange(selected.filter((id) => id !== p.id))}
                      className="rounded p-1 text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {chosen.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-3 py-5 text-center text-xs text-on-surface-variant"
                >
                  No products picked yet. Search above to add one.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-on-surface-variant">
        If no products are picked, the first {max} products tagged &ldquo;
        {fallbackTag || "Navratri"}&rdquo; are shown automatically (then
        &ldquo;Seasonal&rdquo;).
      </p>
    </div>
  );
}
