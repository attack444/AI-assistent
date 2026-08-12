import { AdminSidebar } from "@/components/admin/sidebar";
import { AdminAuthGate } from "@/components/admin/auth-gate";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminAuthGate>
      <div className="flex min-h-dvh flex-col bg-background md:flex-row">
        <AdminSidebar />
        <main className="min-w-0 flex-1 overflow-x-hidden">{children}</main>
      </div>
    </AdminAuthGate>
  );
}
