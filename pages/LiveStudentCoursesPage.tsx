import { useEffect, useMemo, useState } from "react";
import { Badge, Kpi, StateBlock } from "../components/ui";
import { listMyCourseEnrolments, type StudentCourseEnrolment } from "../src/services/studentCoursesService";

const dateLabel = (value: string | null) => value
  ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"))
  : "Ongoing";

export default function LiveStudentCoursesPage() {
  const [items, setItems] = useState<StudentCourseEnrolment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void listMyCourseEnrolments()
      .then(rows => { if (active) setItems(rows); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load your courses."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const courseCount = useMemo(() => new Set(items.map(item => item.course_id)).size, [items]);
  const sectionCount = useMemo(() => new Set(items.map(item => item.batch_id)).size, [items]);

  return <div className="live-workspace">
    <div className="hero-row">
      <div><span className="page-title">My Courses</span><span className="page-subtitle">Your active course enrolments and assigned Sections at OnTells Academy.</span></div>
      <Badge tone="success">Private student view</Badge>
    </div>
    <div className="kpi-grid">
      <Kpi label="Active courses" value={String(courseCount)} change="Unique courses you are enrolled in" icon="book" tone="blue"/>
      <Kpi label="Assigned Sections" value={String(sectionCount)} change="Current active enrolments" icon="users" tone="green"/>
    </div>
    {error && <StateBlock icon="alert" title="Courses could not be loaded" detail={error}/>}
    {loading ? <StateBlock icon="clock" title="Loading your courses" detail="Retrieving your active enrolments from the Academy database."/> :
      items.length === 0 ? <StateBlock icon="book" title="No active course enrolments yet" detail="Your courses will appear here after the Academy approves your registration and enrols you in a Section."/> :
      <div className="live-timetable-grid">
        {items.map(item => <div className="card live-timetable-card" key={item.id}>
          <div className="live-timetable-card__top">
            <div><Badge tone="success">Active enrolment</Badge><h3>{item.course?.title || "Course details unavailable"}</h3><p>{item.course?.code || "Course code pending"} · {item.section?.code || "Section"}</p></div>
            <Badge tone="neutral">{item.section?.status || "Assigned"}</Badge>
          </div>
          {item.course?.description && <p className="page-subtitle">{item.course.description}</p>}
          <div className="live-timetable-details">
            <div><span>Section</span><strong>{item.section?.name || "Details unavailable"}</strong></div>
            <div><span>Academic period</span><strong>{item.academic_period?.name || "Not specified"}</strong></div>
            <div><span>Training shift</span><strong>{item.shift?.name || "Not specified"}</strong></div>
            <div><span>Enrolment starts</span><strong>{dateLabel(item.starts_on)}</strong></div>
            <div><span>Enrolment ends</span><strong>{dateLabel(item.ends_on)}</strong></div>
            <div><span>Section capacity</span><strong>{item.section?.capacity ?? "Not specified"}</strong></div>
            {item.course?.duration_weeks && <div><span>Course duration</span><strong>{item.course.duration_weeks} weeks</strong></div>}
          </div>
        </div>)}
      </div>}
    <p className="page-subtitle">Only active enrolments linked to your signed-in student profile are shown. Changes to enrolments are managed by authorised Academy staff.</p>
  </div>;
}
