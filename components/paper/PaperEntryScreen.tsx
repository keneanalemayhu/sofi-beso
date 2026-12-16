/* eslint-disable @typescript-eslint/no-explicit-any */
// @/components/paper/PaperEntryScreen.tsx
//
// Dumping mode: typing in the paper tickets written while the WiFi or the
// system was down. Same menu, same waiters and same prices as the cashier,
// but no printing and no live list: pick the day, then for each ticket tap
// the waiter and the items and press Enter. Submit writes them all on that
// day, so the day's total and each waiter's sales come out right.

"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { CASHIER_USER_ID } from "@/lib/config";
import { apiJson, getBranchInfo, type BranchInfo } from "@/lib/api";
import { money } from "@/lib/money";
import { useMenu } from "@/hooks/useMenu";
import { useWaiters } from "@/hooks/useWaiter";
import { useCalendar } from "@/hooks/useCalendar";
import { useCompletedOrdersByDay } from "@/hooks/useCompletedOrdersByDay";
import {
  usePaperDraft,
  ticketTotal,
  type PaperLine,
  type PaperTicket,
} from "@/hooks/usePaperDraft";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MenuGrid } from "@/components/cashier/MenuGrid";
import type { MenuRow } from "@/types/menu";

/** How far back tickets may be dated (the API allows the same). */
const MAX_DAYS_BACK = 90;

function toDayString(d: Date) {
  const year = d.getFullYear();
  const month = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDay(day: string, delta: number) {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + delta);
  return toDayString(date);
}

/** Midday, so no time zone shift can move it to another date. */
function dayToDate(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

type SubmitResult = {
  day: string;
  created: number;
  duplicates: number;
  total: string;
};

export function PaperEntryScreen({ branchSlug }: { branchSlug: string }) {
  const today = toDayString(new Date());
  const minDay = shiftDay(today, -MAX_DAYS_BACK);

  const draft = usePaperDraft(branchSlug, today);
  const day = draft.day;

  const [branch, setBranch] = useState<BranchInfo | null>(null);
  const [chosenCategory, setChosenCategory] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [waiterId, setWaiterId] = useState<string | null>(null);
  const [lines, setLines] = useState<PaperLine[]>([]);
  // The ticket taken out of the list for editing, and where it was.
  const [editing, setEditing] = useState<{
    index: number;
    original: PaperTicket;
  } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(
    null,
  );

  const searchRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const { formatDateTime } = useCalendar();
  const { waiters, loading: waitersLoading, error: waitersError } =
    useWaiters(branchSlug);
  const {
    categories,
    activeCategory,
    filteredMenu,
    loading: menuLoading,
    error: menuError,
  } = useMenu(search, chosenCategory, branchSlug);
  const existing = useCompletedOrdersByDay(day, false, branchSlug);

  const notify = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToast({ msg, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => setToast(null),
      tone === "err" ? 6000 : 3500,
    );
  }, []);

  useEffect(() => {
    let active = true;
    getBranchInfo(branchSlug)
      .then((b) => {
        if (active) setBranch(b);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [branchSlug]);

  const selectedWaiterId = waiterId ?? waiters[0]?.id ?? null;
  const selectedWaiter = waiters.find((w) => w.id === selectedWaiterId) ?? null;

  const lineQty = useMemo(
    () =>
      lines.reduce<Record<string, number>>((acc, l) => {
        acc[l.menu_item_id] = l.quantity;
        return acc;
      }, {}),
    [lines],
  );
  const lineTotal = ticketTotal({ lines });

  const existingTotal = useMemo(
    () =>
      existing.orders.reduce((s, r) => s + Number(r.order.total_amount || 0), 0),
    [existing.orders],
  );
  const existingPaper = useMemo(
    () => existing.orders.filter((r) => (r.order as any).source === "paper").length,
    [existing.orders],
  );

  const byWaiter = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number }>();
    for (const t of draft.tickets) {
      const cur = map.get(t.waiter_id) ?? { name: t.waiter_name, count: 0, total: 0 };
      cur.count += 1;
      cur.total += ticketTotal(t);
      map.set(t.waiter_id, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [draft.tickets]);

  function addItem(m: MenuRow) {
    setLines((prev) => {
      const i = prev.findIndex((l) => l.menu_item_id === m.id);
      if (i >= 0) {
        const copy = [...prev];
        copy[i] = { ...copy[i], quantity: copy[i].quantity + 1 };
        return copy;
      }
      return [
        ...prev,
        { menu_item_id: m.id, name: m.name, price: Number(m.price), quantity: 1 },
      ];
    });
  }

  function setQty(id: string, quantity: number) {
    setLines((prev) =>
      quantity <= 0
        ? prev.filter((l) => l.menu_item_id !== id)
        : prev.map((l) =>
            l.menu_item_id === id ? { ...l, quantity: Math.min(quantity, 1000) } : l,
          ),
    );
  }

  function addTicket() {
    if (lines.length === 0) return notify("መጀመሪያ ምግብ ይጨምሩ።", "err");
    if (!selectedWaiter) return notify("አስተናጋጅ ይምረጡ።", "err");

    draft.saveTicket(
      {
        waiter_id: selectedWaiter.id,
        waiter_name: selectedWaiter.name,
        lines,
      },
      editing ? editing.index : null,
    );
    setLines([]);
    setEditing(null);
    setSearch("");
    searchRef.current?.focus();
  }

  function editTicket(index: number) {
    if (lines.length > 0 || editing) {
      return notify("መጀመሪያ አሁን ያለውን ትኬት ይጨርሱ ወይም ያጽዱ።", "err");
    }
    const t = draft.tickets[index];
    if (!t) return;
    setEditing({ index, original: t });
    setWaiterId(t.waiter_id);
    setLines(t.lines);
    draft.removeTicket(index);
  }

  function cancelCurrent() {
    // An edit puts the ticket back as it was, with the same id.
    if (editing) draft.saveTicket(editing.original, editing.index);
    setEditing(null);
    setLines([]);
  }

  function openConfirm() {
    if (lines.length > 0 || editing) {
      return notify("አሁን ያለው ትኬት ገና አልገባም። ትኬት ጨምር ይጫኑ ወይም ያጽዱት።", "err");
    }
    if (draft.tickets.length === 0) return notify("ምንም ትኬት የለም።", "err");
    if (!CASHIER_USER_ID) return notify("የካሸሪ መለያ አልተዋቀረም። (ADMIN)", "err");
    setConfirmOpen(true);
  }

  async function submit() {
    setSubmitting(true);
    try {
      const res = await apiJson<SubmitResult>(
        "/orders/paper",
        {
          method: "POST",
          body: JSON.stringify({
            day,
            created_by: CASHIER_USER_ID,
            tickets: draft.tickets.map((t) => ({
              local_id: t.local_id,
              waiter_id: t.waiter_id,
              items: t.lines.map((l) => ({
                menu_item_id: l.menu_item_id,
                quantity: l.quantity,
              })),
            })),
          }),
        },
        branchSlug,
      );
      draft.clear();
      setConfirmOpen(false);
      existing.refresh();
      const saved = res.created + res.duplicates;
      notify(`${saved} ትኬቶች ገብተዋል · ${money(Number(res.total))}`);
    } catch (e: any) {
      // Nothing was saved (the server saves all tickets or none), so the
      // draft stays and can be fixed and sent again.
      notify(`አልገባም፦ ${e?.message || "ችግር ተፈጥሯል"}`, "err");
    } finally {
      setSubmitting(false);
    }
  }

  // "/" focuses search, like the cashier.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const cashierHref = branchSlug === "main" ? "/cashier" : `/cashier/${branchSlug}`;
  const dayLabel = formatDateTime(dayToDate(day), { includeTime: false });
  const isToday = day === today;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-100 text-slate-950">
      <header className="shrink-0 border-b border-slate-200 bg-white px-3 py-2.5 shadow-sm sm:px-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2.5">
            <Link
              href={cashierHref}
              className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" />
              ካሸሪ
            </Link>
            <h1 className="text-lg font-extrabold tracking-tight sm:text-xl">
              የወረቀት ትእዛዞች
            </h1>
            {branch ? (
              <span className="rounded-full bg-teal-500 px-2.5 py-1 text-xs font-bold text-white sm:text-sm">
                {branch.branch_name}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-500">ቀን፦</span>
            <div className="flex items-center gap-1 rounded-xl border-2 border-amber-400 bg-amber-50 p-1">
              <Button
                type="button"
                variant="ghost"
                disabled={day <= minDay}
                onClick={() => draft.setDay(shiftDay(day, -1))}
                className="h-9 w-9 p-0 text-slate-700 hover:bg-amber-100"
                aria-label="Previous day"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <input
                type="date"
                value={day}
                min={minDay}
                max={today}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v && v >= minDay && v <= today) draft.setDay(v);
                }}
                className="h-9 rounded-lg bg-transparent px-2 text-sm font-semibold outline-none"
              />
              <Button
                type="button"
                variant="ghost"
                disabled={isToday}
                onClick={() => draft.setDay(shiftDay(day, 1))}
                className="h-9 w-9 p-0 text-slate-700 hover:bg-amber-100 disabled:opacity-30"
                aria-label="Next day"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <span className="rounded-lg bg-amber-100 px-2.5 py-1.5 text-sm font-bold text-amber-900">
              {dayLabel}
            </span>
          </div>
        </div>
      </header>

      <div className="shrink-0 border-b border-slate-200 bg-white px-3 pb-3 pt-2 sm:px-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="በሲስተም ያለ (በዚህ ቀን)">
            {existing.loading ? "…" : `${existing.orders.length} · ${money(existingTotal)}`}
            {existingPaper > 0 ? (
              <span className="ml-1 text-xs font-semibold text-amber-700">
                ({existingPaper} ከወረቀት)
              </span>
            ) : null}
          </Stat>
          <Stat label="የተዘጋጁ ትኬቶች">{draft.tickets.length}</Stat>
          <Stat label="የትኬቶቹ ድምር">{money(draft.total)}</Stat>
          <Stat label="ከገባ በኋላ የቀኑ ጠቅላላ" accent>
            {existing.loading ? "…" : money(existingTotal + draft.total)}
          </Stat>
        </div>
      </div>

      <main className="min-h-0 flex-1 p-2 sm:p-3">
        <section className="grid h-full min-h-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="flex min-h-0 flex-col gap-2">
            <Card className="shrink-0 gap-2 border-slate-200 bg-white p-2 shadow-sm">
              <div className="flex flex-wrap gap-2">
                {waitersLoading ? (
                  <span className="p-2 text-sm text-slate-500">…</span>
                ) : waitersError ? (
                  <span className="p-2 text-sm font-semibold text-red-700">{waitersError}</span>
                ) : (
                  waiters.map((w) => {
                    const active = w.id === selectedWaiterId;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setWaiterId(w.id)}
                        className={[
                          "h-12 min-w-24 rounded-xl border-2 px-4 text-base font-extrabold transition",
                          active
                            ? "border-slate-950 bg-slate-950 text-white"
                            : "border-slate-200 bg-white text-slate-800 hover:border-slate-400",
                        ].join(" ")}
                      >
                        {w.name}
                      </button>
                    );
                  })
                )}
              </div>
              <div className="relative">
                <Input
                  ref={searchRef}
                  value={search}
                  autoFocus
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    if (search.trim()) {
                      if (filteredMenu.length > 0) {
                        addItem(filteredMenu[0]);
                        setSearch("");
                      }
                    } else {
                      addTicket();
                    }
                  }}
                  placeholder="ምግብ ይፈልጉ፤ Enter ይጨምራል · ባዶ ሲሆን Enter ትኬቱን ያስገባል  ( / )"
                  className="h-12 border-slate-300 bg-white pr-10 text-base placeholder:text-slate-400 focus-visible:ring-teal-500/40"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      searchRef.current?.focus();
                    }}
                    className="absolute right-1.5 top-1.5 h-9 w-9 rounded-full text-lg leading-none text-slate-500 hover:bg-slate-100"
                    aria-label="Clear search"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </Card>

            <div className="min-h-0 flex-1">
              <MenuGrid
                categories={categories}
                activeCategory={activeCategory}
                onCategoryChange={setChosenCategory}
                items={filteredMenu}
                cartQty={lineQty}
                loading={menuLoading}
                error={menuError}
                onSelect={addItem}
              />
            </div>
          </div>

          <Card className="flex min-h-[70dvh] flex-col gap-0 border-slate-200 bg-white p-0 shadow-sm lg:min-h-0">
            {/* The ticket being typed */}
            <div
              className={[
                "shrink-0 border-b p-3",
                editing ? "border-amber-300 bg-amber-50" : "border-slate-200",
              ].join(" ")}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-500">
                    {editing ? `ትኬት #${editing.index + 1} እየተስተካከለ ነው` : "አዲስ ትኬት"}
                  </div>
                  <div className="truncate text-lg font-extrabold">
                    {selectedWaiter?.name ?? "አስተናጋጅ ይምረጡ"}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold text-slate-500">ድምር</div>
                  <div className="text-xl font-extrabold tabular-nums">{money(lineTotal)}</div>
                </div>
              </div>

              {lines.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
                  ከወረቀቱ ላይ ያሉትን ምግቦች ይንኩ።
                </div>
              ) : (
                <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
                  {lines.map((l) => (
                    <div
                      key={l.menu_item_id}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold">{l.name}</div>
                        <div className="text-xs tabular-nums text-slate-500">
                          {money(l.price)} × {l.quantity} = {money(l.price * l.quantity)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQty(l.menu_item_id, l.quantity - 1)}
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg font-bold hover:bg-slate-100"
                        aria-label="Less"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={l.quantity}
                        onChange={(e) => {
                          const n = Number.parseInt(e.target.value, 10);
                          if (Number.isFinite(n)) setQty(l.menu_item_id, n);
                        }}
                        className="h-9 w-14 rounded-lg border border-slate-300 text-center text-base font-bold tabular-nums outline-none focus:border-teal-500"
                        aria-label="Quantity"
                      />
                      <button
                        type="button"
                        onClick={() => setQty(l.menu_item_id, l.quantity + 1)}
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg font-bold hover:bg-slate-100"
                        aria-label="More"
                      >
                        +
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-2 flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={cancelCurrent}
                  disabled={lines.length === 0 && !editing}
                  className="h-12 border border-slate-300 bg-white px-4 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {editing ? "ተወው" : "አጽዳ"}
                </Button>
                <Button
                  type="button"
                  onClick={addTicket}
                  disabled={lines.length === 0 || !selectedWaiter}
                  className="h-12 flex-1 bg-teal-600 text-base font-extrabold text-white hover:bg-teal-700"
                >
                  {editing ? "ለውጡን አስቀምጥ" : "ትኬት ጨምር"}
                  <span className="ml-2 rounded bg-white/20 px-1.5 text-xs">Enter</span>
                </Button>
              </div>
            </div>

            {/* Tickets ready to submit */}
            <div className="flex shrink-0 items-center justify-between px-3 pb-1 pt-3">
              <div className="text-sm font-extrabold">
                የተዘጋጁ ትኬቶች{" "}
                <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs text-white tabular-nums">
                  {draft.tickets.length}
                </span>
              </div>
              {byWaiter.length > 0 ? (
                <div className="text-xs font-semibold text-slate-500">በአስተናጋጅ ከታች</div>
              ) : null}
            </div>

            <div className="min-h-0 flex-1">
              <ScrollArea className="h-full">
                <div className="flex flex-col gap-1.5 p-3 pt-1">
                  {draft.tickets.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                      እስካሁን ትኬት የለም።
                    </div>
                  ) : (
                    draft.tickets
                      .map((t, i) => ({ t, i }))
                      .reverse()
                      .map(({ t, i }) => (
                        <div
                          key={t.local_id}
                          className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2"
                        >
                          <div className="w-8 shrink-0 pt-0.5 text-xs font-bold tabular-nums text-slate-400">
                            #{i + 1}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-sm font-extrabold">{t.waiter_name}</span>
                              <span className="text-sm font-extrabold tabular-nums">
                                {money(ticketTotal(t))}
                              </span>
                            </div>
                            <div className="text-xs leading-snug text-slate-600">
                              {t.lines.map((l) => `${l.name} ×${l.quantity}`).join("፣ ")}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => editTicket(i)}
                            className="h-8 w-8 shrink-0 rounded-lg text-slate-500 hover:bg-slate-200"
                            aria-label="Edit ticket"
                          >
                            <Pencil className="mx-auto h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => draft.removeTicket(i)}
                            className="h-8 w-8 shrink-0 rounded-lg text-red-500 hover:bg-red-50"
                            aria-label="Delete ticket"
                          >
                            <Trash2 className="mx-auto h-4 w-4" />
                          </button>
                        </div>
                      ))
                  )}

                  {byWaiter.length > 0 ? (
                    <div className="mt-2 rounded-xl border border-slate-200 p-2.5">
                      <div className="mb-1 text-xs font-bold text-slate-500">በአስተናጋጅ</div>
                      {byWaiter.map((w) => (
                        <div
                          key={w.name}
                          className="flex justify-between text-sm tabular-nums"
                        >
                          <span className="font-semibold">
                            {w.name} <span className="text-slate-400">({w.count})</span>
                          </span>
                          <span className="font-bold">{money(w.total)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </ScrollArea>
            </div>

            <div className="shrink-0 border-t border-slate-200 p-3">
              <Button
                type="button"
                onClick={openConfirm}
                disabled={draft.tickets.length === 0 || submitting}
                className="h-14 w-full bg-slate-950 text-base font-extrabold text-white hover:bg-slate-800"
              >
                {draft.tickets.length} ትኬቶች · {money(draft.total)} · ለ{dayLabel} አስገባ
              </Button>
            </div>
          </Card>
        </section>
      </main>

      <Dialog open={confirmOpen} onOpenChange={(o) => !submitting && setConfirmOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ትኬቶቹን ላስገባ?</DialogTitle>
            <DialogDescription>
              ሁሉም ትኬቶች በዚህ ቀን ይመዘገባሉ። ስህተት ካለ ምንም አይገባም።
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5 text-sm">
            <Row label="ቀን">
              {dayLabel} <span className="text-slate-400">({day})</span>
            </Row>
            <Row label="ትኬቶች">{draft.tickets.length}</Row>
            <Row label="የትኬቶቹ ድምር">{money(draft.total)}</Row>
            <Row label="በሲስተም ያለ">{money(existingTotal)}</Row>
            <Row label="ከገባ በኋላ የቀኑ ጠቅላላ" strong>
              {money(existingTotal + draft.total)}
            </Row>
            <div className="mt-2 rounded-lg bg-slate-50 p-2">
              {byWaiter.map((w) => (
                <div key={w.name} className="flex justify-between tabular-nums">
                  <span>
                    {w.name} ({w.count})
                  </span>
                  <span className="font-semibold">{money(w.total)}</span>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => setConfirmOpen(false)}
              className="h-12 border border-slate-300 bg-white px-4 font-semibold"
            >
              ተመለስ
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={submit}
              className="h-12 bg-teal-600 px-6 font-extrabold text-white hover:bg-teal-700"
            >
              {submitting ? "እየገባ ነው…" : "አዎ፣ አስገባ"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-8 z-50 flex justify-center px-4">
          <div
            className={[
              "max-w-xl rounded-2xl px-5 py-3 text-center text-sm font-bold text-white shadow-lg",
              toast.tone === "err" ? "bg-red-600" : "bg-slate-950",
            ].join(" ")}
          >
            {toast.msg}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  children,
  accent,
}: {
  label: string;
  children: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <div
      className={[
        "rounded-xl border px-3 py-2",
        accent ? "border-teal-500 bg-teal-50" : "border-slate-200 bg-slate-50",
      ].join(" ")}
    >
      <div className="text-[11px] font-semibold text-slate-500">{label}</div>
      <div className="text-lg font-extrabold tabular-nums">{children}</div>
    </div>
  );
}

function Row({
  label,
  children,
  strong,
}: {
  label: string;
  children: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-slate-500">{label}</span>
      <span className={strong ? "font-extrabold" : "font-semibold"}>{children}</span>
    </div>
  );
}
