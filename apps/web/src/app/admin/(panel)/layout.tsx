import { AdminShell } from "@/components/admin/admin-shell";

/** 后台主导航布局：AdminShell 负责登录态守卫与侧边导航（/admin/login 不经过此布局）。 */
export default function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
