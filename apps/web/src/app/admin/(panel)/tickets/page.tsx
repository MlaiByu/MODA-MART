"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  Card,
  PageHeader,
  Pagination,
  Pill,
  TableState,
  inputCls,
  tdCls,
  thCls,
} from "@/components/admin/ui";
import { useDebounced } from "@/hooks/use-debounced";
import {
  api,
  ApiError,
  qs,
  type AdminTicketListOut,
  type AdminTicketOut,
} from "@/lib/api";
import { TICKET_STATUS_OPTIONS } from "@/lib/admin";
import { dateLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

export default function AdminTicketsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q.trim(), 250);
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, status]);

  const tickets = useQuery({
    queryKey: ["admin-tickets", { status, q: debouncedQ, page }],
    queryFn: () =>
      api.get<AdminTicketListOut>(
        `/api/admin/tickets${qs({
          status: status || undefined,
          q: debouncedQ || undefined,
          page,
          page_size: PAGE_SIZE,
        })}`,
      ),
    placeholderData: (previous) => previous,
  });

  async function updateStatus(ticket: AdminTicketOut, next: string) {
    if (busyId || next === ticket.status) return;
    setBusyId(ticket.id);
    try {
      await api.patch(`/api/admin/tickets/${ticket.id}`, { status: next });
      const label = TICKET_STATUS_OPTIONS.find((option) => option.value === next)?.label ?? next;
      toast.success(`工单 ${ticket.ticket_no} 已更新为「${label}」`);
      void queryClient.invalidateQueries({ queryKey: ["admin-tickets"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "更新失败，请稍后重试");
    } finally {
      setBusyId(null);
    }
  }

  const items = tickets.data?.items ?? [];
  const total = tickets.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title="客服工单"
        description="来自 AI 客服转人工或顾客提交的工单；可在此筛选并更新处理状态。"
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜索工单号 / 摘要 / 联系方式"
            className={cn(inputCls, "w-full sm:w-[250px]")}
          />
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className={cn(inputCls, "w-[130px]")}
            aria-label="按状态筛选"
          >
            <option value="">全部状态</option>
            {TICKET_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="ml-auto text-[12px] tabular-nums text-subtle">
            {tickets.data ? `共 ${total} 条工单` : "加载中…"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-[#FAFBFC]">
                <th className={thCls}>工单号</th>
                <th className={thCls}>问题摘要</th>
                <th className={thCls}>联系方式</th>
                <th className={thCls}>创建时间</th>
                <th className={thCls}>状态</th>
                <th className={thCls}>更新状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tickets.isLoading ? (
                <TableState colSpan={6} loading rows={5} />
              ) : tickets.isError ? (
                <TableState colSpan={6} text="工单列表加载失败，请稍后重试" />
              ) : items.length === 0 ? (
                <TableState colSpan={6} text="没有匹配的工单" />
              ) : (
                items.map((ticket) => (
                  <tr key={ticket.id}>
                    <td className={tdCls}>
                      <p className="font-mono text-[12.5px] font-semibold text-ink">{ticket.ticket_no}</p>
                      <p className="text-[11.5px] text-subtle">
                        {ticket.user_id ? `用户 #${ticket.user_id}` : "未登录顾客"}
                      </p>
                    </td>
                    <td className={`${tdCls} text-[12.5px] leading-relaxed`}>
                      <p className="max-w-[360px] break-words whitespace-pre-wrap">{ticket.issue_summary}</p>
                    </td>
                    <td className={`${tdCls} text-[12.5px] text-subtle`}>
                      <span className="block max-w-[180px] break-all">{ticket.contact_info ?? "—"}</span>
                    </td>
                    <td className={`${tdCls} text-[12px] whitespace-nowrap text-subtle`}>
                      {dateLabel(ticket.created_at, true)}
                    </td>
                    <td className={tdCls}>
                      <Pill tone={ticket.status === "resolved" ? "green" : ticket.status === "in_progress" ? "blue" : "amber"}>
                        {TICKET_STATUS_OPTIONS.find((option) => option.value === ticket.status)?.label ??
                          ticket.status}
                      </Pill>
                    </td>
                    <td className={tdCls}>
                      <select
                        value={ticket.status}
                        disabled={busyId === ticket.id}
                        onChange={(event) => void updateStatus(ticket, event.target.value)}
                        aria-label={`更新工单 ${ticket.ticket_no} 状态`}
                        className={cn(inputCls, "h-8 w-[112px] px-2 text-[12.5px]")}
                      >
                        {TICKET_STATUS_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </Card>
    </>
  );
}
