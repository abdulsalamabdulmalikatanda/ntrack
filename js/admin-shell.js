import { requireAuth } from "./protected-route.js";
import { supabase } from "./supabase-client.js";

const NAV = [
  { key: "dashboard",  label: "Dashboard",  href: "admin-dashboard.html",  icon: "◧" },
  { key: "students",   label: "Students",   href: "admin-students.html",   icon: "◯" },
  { key: "classes",    label: "Classes",    href: "admin-classes.html",    icon: "◫" },
  { key: "sessions",   label: "Sessions",   href: "admin-sessions.html",   icon: "◷" },
  { key: "attendance", label: "Attendance", href: "admin-attendance.html", icon: "✓" },
  { key: "reports",    label: "Reports",    href: "admin-reports.html",    icon: "▤" },
  { key: "settings",   label: "Settings",   href: "admin-settings.html",   icon: "⚙" }
];

export async function initAdminShell({ activeKey, pageTitle }) {
  const profile = await requireAuth(["super_admin", "admin"]);
  if (!profile) return null;

  const sidebar = document.getElementById("sidebar");
  const topbarTitle = document.getElementById("page-title");
  const userName = document.getElementById("user-name");
  const userRole = document.getElementById("user-role");
  const userAvatar = document.getElementById("user-avatar");
  const userMenu = document.getElementById("user-menu");
  const mobileToggle = document.getElementById("mobile-toggle");
  const logoutBtn = document.getElementById("logout-btn");

  if (topbarTitle) topbarTitle.textContent = pageTitle;
  if (userName) userName.textContent = profile.full_name || profile.email;
  if (userRole) userRole.textContent = profile.role === "super_admin" ? "Super Admin" : "Admin";
  if (userAvatar) {
    const initials = (profile.full_name || profile.email || "?")
      .split(" ").map(s => s[0]).slice(0, 2).join("").toUpperCase();
    userAvatar.textContent = initials;
  }

  if (sidebar) {
    const links = NAV.map(item => `
      <a class="admin-nav-link ${item.key === activeKey ? "active" : ""}" href="${item.href}">
        <span class="admin-nav-icon">${item.icon}</span>
        <span>${item.label}</span>
      </a>
    `).join("");

    sidebar.innerHTML = `
      <div class="admin-brand">
        <span class="admin-brand-mark">n</span>
        <span>nTrack</span>
      </div>
      <nav class="admin-nav">${links}</nav>
      <div class="admin-sidebar-footer">OnTells · Admin</div>
    `;
  }

  if (userAvatar && userMenu) {
    userAvatar.addEventListener("click", (e) => {
      e.stopPropagation();
      userMenu.classList.toggle("open");
    });
    document.addEventListener("click", () => userMenu.classList.remove("open"));
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await supabase.auth.signOut();
      window.location.replace("index.html");
    });
  }

  if (mobileToggle && sidebar) {
    mobileToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      sidebar.classList.toggle("open");
    });
    document.addEventListener("click", (e) => {
      if (sidebar.classList.contains("open") && !sidebar.contains(e.target) && e.target !== mobileToggle) {
        sidebar.classList.remove("open");
      }
    });
  }

  return profile;
}