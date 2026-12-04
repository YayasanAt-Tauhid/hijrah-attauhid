import { createFileRoute } from "@tanstack/react-router";
import LaundryOrderBaru from "@/pages/laundry/LaundryOrderBaru";

export const Route = createFileRoute("/_protected/_app/laundry/order-baru")({
  component: LaundryOrderBaru,
});
