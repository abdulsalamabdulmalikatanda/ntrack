export type StudentManagementResult = {
  student_id: string;
  full_name?: string;
  phone?: string;
  status?: "active" | "suspended" | "deleted";
};

async function studentAction(accessToken: string, body: Record<string, unknown>): Promise<StudentManagementResult> {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!baseUrl) throw new Error("VITE_SUPABASE_URL is not configured.");
  if (!accessToken.trim()) throw new Error("A signed-in session is required.");
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/functions/v1/student-management`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null) as
    | { success: true; data: StudentManagementResult }
    | { success: false; error?: { message?: string } }
    | null;
  if (!response.ok || !payload || payload.success !== true) {
    throw new Error(payload && "error" in payload ? payload.error?.message ?? "Student management request failed." : `Student management request failed (${response.status}).`);
  }
  return payload.data;
}

export const updateStudentDetails = (args: {
  accessToken: string; studentId: string; fullName: string; phone: string;
}) => studentAction(args.accessToken, {
  action: "update_student", student_id: args.studentId, full_name: args.fullName, phone: args.phone,
});

export const setStudentAccountStatus = (args: {
  accessToken: string; studentId: string; status: "active" | "suspended"; reason?: string;
}) => studentAction(args.accessToken, {
  action: "set_student_status", student_id: args.studentId, status: args.status, reason: args.reason,
});

export const deleteStudentAccount = (args: {
  accessToken: string; studentId: string; reason?: string;
}) => studentAction(args.accessToken, {
  action: "delete_student_account", student_id: args.studentId, reason: args.reason,
});
