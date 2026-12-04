import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { LAUNDRY_STATUS } from "@/lib/laundry";

const TONE: Record<string, string> = {
  muted: "bg-muted text-muted-foreground border-transparent",
  warning: "bg-amber-100 text-amber-800 border-amber-200",
  danger: "bg-red-100 text-red-800 border-red-200",
  info: "bg-blue-100 text-blue-800 border-blue-200",
  success: "bg-emerald-100 text-emerald-800 border-emerald-200",
};

export function LaundryStatusBadge({ status }: { status: string }) {
  const info = (LAUNDRY_STATUS as Record<string, { label: string; tone: string }>)[status];
  return (
    <Badge variant="outline" className={cn("whitespace-nowrap font-medium", TONE[info?.tone ?? "muted"])}>
      {info?.label ?? status}
    </Badge>
  );
}
