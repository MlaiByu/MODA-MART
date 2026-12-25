"use client";

import { useQuery } from "@tanstack/react-query";

import { api, ApiError, type UserOut } from "@/lib/api";

/** 当前登录用户；未登录（401）视为 null，不重试、不弹错。 */
export function useMe() {
  return useQuery<UserOut | null>({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<UserOut>("/api/auth/me");
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 60_000,
  });
}
