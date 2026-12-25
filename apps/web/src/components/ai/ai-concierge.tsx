"use client";

import Link from "next/link";
import {
  ArrowUp,
  Check,
  Headset,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useCart } from "@/hooks/use-cart";
import { useMe } from "@/hooks/use-me";
import { api, ApiError, type TicketOut } from "@/lib/api";
import {
  floorAnchor,
  floorName,
  money,
  STATUS_TONE,
  statusLabel,
  storeCategoryName,
} from "@/lib/format";
import {
  QUICK_PROMPTS,
  type AiCard,
  type AiMessage,
  type AiOrder,
  type AiProductItem,
  type AiStoreItem,
} from "@/lib/types";
import { useAi } from "@/store/ai";

function ProductCards({ items }: { items: AiProductItem[] }) {
  const { add } = useCart();
  const [added, setAdded] = useState<Record<number, boolean>>({});

  async function handleAdd(item: AiProductItem) {
    if (item.sku_id === null || item.stock <= 0 || added[item.sku_id]) return;
    try {
      await add({
        skuId: item.sku_id,
        slug: item.slug,
        name: item.name,
        imageUrl: item.image_url,
        unitPrice: item.price,
        attrs: item.sku_attrs,
        storeName: item.store_name,
        floor: item.floor,
        available: item.stock,
        fulfillmentLabel: item.fulfillment_label,
      });
      setAdded((prev) => ({ ...prev, [item.sku_id as number]: true }));
    } catch {
      // 错误提示由 useCart 弹出
    }
  }

  return (
    <div className="space-y-2">
      {items.map((item) => {
        const isAdded = item.sku_id !== null && added[item.sku_id];
        return (
          <div key={item.id} className="flex gap-2.5 rounded-xl border border-line bg-white p-2">
            <Link
              href={`/products/${item.slug}`}
              className="block size-16 shrink-0 overflow-hidden rounded-lg bg-tile"
            >
              <img
                src={item.image_url ?? ""}
                alt={item.name}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </Link>
            <div className="min-w-0 flex-1">
              <Link
                href={`/products/${item.slug}`}
                className="line-clamp-1 text-[12.5px] font-semibold text-ink hover:text-brand"
              >
                {item.name}
              </Link>
              <p className="mt-0.5 text-[11px] text-subtle">
                {floorName(item.floor)} · {item.store_name}
              </p>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[13px] font-semibold tabular-nums text-ink">
                    {money(item.price)}
                  </span>
                  <span
                    className={`text-[10.5px] ${item.stock > 0 ? "text-[#15803D]" : "text-subtle"}`}
                  >
                    {item.stock > 0 ? `有货 · ${item.stock} 件` : "已售罄"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAdd(item)}
                  disabled={item.sku_id === null || item.stock <= 0 || isAdded}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-brand-soft px-2.5 text-[11.5px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isAdded ? <Check className="size-3" /> : <Plus className="size-3" />}
                  {isAdded ? "已加购" : "加购"}
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function StoreCards({ items }: { items: AiStoreItem[] }) {
  return (
    <div className="space-y-2">
      {items.map((store) => (
        <Link
          key={store.id}
          href={`/stores#${floorAnchor(store.floor)}`}
          className="block rounded-xl border border-line bg-white p-2.5 transition-colors hover:border-brand/40 hover:bg-[#FCFDFF]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[10.5px] font-semibold text-brand">
                {floorName(store.floor)}
              </span>
              <span className="truncate text-[12.5px] font-semibold text-ink">{store.name}</span>
            </span>
            <span className="shrink-0 text-[10.5px] text-subtle">{store.unit_code} 铺位</span>
          </div>
          <p className="mt-1 text-[11px] text-subtle">
            {storeCategoryName(store.category)} · {store.open_hours}
            {store.supports_pickup ? " · 支持自提" : ""}
          </p>
          {store.tagline && (
            <p className="mt-0.5 truncate text-[11px] text-subtle italic">“{store.tagline}”</p>
          )}
        </Link>
      ))}
    </div>
  );
}

function OrderCard({ order }: { order: AiOrder }) {
  const total = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const names = order.items.slice(0, 2).map((item) => item.name).join("、");
  const summary = `${names}${order.items.length > 2 ? ` 等 ${total} 件` : total > order.items.length ? ` ×${total}` : ""}`;
  return (
    <div className="rounded-xl border border-line bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[12px] font-semibold tracking-tight text-ink">
          {order.order_no}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${STATUS_TONE[order.status] ?? "bg-tile text-subtle"}`}
        >
          {statusLabel(order.status, order.fulfillment_type, order.status_label)}
        </span>
      </div>
      {order.pickup_code ? (
        <div className="mt-2.5 flex items-center justify-between rounded-lg bg-tile px-3 py-2">
          <span className="text-[11px] text-subtle">自提核销码</span>
          <span className="text-[15px] font-semibold tracking-[0.3em] tabular-nums text-ink">
            {order.pickup_code}
          </span>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-subtle">
          {order.status === "pending_payment"
            ? "尚未支付，支付后会生成自提核销码。"
            : order.status === "paid"
              ? "自提核销码生成中…"
              : order.status === "cancelled"
                ? "订单已取消。"
                : "该订单没有自提码。"}
        </p>
      )}
      <p className="mt-2 text-[11.5px] leading-relaxed text-subtle">
        {summary}
          {order.store_name ? ` · ${floorName(order.floor)} · ${order.store_name}` : ""}
      </p>
      <div className="mt-2.5 flex items-center justify-between">
        <span className="text-[12px] font-semibold tabular-nums text-ink">
          {money(order.total_amount)}
        </span>
        <Link
          href={`/orders/${order.order_no}`}
          className="inline-flex h-7 items-center rounded-lg border border-line px-2.5 text-[11.5px] font-medium text-ink transition-colors hover:border-brand/50 hover:text-brand"
        >
         查看订单
        </Link>
      </div>
    </div>
  );
}

function CardView({ card }: { card: AiCard }) {
  if (card.type === "product_cards") return <ProductCards items={card.items} />;
  if (card.type === "store_cards") return <StoreCards items={card.items} />;
  if (card.type === "order_card") return <OrderCard order={card.order} />;
  return null;
}

function MessageBubble({ message }: { message: AiMessage }) {
  if (message.role === "user") {
    return (
      <div className="mm-fade-up flex justify-end">
        <div className="max-w-[86%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-[0_10px_22px_-14px_rgba(37,99,235,0.95)]">
          {message.text}
        </div>
      </div>
    );
  }
  const thinking =
    Boolean(message.status) || (message.streaming && !message.text && message.cards.length === 0);
  return (
    <div className="mm-fade-up flex gap-2.5">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
        <Sparkles className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        {thinking && (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-tile px-2.5 py-1 text-[11px] text-subtle">
            <Loader2 className="size-3 shrink-0 animate-spin" />
            <span className="truncate">{message.status ?? "正在思考…"}</span>
          </span>
        )}
        {(message.text || message.streaming) && (
          <p className="text-[13px] leading-[1.7] break-words whitespace-pre-wrap text-ink">
            {message.text}
            {message.streaming && <span className="mm-caret" aria-hidden />}
          </p>
        )}
        {message.cards.map((card, index) => (
          <CardView key={`${message.id}-card-${index}`} card={card} />
        ))}
        {message.error && (
          <p className="rounded-lg bg-[#FEF2F2] px-2.5 py-1.5 text-[12px] text-[#B91C1C]">
            {message.error}
          </p>
        )}
      </div>
    </div>
  );
}

export function AiConcierge() {
  const open = useAi((state) => state.open);
  const setOpen = useAi((state) => state.setOpen);
  const messages = useAi((state) => state.messages);
  const streaming = useAi((state) => state.streaming);
  const mode = useAi((state) => state.mode);
  const context = useAi((state) => state.context);
  const clearContext = useAi((state) => state.clearContext);
  const clearConversation = useAi((state) => state.clearConversation);
  const openDrawer = useAi((state) => state.openDrawer);
  const send = useAi((state) => state.send);
  const appendNote = useAi((state) => state.appendNote);
  const { data: me } = useMe();

  const [input, setInput] = useState("");
  const [ticketOpen, setTicketOpen] = useState(false);
  const [ticketSummary, setTicketSummary] = useState("");
  const [ticketContact, setTicketContact] = useState("");
  const [ticketSending, setTicketSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, messages]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 260);
    return () => window.clearTimeout(timer);
  }, [open]);

  function submitInput(event?: FormEvent) {
    event?.preventDefault();
    const text = input.trim();
    if (!text || streaming) return;
    setInput("");
    void send(text);
  }

  function openTicketForm() {
    const lastUser = [...messages].reverse().find((message) => message.role === "user")?.text;
    setTicketSummary((prev) => prev || lastUser || "");
    setTicketOpen(true);
  }

  async function submitTicket(event: FormEvent) {
    event.preventDefault();
    if (!ticketSummary.trim() || ticketSending) return;
    setTicketSending(true);
    try {
      const ticket = await api.post<TicketOut>("/api/ai/tickets", {
        issue_summary: ticketSummary.trim(),
        contact_info: ticketContact.trim() || undefined,
        session_id: useAi.getState().sessionId ?? undefined,
      });
      appendNote(`已为你创建人工客服工单 ${ticket.ticket_no}，客服会尽快联系你。`);
      setTicketOpen(false);
      setTicketSummary("");
      setTicketContact("");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "工单创建失败，请稍后重试");
    } finally {
      setTicketSending(false);
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => openDrawer()}
          className="fixed right-5 bottom-5 z-30 flex h-12 items-center gap-2.5 rounded-full border border-line bg-white pr-5 pl-4 text-[13px] font-semibold text-ink shadow-[0_14px_36px_-14px_rgba(17,24,39,0.45)] transition-all hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-[0_18px_42px_-14px_rgba(37,99,235,0.5)] sm:right-6 sm:bottom-6"
          aria-label="打开 AI 智能导购"
        >
          <span className="relative flex size-2.5" aria-hidden>
            <span className="mm-pulse absolute inline-flex size-full rounded-full bg-brand" />
            <span className="relative inline-flex size-2.5 rounded-full bg-brand" />
          </span>
          AI 智能导购
          {streaming && <span className="text-[11px] font-normal text-subtle">· 回复中…</span>}
        </button>
      )}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          showCloseButton={false}
          className="flex w-full flex-col gap-0 border-line bg-white p-0 sm:max-w-[420px]"
        >
          <SheetTitle className="sr-only">MODA AI 智能导购</SheetTitle>
          <SheetDescription className="sr-only">智能导购与 24 小时商场客服</SheetDescription>

          <div className="flex items-center gap-2.5 border-b border-line px-4 py-3.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
              <Sparkles className="size-[17px]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[13.5px] leading-tight font-semibold text-ink">
                <span className="truncate">MODA AI 智能导购</span>
                {mode === "rule" && (
                  <span
                    title="未配置 LLM_API_KEY：当前使用本地规则引擎"
                    className="shrink-0 rounded-full bg-tile px-1.5 py-0.5 text-[9.5px] font-medium tracking-wide text-subtle"
                  >
                    规则
                  </span>
                )}
              </p>
              <p className="mt-0.5 truncate text-[11.5px] text-subtle">智能导购 · 24h 商城客服</p>
            </div>
            <button
              type="button"
              onClick={clearConversation}
              disabled={messages.length === 0}
              title="清空对话"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-1.5 text-[11.5px] whitespace-nowrap text-subtle transition-colors hover:bg-tile hover:text-ink disabled:opacity-40"
            >
              <RotateCcw className="size-3.5 shrink-0" />
              清空对话
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="关闭 AI 智能导购"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-subtle transition-colors hover:bg-tile hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </div>

          {context && (
            <div className="flex items-center justify-between gap-2 border-b border-line bg-[#FAFBFC] px-4 py-2 text-[11.5px] text-subtle">
              <span className="truncate">
                当前商品：<span className="font-medium text-ink">{context.name}</span>
              </span>
              <button
                type="button"
                onClick={clearContext}
                className="shrink-0 text-brand hover:underline"
              >
                清除关联
              </button>
            </div>
          )}

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="flex gap-2.5">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                    <Sparkles className="size-3.5" />
                  </span>
                  <p className="pt-1 text-[13px] leading-[1.7] text-ink">
                    你好{me?.name ? `，${me.name}` : ""}！我是 MODA MART 智能导购与客服。
                    可以帮你挑商品、查楼层门店、解答停车与自提规定，登录后还能查订单。试试下面这些问题：
                  </p>
                </div>
                <div className="space-y-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void send(prompt)}
                      className="block w-full rounded-xl border border-line bg-[#FAFBFC] px-3.5 py-2.5 text-left text-[12.5px] leading-snug text-ink transition-colors hover:border-brand/40 hover:bg-brand-soft"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message) => <MessageBubble key={message.id} message={message} />)
            )}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-line px-3 pt-2.5 pb-3">
            {ticketOpen ? (
              <form
                onSubmit={submitTicket}
                className="mm-fade-up mb-2 space-y-2 rounded-xl border border-line bg-[#FAFBFC] p-3"
              >
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold text-ink">联系人工客服</p>
                  <button
                    type="button"
                    onClick={() => setTicketOpen(false)}
                    className="text-[11px] text-subtle hover:text-ink"
                  >
                    收起
                  </button>
                </div>
                <textarea
                  value={ticketSummary}
                  onChange={(event) => setTicketSummary(event.target.value)}
                  rows={2}
                  placeholder="请描述遇到的问题…"
                  className="w-full resize-none rounded-lg border border-line bg-white px-2.5 py-2 text-[12.5px] outline-none placeholder:text-subtle focus:border-brand/60"
                />
                <Input
                  value={ticketContact}
                  onChange={(event) => setTicketContact(event.target.value)}
                  placeholder="联系方式（手机 / 邮箱，选填）"
                  className="h-9 rounded-lg bg-white text-[12.5px]"
                />
                <Button
                  type="submit"
                  disabled={ticketSending || !ticketSummary.trim()}
                  className="h-9 w-full rounded-lg bg-ink text-[12.5px] font-medium text-white hover:bg-[#1F2937]"
                >
                  {ticketSending ? "提交中…" : "提交工单"}
                </Button>
              </form>
            ) : (
              <button
                type="button"
                onClick={openTicketForm}
                className="mb-2 inline-flex items-center gap-1.5 px-1 text-[11.5px] text-subtle transition-colors hover:text-brand"
              >
                <Headset className="size-3.5" />
                联系人工客服
              </button>
            )}

            <form
              onSubmit={submitInput}
              className="flex items-end gap-2 rounded-2xl border border-line bg-white p-1.5 transition-colors focus-within:border-brand/50 focus-within:ring-4 focus-within:ring-brand/10"
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                rows={1}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    submitInput();
                  }
                }}
                placeholder="咨询商品、门店、停车、自提或订单…"
                className="max-h-28 min-h-[38px] flex-1 resize-none bg-transparent px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-subtle"
              />
              <button
                type="submit"
                disabled={!input.trim() || streaming}
                aria-label="发送消息"
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand text-white transition-colors hover:bg-brand-hover disabled:opacity-40"
              >
                {streaming ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ArrowUp className="size-4" />
                )}
              </button>
            </form>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
