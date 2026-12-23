import { createFileRoute, Navigate, Outlet, useLocation } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

/**
 * Signed-in area. A signed-out visitor is sent to /auth (and back afterwards).
 *
 * The redirect is rendered (<Navigate>) rather than thrown from beforeLoad:
 * throwing it while the page was still hydrating made React abandon the
 * concurrent render ("Cannot read properties of undefined (reading
 * 'routeId')", React errors 520/422) before it recovered. Child pages never
 * mount for a signed-out visitor either way, and their data stays protected by
 * row-level security.
 */
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    return { user: error ? null : (data.user ?? null) };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  const href = useLocation({ select: (l) => l.href });
  if (!user) return <Navigate to="/auth" search={{ redirect: href }} replace />;
  return <Outlet />;
}
