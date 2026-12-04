import { useAuth } from "@/contexts/AuthContext";
import { effectiveLaundryRole } from "@/lib/laundry";

/** Peran yang berlaku di modul Laundry (peran utama atau peran tambahan). */
export function useLaundryRole(): string | null {
  const { role, extraRoles } = useAuth();
  return effectiveLaundryRole(role, extraRoles);
}
