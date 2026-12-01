import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import NotFound from "@/pages/NotFound";
import { LEGACY_POLYFILL_SCRIPT } from "@/lib/legacyPolyfills";
import "@/index.css";

const queryClient = new QueryClient();

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1.0" },
      { title: "Hijrah At-Tauhid - Sistem Manajemen Sekolah" },
      {
        name: "description",
        content:
          "Sistem Manajemen Sekolah Islam At-Tauhid untuk akademik, keuangan, dan kepegawaian.",
      },
      { property: "og:type", content: "website" },
      {
        property: "og:title",
        content: "Hijrah At-Tauhid - Sistem Manajemen Sekolah",
      },
      {
        property: "og:description",
        content:
          "Sistem Manajemen Sekolah Islam At-Tauhid untuk akademik, keuangan, dan kepegawaian.",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "stylesheet", href: "/fonts/plus-jakarta-sans.css" },
    ],
    // Polyfill browser lama (Chrome/WebView < 93) harus jalan sebelum bundle
    // aplikasi; lihat src/lib/legacyPolyfills.ts.
    scripts: [{ children: LEGACY_POLYFILL_SCRIPT }],
  }),
  notFoundComponent: () => <NotFound />,
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
            <TooltipProvider>
              <Toaster />
              <Sonner />
              <AuthProvider>{children}</AuthProvider>
            </TooltipProvider>
          </ThemeProvider>
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  );
}
