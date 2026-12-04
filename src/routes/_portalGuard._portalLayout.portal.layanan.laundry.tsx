import { createFileRoute } from "@tanstack/react-router";
import PortalLaundry from "@/pages/portal/layanan/PortalLaundry";

export const Route = createFileRoute("/_portalGuard/_portalLayout/portal/layanan/laundry")({
  component: PortalLaundry,
});
