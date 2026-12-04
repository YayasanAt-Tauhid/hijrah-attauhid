import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "./AppSidebar";
import { TopNavbar } from "./TopNavbar";
import { Navigate, Outlet, useLocation } from "@tanstack/react-router";
import { useAuth } from "@/contexts/AuthContext";
import { adminTuBolehBuka, keuanganBolehBukaAkademik } from "@/lib/aksesHalaman";
import { isLaundryOnlyRole, laundryRoleBolehBuka } from "@/lib/laundry";

export function AppLayout() {
  const { role, departemenId } = useAuth();
  const location = useLocation();

  if (role === "admin_tu") {
    if (!departemenId) return <Navigate to="/unauthorized" replace />;
    if (!adminTuBolehBuka(location.pathname)) {
      return <Navigate to="/akademik" replace />;
    }
  }

  // Petugas, kasir, dan mitra laundry hanya membuka menu Laundry.
  if (isLaundryOnlyRole(role) && !laundryRoleBolehBuka(location.pathname)) {
    return <Navigate to="/laundry" replace />;
  }

  // Keuangan hanya membaca daftar siswa di Akademik; halaman Akademik lain tertutup.
  if (role === "keuangan"
    && location.pathname.startsWith("/akademik")
    && !keuanganBolehBukaAkademik(location.pathname)) {
    return <Navigate to="/akademik/siswa" replace />;
  }

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full print:block print:min-h-0">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0 print:block">
          <TopNavbar />
          <main className="flex-1 p-4 md:p-6 overflow-auto print:overflow-visible print:h-auto print:p-0">
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
