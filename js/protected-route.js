import { supabase } from "./supabase-client.js";

const ROLE_TO_DASHBOARD = {
  super_admin: "admin-dashboard.html",
  admin: "admin-dashboard.html",
  teacher: "teacher-dashboard.html",
  student: "student-dashboard.html"
};

export async function requireAuth(expectedRoles) {
  const { data: { session } } = await supabase.auth.getSession();

  if (!session) {
    window.location.replace("index.html");
    return null;
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, is_active")
    .eq("id", session.user.id)
    .single();

  if (error || !profile) {
    await supabase.auth.signOut();
    window.location.replace("index.html");
    return null;
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    window.location.replace("index.html?reason=inactive");
    return null;
  }

  if (expectedRoles && !expectedRoles.includes(profile.role)) {
    window.location.replace(ROLE_TO_DASHBOARD[profile.role] || "index.html");
    return null;
  }

  return profile;
}

export async function redirectIfAuthenticated() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", session.user.id)
    .single();

  if (profile?.role) {
    window.location.replace(ROLE_TO_DASHBOARD[profile.role] || "index.html");
  }
}

export { ROLE_TO_DASHBOARD };