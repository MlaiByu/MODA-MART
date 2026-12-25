"use client";

import { useQuery } from "@tanstack/react-query";

import { api, ApiError, type UserOut } from "@/lib/api";

/** 当前后台登录身份；未登录 / 无权限（401 / 403）视为 null，不重试、不弹错。 */
export function useAdminMe() {
  return useQuery<UserOut | null>({
    queryKey: ["admin-me"],
    queryFn: async () => {
      try {
        return await api.get<UserOut>("/api/admin/auth/me");
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 30_000,
  });
}
