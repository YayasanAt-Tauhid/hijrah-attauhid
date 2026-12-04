import { createFileRoute } from "@tanstack/react-router";
import LaundryOrders from "@/pages/laundry/LaundryOrders";

export const Route = createFileRoute("/_protected/_app/laundry/")({
  component: LaundryOrders,
});
