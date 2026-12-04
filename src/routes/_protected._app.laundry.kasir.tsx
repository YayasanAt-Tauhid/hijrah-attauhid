import { createFileRoute } from "@tanstack/react-router";
import LaundryKasir from "@/pages/laundry/LaundryKasir";

export const Route = createFileRoute("/_protected/_app/laundry/kasir")({
  component: LaundryKasir,
});
