import { supabase } from "./supabase-client.js";
import { ROLE_TO_DASHBOARD } from "./protected-route.js";

const alertEl = document.getElementById("alert");
const form = document.getElementById("login-form");
const submitBtn = document.getElementById("login-btn");
const toggleBtn = document.getElementById("toggle-password");
const passwordInput = document.getElementById("password");

function showAlert(message, type = "error") {
  if (!alertEl) return;
  alertEl.textContent = message;
  alertEl.className = "alert show alert-" + type;
}

function clearAlert() {
  if (!alertEl) return;
  alertEl.className = "alert";
  alertEl.textContent = "";
}

function setLoading(loading) {
  if (!submitBtn) return;
  submitBtn.disabled = loading;
  submitBtn.innerHTML = loading
    ? '<span class="spinner"></span><span>Signing in…</span>'
    : "<span>Sign in</span>";
}

if (toggleBtn && passwordInput) {
  toggleBtn.addEventListener("click", () => {
    const isPassword = passwordInput.type === "password";
    passwordInput.type = isPassword ? "text" : "password";
    toggleBtn.textContent = isPassword ? "HIDE" : "SHOW";
  });
}

if (form) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert();

    const email = form.email.value.trim();
    const password = form.password.value;

    if (!email || !password) {
      showAlert("Please enter your email and password.");
      return;
    }

    setLoading(true);

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      setLoading(false);
      showAlert(
        error.message === "Invalid login credentials"
          ? "Incorrect email or password. Please try again."
          : error.message
      );
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role, is_active")
      .eq("id", data.user.id)
      .single();

    if (profileError || !profile) {
      await supabase.auth.signOut();
      setLoading(false);
      showAlert("We could not load your profile. Contact an administrator.");
      return;
    }

    if (!profile.is_active) {
      await supabase.auth.signOut();
      setLoading(false);
      showAlert("Your account has been deactivated. Contact an administrator.");
      return;
    }

    showAlert("Signed in. Redirecting…", "success");
    window.location.replace(ROLE_TO_DASHBOARD[profile.role] || "index.html");
  });
}

const reason = new URLSearchParams(window.location.search).get("reason");
if (reason === "inactive") {
  showAlert("Your account is inactive. Contact an administrator.");
}