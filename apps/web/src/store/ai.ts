"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { api } from "@/lib/api";
import { readSse } from "@/lib/sse";
import type { AiCard, AiMessage } from "@/lib/types";

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

type AiState = {
  open: boolean;
  sessionId: string | null;
  messages: AiMessage[];
  streaming: boolean;
  mode: string | null;
  /** 当前浏览的商品上下文：从商品详情页打开 AI 时带上，后端会把它写进系统提示词 */
  context: { slug: string; name: string } | null;
  setOpen: (open: boolean) => void;
  openDrawer: (options?: { product?: { slug: string; name: string }; prompt?: string }) => void;
  setContext: (product: { slug: string; name: string } | null) => void;
  clearContext: () => void;
  clearConversation: () => void;
  appendNote: (text: string) => void;
  send: (text: string) => Promise<void>;
};

export const useAi = create<AiState>()(
  persist(
    (set, get) => ({
      open: false,
      sessionId: null,
      messages: [],
      streaming: false,
      mode: null,
      context: null,

      setOpen: (open) => set({ open }),

      openDrawer: (options) => {
        set({ open: true });
        if (options?.product) set({ context: options.product });
        if (options?.prompt) void get().send(options.prompt);
      },

      setContext: (product) => set({ context: product }),
      clearContext: () => set({ context: null }),

      clearConversation: () => {
        const sessionId = get().sessionId;
        if (sessionId) {
          void api.delete(`/api/ai/sessions/${encodeURIComponent(sessionId)}`).catch(() => undefined);
        }
        set({ messages: [], sessionId: null, streaming: false, mode: null });
      },

      appendNote: (text) =>
        set((state) => ({
          messages: [...state.messages, { id: uid(), role: "assistant", text, cards: [] }],
        })),

      send: async (text) => {
        const content = text.trim();
        const state = get();
        if (!content || state.streaming) return;

        const assistantId = uid();
        const context = state.context;
        set({
          streaming: true,
          messages: [
            ...state.messages,
            { id: uid(), role: "user", text: content, cards: [] },
            { id: assistantId, role: "assistant", text: "", cards: [], streaming: true },
          ],
        });
        const patch = (fn: (message: AiMessage) => AiMessage) =>
          set((s) => ({ messages: s.messages.map((m) => (m.id === assistantId ? fn(m) : m)) }));

        try {
          const response = await fetch("/api/ai/chat", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
            body: JSON.stringify({
              message: content,
              session_id: state.sessionId ?? undefined,
              current_product_slug: context?.slug ?? undefined,
            }),
          });
          if (!response.ok || !response.body) {
            let message =
              response.status === 429 ? "请求过于频繁，请稍等片刻再试。" : "AI 服务暂时不可用，请稍后重试。";
            try {
              const data = (await response.json()) as { message?: string };
              if (data?.message) message = data.message;
            } catch {
              // 非 JSON 错误体时保留默认文案
            }
            patch((m) => ({ ...m, streaming: false, status: null, error: message }));
            return;
          }

          await readSse(response.body, (event, data) => {
            if (event === "meta") {
              if (typeof data.session_id === "string") set({ sessionId: data.session_id });
              if (typeof data.mode === "string") {
                const mode = data.mode;
                set({ mode });
                patch((m) => ({ ...m, mode }));
              }
            } else if (event === "tool_status") {
              patch((m) => ({ ...m, status: typeof data.label === "string" ? data.label : "正在查询…" }));
            } else if (event === "delta") {
              const piece = typeof data.text === "string" ? data.text : "";
              patch((m) => ({ ...m, text: m.text + piece, status: null }));
            } else if (event === "cards") {
              patch((m) => ({ ...m, cards: [...m.cards, data as unknown as AiCard], status: null }));
            } else if (event === "error") {
              patch((m) => ({
                ...m,
                status: null,
                error: typeof data.message === "string" ? data.message : "出错了，请稍后重试。",
              }));
            } else if (event === "done") {
              patch((m) => ({ ...m, streaming: false, status: null }));
            }
          });
        } catch {
          patch((m) => ({ ...m, error: "网络异常，请确认后端服务已启动后重试。" }));
        } finally {
          set((s) => ({
            streaming: false,
            messages: s.messages.map((m) =>
              m.id === assistantId ? { ...m, streaming: false, status: null } : m,
            ),
          }));
        }
      },
    }),
    {
      name: "mm-ai",
      partialize: (state) => ({
        sessionId: state.sessionId,
        messages: state.messages,
        context: state.context,
        mode: state.mode,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AiState>;
        return {
          ...current,
          sessionId: saved.sessionId ?? null,
          context: saved.context ?? null,
          mode: saved.mode ?? null,
          messages: (saved.messages ?? []).map((m) => ({ ...m, streaming: false, status: null })),
        };
      },
    },
  ),
);
