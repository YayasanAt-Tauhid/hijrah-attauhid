import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { petaPortalAnak, type BarisPortalAnak, type PortalAnak } from "@/lib/portalAnak";

export type { PortalAnak };

/** Anak yang terhubung ke akun orang tua, dengan kelas aktifnya. */
export function usePortalAnak() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["portal-anak-kelas", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ortu_siswa")
        .select("siswa:siswa_id (id, nama, nis, kelas_siswa (aktif, kelas:kelas_id (nama)))")
        .eq("user_id", user!.id);
      if (error) throw error;
      return petaPortalAnak((data ?? []) as unknown as BarisPortalAnak[]);
    },
  });
}
