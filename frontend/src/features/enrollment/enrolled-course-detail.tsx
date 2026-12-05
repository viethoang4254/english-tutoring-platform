"use client";

import {Activity, useEffect, useState, type KeyboardEvent, type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {apiRequest, ApiRequestError} from "../../lib/api";
import type {Session} from "../auth/browser-api";
import {useSession} from "../auth/session-provider";
import {CourseRoadmap} from "../course/public-detail-content";
import {MeetingAccess} from "../course/meeting-access";
import {courseDate, type PublicCourseDetail} from "../course/public-courses";
import {dashboardTimeZone, dayKey, shiftMonth} from "../student/calendar-dates";
import {readStudentSessions} from "../student/student-calendar";
import {statusLabel, type Enrollment} from "./enrollment";
import {StudentAssignments} from "./student-assignments";
import {CourseIcon} from "./course-icon";
import styles from "./enrolled-course-detail.module.css";

const monthLabel = new Intl.DateTimeFormat("vi-VN", {month:"long", year:"numeric", timeZone:dashboardTimeZone});
const dateLabel = new Intl.DateTimeFormat("vi-VN", {weekday:"short", day:"2-digit", month:"2-digit", year:"numeric", timeZone:dashboardTimeZone});
const timeLabel = new Intl.DateTimeFormat("vi-VN", {hour:"2-digit", minute:"2-digit", hour12:false, timeZone:dashboardTimeZone});
const weekdayLabel = new Intl.DateTimeFormat("vi-VN", {weekday:"short", timeZone:dashboardTimeZone});

const tabs = [
  {id: "learning", label: "Học tập", icon: "book"},
  {id: "assignments", label: "Bài tập", icon: "file"},
  {id: "payment", label: "Học phí & Thanh toán", icon: "card"},
] as const;
export type CourseTab = typeof tabs[number]["id"];

export function EnrolledCourseDetail({session, row, tab, onTabChange, children}: {
  session:Session; row:Enrollment; tab:CourseTab; onTabChange:(tab:CourseTab)=>void; children:ReactNode;
}) {
  const detail = useQuery({
    queryKey: ["enrolled-course-overview", row.courseId],
    retry: false,
    queryFn: async ({signal}) => {
      const value = await apiRequest<PublicCourseDetail>(`/public/courses/${encodeURIComponent(row.courseId)}`, {credentials:"omit", cache:"no-store", signal});
      if (!value || value.course?.id !== row.courseId) throw new Error("Course mismatch");
      return value;
    },
  });
  const course = detail.data?.course, outline = detail.data?.outline;
  const paymentFirst = row.status === "PENDING";
  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (index + 1) % tabs.length; break;
      case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
    onTabChange(tabs[next].id);
  }
  return <div className={styles.learning}>
    <div className={styles.masthead}>
      <header className={styles.heading}>
        <div className={styles.identity}>
          <div className={styles.meta}>
            {course?.category?.name && <span className={styles.category}><CourseIcon name="book"/>{course.category.name}</span>}
            <span className={styles.badge} data-status={row.status}>{statusLabel[row.status]}</span>
          </div>
          <h1>{row.courseTitle}</h1>
          {course && <p className={styles.teacher}><CourseIcon name="person"/> Gia sư <strong>{course.teacher.fullName}</strong></p>}
        </div>
        {course && <dl className={styles.facts}>
          <div><dt><CourseIcon name="layers"/>Thời lượng</dt><dd>{course.sessionCount} buổi</dd></div>
          <div><dt><CourseIcon name="calendar"/>Khai giảng dự kiến</dt><dd>{courseDate(course.plannedStartDate)}</dd></div>
        </dl>}
      </header>
      <div className={styles.tabs} role="tablist" aria-label="Nội dung khóa học của tôi">
        {tabs.map(({id, label, icon}, index) => <button key={id} id={`tab-${id}`} type="button" role="tab"
          aria-controls={`panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
          onClick={() => onTabChange(id)} onKeyDown={event => navigateTabs(event, index)}><CourseIcon name={icon}/>{label}</button>)}
      </div>
    </div>
    <div role="tabpanel" id="panel-learning" aria-labelledby="tab-learning" hidden={tab !== "learning"} tabIndex={0}>
    {tab === "learning" && <div className={styles.sections}>
    <div className={styles.curriculum}>
    <section id="tong-quan" aria-labelledby="tieu-de-tong-quan" className={`${styles.card} ${styles.overview}`}>
      <h2 id="tieu-de-tong-quan">Tổng quan khóa học</h2>
      {detail.isPending ? <p role="status">Đang tải thông tin khóa học…</p> : detail.isError ?
        detail.error instanceof ApiRequestError && detail.error.status===404 ? <p>Thông tin công khai của khóa học hiện không còn khả dụng.</p> :
          <div role="alert"><p>Chưa tải được thông tin khóa học.</p><button className="ui-button ui-button-secondary" onClick={()=>void detail.refetch()}>Thử lại thông tin khóa học</button></div>
        : <><p>{outline?.introduction?.trim() || course?.description}</p>{outline?.objectives?.trim() && <div className={styles.goal}><CourseIcon name="score"/><div><h3>Mục tiêu học tập</h3><p>{outline.objectives}</p></div></div>}</>}
    </section>
    <section id="lo-trinh" aria-labelledby="tieu-de-lo-trinh" className={`${styles.card} ${styles.roadmap}`}>
      <h2 id="tieu-de-lo-trinh">Lộ trình khóa học</h2>
      {detail.isPending ? <p role="status">Đang tải lộ trình…</p> : detail.isError ? <p>Chưa thể hiển thị lộ trình của khóa học.</p> : <CourseRoadmap stages={outline?.stages??[]}/>}
    </section>
    </div>
    <section id="lich-hoc" aria-labelledby="tieu-de-lich-hoc" className={`${styles.card} ${styles.agenda}`}>
      <h2 id="tieu-de-lich-hoc"><CourseIcon name="calendar"/>Lịch học của khóa</h2>
      {row.status==="ACTIVE" ? <CourseSessions key={row.id} session={session} courseId={row.courseId} start={course?.plannedStartDate}/> :
        <p>{row.status==="PENDING" ? "Lịch học và Google Meet sẽ mở khi thanh toán được xác nhận và ghi danh có hiệu lực." : "Ghi danh hiện không có quyền tham gia lớp."}</p>}
    </section>
    </div>}
    </div>
    <div role="tabpanel" id="panel-assignments" aria-labelledby="tab-assignments" hidden={tab !== "assignments"} tabIndex={0}>
    {/* Keep unsaved answers in memory while the inactive assignment panel suspends its private reads. */}
    <Activity mode={tab === "assignments" ? "visible" : "hidden"}>
    <section aria-label="Bài tập">
      {row.status === "ACTIVE"
        ? <StudentAssignments key={session.account.id + "/" + row.id} session={session} enrollment={row} />
        : <div className={styles.locked}><CourseIcon name="lock"/><div><h2>Bài tập</h2><p>{paymentFirst ? "Bài tập sẽ mở khi thanh toán được xác nhận và ghi danh có hiệu lực." : "Ghi danh hiện không có quyền xem bài tập."}</p></div></div>}
    </section>
    </Activity>
    </div>
    <div role="tabpanel" id="panel-payment" aria-labelledby="tab-payment" hidden={tab !== "payment"} tabIndex={0}>
      {tab === "payment" && children}
    </div>
  </div>;
}

function CourseSessions({session, courseId, start}: {session:Session; courseId:string; start?:string}) {
  const {clearSession} = useSession();
  const [today] = useState(()=>dayKey(new Date()).slice(0,7));
  const [selected, setSelected] = useState<string>();
  const startMonth = start?.slice(0,7);
  const month = selected ?? (startMonth && startMonth > today ? startMonth : today);
  const sessions = useQuery({
    queryKey: ["student-course-sessions", session.account.id, courseId, month],
    gcTime: 0, retry: false,
    queryFn: async ({signal}) => (await readStudentSessions(session.accessToken, month+"-01", shiftMonth(month,1)+"-01", signal)).filter(item=>item.courseId===courseId),
  });
  useEffect(()=>{
    if (sessions.error instanceof ApiRequestError && sessions.error.status===401) clearSession();
  },[sessions.error,clearSession]);
  return <>
    <div className={styles.dateControls}>
      <strong aria-live="polite">{monthLabel.format(new Date(month+"-01T12:00:00Z"))}</strong>
      <div><button type="button" aria-label="Tháng trước" onClick={()=>setSelected(shiftMonth(month,-1))}><CourseIcon name="arrowLeft"/></button>
        <button type="button" aria-label="Tháng sau" onClick={()=>setSelected(shiftMonth(month,1))}><CourseIcon name="arrowRight"/></button></div>
    </div>
    {sessions.isPending ? <p role="status">Đang tải lịch học…</p> : sessions.isError ? <div role="alert">
      <p>{sessions.error instanceof ApiRequestError && sessions.error.status===403 ? "Bạn không có quyền xem lịch học này." : "Chưa tải được lịch học."}</p>
      <button className="ui-button ui-button-secondary" onClick={()=>void sessions.refetch()}>Thử lại lịch học</button>
    </div> : sessions.data.length ? <><ol className={styles.sessions}>{sessions.data.map(item=><li key={item.id}>
      <time className={styles.dateTile} dateTime={dayKey(item.startsAt)} aria-label={dateLabel.format(new Date(item.startsAt))}>
        <span>{weekdayLabel.format(new Date(item.startsAt))}</span><strong>{dayKey(item.startsAt).slice(-2)}</strong>
      </time>
      <div className={styles.sessionInfo}>{item.title && <span className={styles.number}>Buổi {item.sessionNumber}</span>}<h3>{item.title || `Buổi học ${item.sessionNumber}`}</h3>
        <p><time dateTime={item.startsAt}>{timeLabel.format(new Date(item.startsAt))}</time>{" – "}
          <time dateTime={item.endsAt}>{dayKey(item.startsAt)!==dayKey(item.endsAt) && dateLabel.format(new Date(item.endsAt))+" · "}{timeLabel.format(new Date(item.endsAt))}</time></p>
        {item.rescheduled && <span>Đã đổi lịch</span>}
        {item.status==="SCHEDULED" ? <MeetingAccess endpoint={`/student/sessions/${item.id}/join`}/> : <span>Đã hủy</span>}
      </div>
    </li>)}</ol><p className={styles.timezone}>Giờ Việt Nam (GMT+7)</p></> : <p>Không có buổi học của khóa trong tháng này.</p>}
  </>;
}
