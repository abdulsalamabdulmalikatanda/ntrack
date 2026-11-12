import { initAdminShell } from "./admin-shell.js";
import { supabase } from "./supabase-client.js";

const profile = await initAdminShell({ activeKey: "dashboard", pageTitle: "Dashboard" });

if (profile) loadCounts();

async function loadCounts() {
  setValue("students-count", null);
  setValue("classes-count", null);
  setValue("sessions-count", null);
  setValue("attendance-count", null);

  const today = new Date().toISOString().slice(0, 10);

  const [studentsRes, classesRes, sessionsRes, attendanceRes] = await Promise.all([
    supabase.from("students").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("classes").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("class_sessions").select("id", { count: "exact", head: true })
      .eq("session_date", today).neq("status", "cancelled"),
    supabase.from("attendance").select("id", { count: "exact", head: true })
      .in("status", ["present", "late"])
  ]);

  setValue("students-count", studentsRes.count ?? 0);
  setValue("classes-count", classesRes.count ?? 0);
  setValue("sessions-count", sessionsRes.count ?? 0);
  setValue("attendance-count", attendanceRes.error ? "—" : (attendanceRes.count ?? 0));
}

function setValue(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  if (value === null) { el.innerHTML = '<span class="loading-dot"></span>'; return; }
  el.textContent = String(value);
}