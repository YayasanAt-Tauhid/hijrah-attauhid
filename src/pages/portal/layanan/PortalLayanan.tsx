import { useNavigate } from "@tanstack/react-router";
import { LayoutGrid } from "lucide-react";
import { PortalHero } from "@/components/portal/PortalHero";
import { cn } from "@/lib/utils";
import { LAYANAN_PORTAL } from "@/lib/portalLayanan";

const kartu = "rounded-[1.125rem] border bg-card shadow-sm";

export default function PortalLayanan() {
  const navigate = useNavigate();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 animate-fade-in">
      <PortalHero title="Layanan" subtitle="Aplikasi layanan sekolah untuk anak Anda" icon={LayoutGrid} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {LAYANAN_PORTAL.map((l) => (
          <button key={l.key} type="button" aria-disabled={l.segera || undefined}
            onClick={l.segera ? undefined : () => navigate({ to: l.href })}
            className={cn(kartu, "relative flex min-h-32 flex-col items-start gap-3 p-4 text-left",
              l.segera ? "cursor-not-allowed opacity-70" : "hover:shadow-md")}>
            {l.segera && (
              <span className="absolute right-2 top-2 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-bold text-amber-900">Segera hadir</span>
            )}
            <span aria-hidden="true" className={cn("grid h-11 w-11 place-items-center rounded-xl", l.tint)}><l.icon className="h-6 w-6" /></span>
            <span>
              <span className="block text-base font-bold leading-tight">{l.label}</span>
              <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{l.sub}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
