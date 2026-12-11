import { getSupabaseClient } from "../lib/supabase";
import { listInstitutionInstructors, type InstitutionInstructor } from "./institutionWorkspaceService";

export type SectionAssignmentStatus = "active" | "inactive";
export type SectionAssignmentRole = "lead" | "assistant";
export type SectionInstructorAssignment = {
  id: string;
  organisation_id: string;
  batch_id: string;
  instructor_profile_id: string;
  assignment_role: SectionAssignmentRole;
  status: SectionAssignmentStatus;
  starts_on: string;
  ends_on: string | null;
  notes: string | null;
  created_at: string;
};
export type AssignmentSectionOption = {
  id: string;
  batch_code: string;
  display_name: string;
  course_id: string;
  academic_period_id: string;
  status: "planned" | "active" | "completed" | "cancelled" | "archived";
};
export type AssignmentCourseOption = { id: string; code: string; title: string };
export type AssignmentPeriodOption = { id: string; name: string; code: string };
export type InstructorAssignmentWorkspace = {
  assignments: SectionInstructorAssignment[];
  sections: AssignmentSectionOption[];
  courses: AssignmentCourseOption[];
  periods: AssignmentPeriodOption[];
  instructors: InstitutionInstructor[];
};

export async function listInstructorAssignmentWorkspace(accessToken: string): Promise<InstructorAssignmentWorkspace> {
  const supabase = getSupabaseClient();
  const [assignmentResult, sectionResult, courseResult, periodResult, instructors] = await Promise.all([
    supabase.from("batch_instructors").select("id,organisation_id,batch_id,instructor_profile_id,assignment_role,status,starts_on,ends_on,notes,created_at").order("created_at", { ascending: false }),
    supabase.from("training_batches").select("id,batch_code,display_name,course_id,academic_period_id,status").order("created_at", { ascending: false }),
    supabase.from("courses").select("id,code,title").order("title"),
    supabase.from("academic_periods").select("id,name,code").order("starts_on", { ascending: false }),
    listInstitutionInstructors(accessToken),
  ]);
  if (assignmentResult.error) throw assignmentResult.error;
  if (sectionResult.error) throw sectionResult.error;
  if (courseResult.error) throw courseResult.error;
  if (periodResult.error) throw periodResult.error;
  return {
    assignments: (assignmentResult.data ?? []) as SectionInstructorAssignment[],
    sections: (sectionResult.data ?? []) as AssignmentSectionOption[],
    courses: (courseResult.data ?? []) as AssignmentCourseOption[],
    periods: (periodResult.data ?? []) as AssignmentPeriodOption[],
    instructors,
  };
}

export type ManageSectionInstructorAssignmentInput = {
  p_action: "create" | "set_status";
  p_assignment_id?: string;
  p_batch_id?: string;
  p_instructor_profile_id?: string;
  p_assignment_role?: SectionAssignmentRole;
  p_starts_on?: string | null;
  p_ends_on?: string | null;
  p_status?: SectionAssignmentStatus;
};

export async function manageSectionInstructorAssignment(input: ManageSectionInstructorAssignmentInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("manage_batch_instructor_assignment", input);
  if (error) throw error;
  if (typeof data !== "string") throw new Error("The instructor-assignment operation did not return a valid record ID.");
  return data;
}
