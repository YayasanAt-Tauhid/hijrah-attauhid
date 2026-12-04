import { createFileRoute, Navigate, Outlet, useLocation } from "@tanstack/react-router";
import { useLaundryRole } from "@/hooks/useLaundryRole";
import { laundryGuardRedirect } from "@/lib/laundry";

// Semua halaman /laundry dijaga per peran (lihat canOpenLaundryPath).
function LaundryAccess() {
  const role = useLaundryRole();
  const pathname = useLocation({ select: (l) => l.pathname });
  const redirect = laundryGuardRedirect(role, pathname);
  if (redirect) return <Navigate to={redirect} replace />;
  return <Outlet />;
}

export const Route = createFileRoute("/_protected/_app/laundry")({
  component: LaundryAccess,
});
