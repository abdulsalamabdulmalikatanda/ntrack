/**
 * NTrack training-batch domain model.
 *
 * This is the foundation for replacing course Sections with named Training Batches.
 * It is intentionally separate from the current demo pages until the migration is
 * wired through enrolments, instructor assignments, timetable, sessions and attendance.
 */

export type TrainingShiftStatus = "Active" | "Inactive";

export interface TrainingShift {
  /** Stable institution-wide identifier, e.g. SHIFT-MORNING. */
  id: string;
  name: string;
  code: string;
  /** Default times used when creating a batch timetable; timetable entries may vary. */
  defaultStartTime: string;
  defaultEndTime: string;
  status: TrainingShiftStatus;
  isSystemDefault?: boolean;
}

export type TrainingBatchStatus = "Active" | "Inactive" | "Archived";

export interface TrainingBatch {
  /** Unique identity; never use the display name as a foreign key. */
  id: string;
  name: string;
  courseCode: string;
  academicPeriod: string;
  shiftId: string;
  status: TrainingBatchStatus;
  capacity?: number;
  createdAt?: string;
}

export type BatchInstructorRole = "Lead instructor" | "Instructor" | "Assistant";

export interface TrainingBatchInstructorAssignment {
  id: string;
  batchId: string;
  instructorId: string;
  role: BatchInstructorRole;
  status: "Active" | "Inactive";
}

export type BatchEnrolmentStatus = "Pending" | "Active" | "Transferred" | "Withdrawn" | "Completed";

export interface TrainingBatchEnrolment {
  id: string;
  studentId: string;
  batchId: string;
  status: BatchEnrolmentStatus;
  enrolledAt: string;
  /** Set when the student leaves this batch; history is retained. */
  endedAt?: string;
  /** Links a transfer to the previous enrolment without rewriting its history. */
  transferredFromEnrolmentId?: string;
}

/**
 * Example institution-wide shift definitions for the initial setup experience.
 * These are defaults, not hard timetable restrictions. Super Admin configuration
 * will own the live values once the shift-management UI is connected.
 */
export const initialTrainingShifts: TrainingShift[] = [
  {
    id: "SHIFT-MORNING",
    name: "Morning Session",
    code: "MORNING",
    defaultStartTime: "09:00",
    defaultEndTime: "12:00",
    status: "Active",
    isSystemDefault: true,
  },
  {
    id: "SHIFT-AFTERNOON",
    name: "Afternoon Session",
    code: "AFTERNOON",
    defaultStartTime: "13:00",
    defaultEndTime: "16:00",
    status: "Active",
    isSystemDefault: true,
  },
  {
    id: "SHIFT-EVENING",
    name: "Evening Session",
    code: "EVENING",
    defaultStartTime: "17:00",
    defaultEndTime: "20:00",
    status: "Active",
    isSystemDefault: true,
  },
];

/** New batch records will be created through the Admin Training Batches workspace. */
export const initialTrainingBatches: TrainingBatch[] = [];

/** Batch/instructor links are separate so a batch can support multiple instructors. */
export const initialBatchInstructorAssignments: TrainingBatchInstructorAssignment[] = [];

/** Enrolments reference batch IDs, allowing one active batch per course per student. */
export const initialTrainingBatchEnrolments: TrainingBatchEnrolment[] = [];
