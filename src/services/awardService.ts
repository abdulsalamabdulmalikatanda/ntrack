import { getSupabaseClient } from "../lib/supabase";

export type AwardCourseOption = { id: string; code: string; title: string; is_active: boolean };
export type AwardSectionOption = { id: string; organisation_id: string; course_id: string; display_name: string; academic_period_id: string | null; status: string; course_title: string; course_code: string; active_student_count: number };
export type AwardPeriodOption = { id: string; name: string; code: string; starts_on: string | null; ends_on: string | null; status: string };
export type AwardCriteria = {
  id: string; organisation_id: string; course_id: string; batch_id: string; academic_period_id: string | null;
  award_name: string; description: string | null; calculation_mode: "academic_period" | "custom_range";
  custom_from_date: string | null; custom_through_date: string | null;
  minimum_attendance_percentage: number | null; maximum_late_count: number | null; maximum_absence_count: number | null;
  excused_counts_as_present: boolean; is_active: boolean; created_at: string;
};
export type AwardEligibilityRow = {
  eligibility_id: string; student_profile_id: string; student_number: string; student_name: string;
  attendance_total: number; present_count: number; late_count: number; absent_count: number; excused_count: number;
  attendance_percentage: number; is_eligible: boolean; rank_position: number | null; review_status: "pending" | "approved" | "excluded"; review_reason: string | null;
  certificate_id: string | null; certificate_number: string | null; certificate_status: string | null;
};
export type AwardRun = { id: string; award_criteria_id: string; from_date: string; through_date: string; calculated_at: string; result_count: number; criteria_snapshot: Record<string, unknown> };

export async function getAwardWorkspace() {
  const client = getSupabaseClient();
  const [courses, sections, periods, criteria, enrolments] = await Promise.all([
    client.from("courses").select("id,code,title,is_active").order("title"),
    client.from("training_batches").select("id,organisation_id,course_id,display_name,academic_period_id,status").in("status", ["active","completed"]).order("display_name"),
    client.from("academic_periods").select("id,name,code,starts_on,ends_on,status").order("starts_on", { ascending: false }),
    client.from("award_criteria").select("*").order("created_at", { ascending: false }),
    client.from("batch_enrolments").select("batch_id,status").eq("status","active"),
  ]);
  for (const result of [courses, sections, periods, criteria, enrolments]) if (result.error) throw result.error;
  const courseRows = (courses.data ?? []) as AwardCourseOption[];
  const courseById = new Map(courseRows.map(course => [course.id, course]));
  const enrolmentCounts = new Map<string, number>();
  for (const enrolment of enrolments.data ?? []) enrolmentCounts.set(enrolment.batch_id, (enrolmentCounts.get(enrolment.batch_id) ?? 0) + 1);
  return {
    courses: courseRows,
    sections: ((sections.data ?? []) as Omit<AwardSectionOption,"course_title"|"course_code"|"active_student_count">[]).map(section => ({
      ...section,
      course_title: courseById.get(section.course_id)?.title ?? "Course",
      course_code: courseById.get(section.course_id)?.code ?? "",
      active_student_count: enrolmentCounts.get(section.id) ?? 0,
    })) as AwardSectionOption[],
    periods: (periods.data ?? []) as AwardPeriodOption[],
    criteria: (criteria.data ?? []) as AwardCriteria[],
  };
}

export async function createAwardCriteria(input: {
  organisationId: string; courseId: string; batchId: string; academicPeriodId?: string; awardName: string; description?: string;
  calculationMode: "academic_period" | "custom_range"; fromDate?: string; throughDate?: string;
  minimumAttendance?: number | null; maximumLate?: number | null; maximumAbsence?: number | null;
  excusedCountsAsPresent: boolean;
}) {
  const client = getSupabaseClient();
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) throw new Error("Your session has expired. Sign in again.");
  const { error } = await client.from("award_criteria").insert({
    organisation_id: input.organisationId,
    course_id: input.courseId, batch_id: input.batchId,
    academic_period_id: input.calculationMode === "academic_period" ? input.academicPeriodId : null,
    award_name: input.awardName.trim(), description: input.description?.trim() || null,
    calculation_mode: input.calculationMode,
    custom_from_date: input.calculationMode === "custom_range" ? input.fromDate : null,
    custom_through_date: input.calculationMode === "custom_range" ? input.throughDate : null,
    minimum_attendance_percentage: input.minimumAttendance ?? null,
    maximum_late_count: input.maximumLate ?? null,
    maximum_absence_count: input.maximumAbsence ?? null,
    excused_counts_as_present: input.excusedCountsAsPresent,
    created_by: auth.user.id,
  });
  if (error) throw error;
}

export async function updateAwardCriteria(input: {
  id: string; organisationId: string; courseId: string; batchId: string; academicPeriodId?: string; awardName: string; description?: string;
  calculationMode: "academic_period" | "custom_range"; fromDate?: string; throughDate?: string;
  minimumAttendance?: number | null; maximumLate?: number | null; maximumAbsence?: number | null;
  excusedCountsAsPresent: boolean;
}) {
  const { error } = await getSupabaseClient().from("award_criteria").update({
    organisation_id: input.organisationId,
    course_id: input.courseId, batch_id: input.batchId,
    academic_period_id: input.calculationMode === "academic_period" ? input.academicPeriodId : null,
    award_name: input.awardName.trim(), description: input.description?.trim() || null,
    calculation_mode: input.calculationMode,
    custom_from_date: input.calculationMode === "custom_range" ? input.fromDate : null,
    custom_through_date: input.calculationMode === "custom_range" ? input.throughDate : null,
    minimum_attendance_percentage: input.minimumAttendance ?? null,
    maximum_late_count: input.maximumLate ?? null,
    maximum_absence_count: input.maximumAbsence ?? null,
    excused_counts_as_present: input.excusedCountsAsPresent,
  }).eq("id", input.id);
  if (error) throw error;
}


export async function getLatestSectionAwardRun(batchId: string, academicPeriodId: string): Promise<AwardRun | null> {
  const client = getSupabaseClient();
  const { data: criteria, error: criteriaError } = await client.from("award_criteria")
    .select("id")
    .eq("batch_id", batchId)
    .eq("academic_period_id", academicPeriodId)
    .eq("award_name", "Section Attendance Awards")
    .order("created_at", { ascending: false })
    .limit(1);
  if (criteriaError) throw criteriaError;
  const criteriaId = criteria?.[0]?.id;
  if (!criteriaId) return null;

  const { data, error } = await client.from("award_calculation_runs")
    .select("id,award_criteria_id,from_date,through_date,calculated_at,result_count,criteria_snapshot")
    .eq("award_criteria_id", criteriaId)
    .order("calculated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data ?? null) as AwardRun | null;
}

export async function calculateSectionAttendanceAwards(batchId: string, academicPeriodId: string) {
  const { data, error } = await getSupabaseClient().rpc("calculate_section_attendance_awards", {
    p_batch_id: batchId,
    p_academic_period_id: academicPeriodId,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as {
    calculation_run_id: string; result_count: number; eligible_count: number;
    from_date: string; through_date: string;
  };
}

export async function approveSectionAward(eligibilityId: string) {
  const { error } = await getSupabaseClient().rpc("review_award_eligibility", {
    p_eligibility_id: eligibilityId,
    p_review_status: "approved",
    p_reason: null,
  });
  if (error) throw error;
}

export async function issueSectionAwardCertificate(input: {
  eligibilityId: string; signatoryName: string; signatoryDesignation: string;
}) {
  const { data, error } = await getSupabaseClient().rpc("issue_award_certificate", {
    p_eligibility_id: input.eligibilityId,
    p_signatory_name: input.signatoryName.trim(),
    p_signatory_designation: input.signatoryDesignation.trim(),
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as {
    certificate_id: string; certificate_number: string; certificate_title: string;
    issued_at: string; attendance_percentage: number;
  };
}

export async function calculateAwardEligibility(criteriaId: string) {
  const { data, error } = await getSupabaseClient().rpc("calculate_award_eligibility", { p_award_criteria_id: criteriaId });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { calculation_run_id: string; result_count: number; eligible_count: number; from_date: string; through_date: string };
}

export async function listAwardEligibility(runId: string): Promise<AwardEligibilityRow[]> {
  const { data, error } = await getSupabaseClient().rpc("list_award_eligibility", { p_calculation_run_id: runId });
  if (error) throw error;
  return (data ?? []) as AwardEligibilityRow[];
}

export async function reviewAwardEligibility(input: { eligibilityId: string; status: "approved" | "excluded"; reason?: string }) {
  const { error } = await getSupabaseClient().rpc("review_award_eligibility", {
    p_eligibility_id: input.eligibilityId, p_review_status: input.status, p_reason: input.reason?.trim() || null,
  });
  if (error) throw error;
}

export async function issueAwardCertificate(input: { eligibilityId: string; signatoryName: string; signatoryDesignation: string }) {
  const { data, error } = await getSupabaseClient().rpc("issue_award_certificate", {
    p_eligibility_id: input.eligibilityId,
    p_signatory_name: input.signatoryName.trim(),
    p_signatory_designation: input.signatoryDesignation.trim(),
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { certificate_id: string; certificate_number: string; certificate_title: string; issued_at: string; attendance_percentage: number };
}

export async function revokeAwardCertificate(certificateId: string, reason: string) {
  const { error } = await getSupabaseClient().rpc("revoke_award_certificate", { p_certificate_id: certificateId, p_reason: reason.trim() });
  if (error) throw error;
}

export async function verifyCertificate(certificateNumber: string) {
  const { data, error } = await getSupabaseClient().rpc("verify_certificate", { p_certificate_number: certificateNumber.trim() });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { is_valid: boolean; status: string; certificate_number: string | null; certificate_title: string | null; institution_name: string | null; student_name: string | null; issued_at: string | null };
}

export async function listMyCertificates() {
  const { data, error } = await getSupabaseClient().from("certificates")
    .select("id,certificate_number,status,issued_at,attendance_percentage,criteria_snapshot,storage_path,course_id,batch_id,certificate_title,signatory_name,signatory_designation")
    .order("issued_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}


export async function getCertificateById(certificateId: string) {
  const { data, error } = await getSupabaseClient().from("certificates")
    .select("id,certificate_number,status,issued_at,attendance_percentage,criteria_snapshot,storage_path,course_id,batch_id,certificate_title,signatory_name,signatory_designation")
    .eq("id", certificateId).single();
  if (error) throw error;
  return data;
}


export type AwardAdminNotification = {
  id: string; batch_id: string; calculation_run_id: string; title: string;
  message: string; created_at: string; read_at: string | null;
};

export async function listAwardAdminNotifications(): Promise<AwardAdminNotification[]> {
  const { data, error } = await getSupabaseClient().from("award_admin_notifications")
    .select("id,batch_id,calculation_run_id,title,message,created_at,read_at")
    .order("created_at", { ascending: false }).limit(30);
  if (error) throw error;
  return (data ?? []) as AwardAdminNotification[];
}

export async function markAwardAdminNotificationRead(notificationId: string) {
  const { error } = await getSupabaseClient().from("award_admin_notifications")
    .update({ read_at: new Date().toISOString() }).eq("id", notificationId);
  if (error) throw error;
}


export type ShiftAwardSettings = {
  organisation_id: string;
  period_months: number;
  minimum_expected_shifts: number;
  updated_at: string;
};
export type ShiftAwardPeriod = {
  id: string; organisation_id: string; name: string; starts_on: string; ends_on: string;
  period_months: number; minimum_expected_shifts: number; status: "scheduled" | "active" | "ready_for_review" | "closed";
  created_at: string;
};
export type ShiftAwardResult = {
  id: string; student_profile_id: string; student_name: string; student_number: string; shift_id: string; shift_name: string;
  expected_shift_count: number; present_count: number; late_count: number; absent_count: number; excused_count: number;
  attendance_percentage: number; on_time_percentage: number; consistency_percentage: number;
  rank_position: number | null; is_winner: boolean; review_status: "pending" | "approved" | "excluded";
  review_reason: string | null; certificate_id: string | null; certificate_number: string | null; certificate_status: string | null;
};

export async function getShiftAwardWorkspace() {
  const client = getSupabaseClient();
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) throw new Error("Your session has expired. Sign in again.");
  const { data: profile, error: profileError } = await client.from("profiles")
    .select("organisation_id,role").eq("id", auth.user.id).single();
  if (profileError) throw profileError;
  if (!profile.organisation_id) throw new Error("Your account is not linked to an institution.");
  const [settingsResult, periodsResult, shiftsResult] = await Promise.all([
    client.from("attendance_award_settings").select("*").eq("organisation_id", profile.organisation_id).maybeSingle(),
    client.from("attendance_award_periods").select("*").eq("organisation_id", profile.organisation_id).order("starts_on", { ascending: false }),
    client.from("training_shifts").select("id,name,operating_days,suggested_start_time,suggested_end_time,is_active").eq("organisation_id", profile.organisation_id).order("sort_order"),
  ]);
  for (const result of [settingsResult, periodsResult, shiftsResult]) if (result.error) throw result.error;
  return {
    organisationId: profile.organisation_id as string,
    settings: (settingsResult.data ?? { organisation_id: profile.organisation_id, period_months: 2, minimum_expected_shifts: 5 }) as ShiftAwardSettings,
    periods: (periodsResult.data ?? []) as ShiftAwardPeriod[],
    shifts: shiftsResult.data ?? [],
  };
}

export async function saveShiftAwardSettings(periodMonths: number, minimumExpectedShifts: number) {
  const { data, error } = await getSupabaseClient().rpc("update_attendance_award_settings", {
    p_period_months: periodMonths, p_minimum_expected_shifts: minimumExpectedShifts,
  });
  if (error) throw error;
  return data as ShiftAwardSettings;
}

export async function createShiftAwardPeriod(startsOn: string, name?: string) {
  const { data, error } = await getSupabaseClient().rpc("create_attendance_award_period", {
    p_starts_on: startsOn, p_name: name?.trim() || null,
  });
  if (error) throw error;
  return data as ShiftAwardPeriod;
}

export async function calculateShiftAttendanceAwards(periodId: string) {
  const { data, error } = await getSupabaseClient().rpc("calculate_shift_attendance_awards", { p_award_period_id: periodId });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as {
    calculation_run_id: string; result_count: number; winner_count: number; from_date: string; through_date: string;
  };
}

export async function listShiftAwardResults(runId: string): Promise<ShiftAwardResult[]> {
  const { data, error } = await getSupabaseClient().rpc("list_shift_attendance_award_results", { p_calculation_run_id: runId });
  if (error) throw error;
  return (data ?? []) as ShiftAwardResult[];
}

export async function reviewShiftAttendanceAward(resultId: string, status: "approved" | "excluded", reason?: string) {
  const { error } = await getSupabaseClient().rpc("review_shift_attendance_award", {
    p_result_id: resultId, p_review_status: status, p_reason: reason?.trim() || null,
  });
  if (error) throw error;
}

export async function issueShiftAttendanceAwardCertificate(input: { resultId: string; signatoryName: string; signatoryDesignation: string }) {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("issue_shift_attendance_award_certificate", {
    p_result_id: input.resultId, p_signatory_name: input.signatoryName.trim(),
    p_signatory_designation: input.signatoryDesignation.trim(),
  });
  if (error) throw error;

  const issued = (Array.isArray(data) ? data[0] : data) as {
    certificate_id: string; certificate_number: string; certificate_title: string; issued_at: string; attendance_percentage: number;
  } | null;
  if (!issued?.certificate_id || !issued.certificate_number) {
    throw new Error("The database did not confirm certificate issuance. No success has been reported.");
  }

  // Verify persistence before telling the administrator that issuance succeeded.
  const { data: saved, error: verifyError } = await client.from("certificates")
    .select("id,certificate_number,status,issued_at,attendance_award_result_id")
    .eq("id", issued.certificate_id)
    .eq("attendance_award_result_id", input.resultId)
    .maybeSingle();
  if (verifyError) {
    throw new Error("The issuance request returned a certificate, but the saved record could not be verified: " + verifyError.message);
  }
  if (!saved || saved.status !== "issued" || saved.certificate_number !== issued.certificate_number) {
    throw new Error("The certificate was not found in the saved issued-certificate records. Please refresh and check the award register.");
  }
  return issued;
}

export async function getLatestShiftAwardRun(periodId: string): Promise<{ id: string; calculated_at: string; result_count: number } | null> {
  const { data, error } = await getSupabaseClient().from("attendance_award_runs")
    .select("id,calculated_at,result_count").eq("award_period_id", periodId)
    .order("calculated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data ?? null;
}
