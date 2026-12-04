import { createFileRoute, Navigate, Outlet, useLocation } from "@tanstack/react-router";
import { useAuth } from "@/contexts/AuthContext";
import { canOpenLaundryPath } from "@/lib/laundry";

// Semua halaman /laundry dijaga per peran (lihat canOpenLaundryPath).
function LaundryAccess() {
  const { role } = useAuth();
  const pathname = useLocation({ select: (l) => l.pathname });
  if (!canOpenLaundryPath(role, pathname)) {
    return <Navigate to={canOpenLaundryPath(role, "/laundry") ? "/laundry" : "/unauthorized"} replace />;
  }
  return <Outlet />;
}

export const Route = createFileRoute("/_protected/_app/laundry")({
  component: LaundryAccess,
});
