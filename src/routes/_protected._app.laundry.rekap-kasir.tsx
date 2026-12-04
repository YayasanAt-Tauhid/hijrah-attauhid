import { createFileRoute } from "@tanstack/react-router";
import LaundryRekapKasir from "@/pages/laundry/LaundryRekapKasir";

export const Route = createFileRoute("/_protected/_app/laundry/rekap-kasir")({
  component: LaundryRekapKasir,
});
