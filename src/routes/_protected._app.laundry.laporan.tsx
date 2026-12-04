import { createFileRoute } from "@tanstack/react-router";
import LaundryLaporan from "@/pages/laundry/LaundryLaporan";

export const Route = createFileRoute("/_protected/_app/laundry/laporan")({
  component: LaundryLaporan,
});
