import { createFileRoute } from "@tanstack/react-router";
import LaundryPengaturan from "@/pages/laundry/LaundryPengaturan";

export const Route = createFileRoute("/_protected/_app/laundry/pengaturan")({
  component: LaundryPengaturan,
});
