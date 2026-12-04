import { createFileRoute } from "@tanstack/react-router";
import LaundrySetoranMitra from "@/pages/laundry/LaundrySetoranMitra";

export const Route = createFileRoute("/_protected/_app/laundry/setoran-mitra")({
  component: LaundrySetoranMitra,
});
