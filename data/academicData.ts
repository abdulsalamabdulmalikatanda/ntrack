/** Shared academic directory seed records. Stable IDs, not display names, are used for relationships. These remain demo data until backend persistence is connected. */
export interface AcademicCourse { id:string; code:string; name:string; programmeCode:string; academicPeriod:string; status:"Active"|"Draft"|"Completed"; instructorName:string; enrolmentLabel:string; }
export interface AcademicStudent { id:string; studentNumber:string; name:string; programmeCode:string; status:"Active"|"Pending"|"Suspended"; attendanceLabel:string; }
export interface AcademicInstructor { id:string; staffId:string; name:string; email:string; department:string; status:"Active"|"Invited"|"Suspended"; }
export const initialAcademicCourses:AcademicCourse[]=[
{id:"COURSE-CSC-201",code:"CSC-201",name:"Computer Studies",programmeCode:"PRG-001",academicPeriod:"2026/2027",status:"Active",instructorName:"Dr. Maya Chen",enrolmentLabel:"42 students"},
{id:"COURSE-BUS-105",code:"BUS-105",name:"Business Fundamentals",programmeCode:"PRG-002",academicPeriod:"2026/2027",status:"Active",instructorName:"James Okafor",enrolmentLabel:"38 students"},
{id:"COURSE-DES-110",code:"DES-110",name:"Design Principles",programmeCode:"PRG-003",academicPeriod:"2026/2027",status:"Active",instructorName:"Amara Bello",enrolmentLabel:"31 students"},
{id:"COURSE-MAT-203",code:"MAT-203",name:"Applied Mathematics",programmeCode:"PRG-001",academicPeriod:"2026/2027",status:"Active",instructorName:"Dr. Maya Chen",enrolmentLabel:"36 students"}];
export const initialAcademicStudents:AcademicStudent[]=[
{id:"STUDENT-ONT-26-001",studentNumber:"ONT-26-001",name:"Amelia Kim",programmeCode:"PRG-001",status:"Active",attendanceLabel:"94.8%"},
{id:"STUDENT-ONT-26-002",studentNumber:"ONT-26-002",name:"Jordan Davis",programmeCode:"PRG-002",status:"Active",attendanceLabel:"91.2%"},
{id:"STUDENT-ONT-26-003",studentNumber:"ONT-26-003",name:"Sofia Nguyen",programmeCode:"PRG-003",status:"Pending",attendanceLabel:"—"},
{id:"STUDENT-ONT-26-004",studentNumber:"ONT-26-004",name:"Noah Williams",programmeCode:"PRG-001",status:"Active",attendanceLabel:"87.6%"},
{id:"STUDENT-ONT-26-005",studentNumber:"ONT-26-005",name:"Leila Hassan",programmeCode:"PRG-002",status:"Suspended",attendanceLabel:"82.1%"}];
export const initialAcademicInstructors:AcademicInstructor[]=[
{id:"INSTRUCTOR-INS-048",staffId:"INS-048",name:"Dr. Maya Chen",email:"maya.chen@northbridge.edu",department:"Computer Studies",status:"Active"},
{id:"INSTRUCTOR-INS-052",staffId:"INS-052",name:"James Okafor",email:"james.okafor@northbridge.edu",department:"Business Studies",status:"Active"},
{id:"INSTRUCTOR-INS-061",staffId:"INS-061",name:"Amara Bello",email:"amara.bello@northbridge.edu",department:"Design Studies",status:"Active"},
{id:"INSTRUCTOR-INS-064",staffId:"INS-064",name:"Samuel Reed",email:"samuel.reed@northbridge.edu",department:"Mathematics",status:"Invited"}];
