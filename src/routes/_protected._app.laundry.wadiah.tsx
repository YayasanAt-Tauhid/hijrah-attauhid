import { createFileRoute } from "@tanstack/react-router";
import LaundryWadiah from "@/pages/laundry/LaundryWadiah";

export const Route = createFileRoute("/_protected/_app/laundry/wadiah")({
  component: LaundryWadiah,
});
