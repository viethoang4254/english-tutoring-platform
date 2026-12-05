"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { MeetingAccess } from "../course/meeting-access";
import { useEffect, useState } from "react";
import { useSession } from "../auth/session-provider";
import { apiRequest, ApiRequestError } from "../../lib/api";
import { dashboardTimeZone, dayKey, monthDays, shiftDay, shiftMonth, occursOn } from "./calendar-dates";
import styles from "./student-dashboard.module.css";
import schedule from "./student-schedule.module.css";

export type StudentCalendarSession = {
  id: string; courseId: string; courseTitle: string; teacherDisplayName: string;
  sessionNumber: number; title: string | null; startsAt: string; endsAt: string;
  timezone: string; status: "SCHEDULED" | "CANCELLED"; rescheduled: boolean;
};
type CalendarPage = { items: StudentCalendarSession[]; page: number; size: number; hasNext: boolean };
const dateFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: dashboardTimeZone, weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: dashboardTimeZone, hour: "2-digit", minute: "2-digit", hour12: false });
const monthFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: dashboardTimeZone, month: "long", year: "numeric" });

export async function readStudentSessions(token: string, fromDay: string, untilDay: string, signal: AbortSignal) {
  const items: StudentCalendarSession[] = [];
  const ids = new Set<string>();
  await Promise.resolve();
  for (let page = 0; ; page++) {
    signal.throwIfAborted();
    const query = new URLSearchParams({ from: fromDay + "T00:00:00+07:00", to: untilDay + "T00:00:00+07:00", page: String(page), size: "100" });
    const response = await apiRequest<CalendarPage>(`/student/calendar/sessions?${query}`, {
      credentials: "omit", cache: "no-store", headers: {Authorization: `Bearer ${token}`}, signal,
    });
    if (!response || response.page !== page || response.size !== 100 || !Array.isArray(response.items)
        || typeof response.hasNext !== "boolean" || (response.hasNext && response.items.length !== 100)) throw new Error("Invalid calendar page");
    for (const item of response.items) {
      if (ids.has(item.id)) throw new Error("Calendar changed during pagination");
      ids.add(item.id); items.push(item);
    }
    if (!response.hasNext) return items;
  }
}

export function StudentCalendar({overview=false}:{overview?:boolean}) {
  const { session, clearSession } = useSession();
  const [now] = useState(() => new Date());
  const today = dayKey(now);
  const [initialDay] = useState(() => {
    const day = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("day");
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return today;
    const date = new Date(day + "T12:00:00Z");
    return Number.isFinite(date.getTime()) && dayKey(date) === day ? day : today;
  });
  const [month, setMonth] = useState(initialDay.slice(0, 7));
  const [selected, setSelected] = useState(initialDay);
  const calendar = useQuery<StudentCalendarSession[]>({
    queryKey: ["student-calendar", session?.account.id, month],
    enabled: !!session,
    gcTime: 0,
    retry: false,
    refetchInterval: query => !query.state.error && month >= today.slice(0, 7) ? 15_000 : false,
    queryFn: ({ signal }) => {
      const days = monthDays(month);
      return readStudentSessions(session!.accessToken, days[0], shiftDay(days[days.length - 1], 1), signal);
    },
  });
  useEffect(() => {
    if (calendar.error instanceof ApiRequestError && calendar.error.status === 401) clearSession();
  }, [calendar.error, clearSession]);
  const loading = calendar.isPending;
  const error = !calendar.error ? undefined : calendar.error instanceof ApiRequestError && calendar.error.status === 403 ? "denied" : "unavailable";
  const sessions = !error && session ? calendar.data ?? [] : [];
  const selectedSessions = sessions.filter(session => occursOn(session, selected));
  const upcoming = sessions.filter(session => session.status === "SCHEDULED" && new Date(session.startsAt) > now).slice(0, 3);
  function selectDay(day: string) {
    setSelected(day);
    if (!day.startsWith(month)) setMonth(day.slice(0, 7));
  }
  function navigateMonth(offset: number) { selectDay(shiftMonth(month, offset) + "-01"); }
  if(overview)return <section className={styles.overviewSessions} aria-label="Lịch học đã đăng ký">
    <div className={styles.sectionHeading}><div><h2>Buổi học sắp tới</h2><p className={styles.muted}>{monthFormat.format(new Date(month+"-01T12:00:00Z"))}</p></div><button className="ui-button ui-button-secondary" disabled={calendar.isFetching} onClick={()=>void calendar.refetch()}>Tải lại lịch học</button></div>
    {loading?<p role="status">Đang tải lịch học…</p>:error?<div role="alert"><p>{error==="denied"?"Tài khoản không có quyền xem lịch học.":"Không thể tải lịch học. Vui lòng thử lại."}</p>{error!=="denied"&&<button className="ui-button ui-button-secondary" disabled={calendar.isFetching} onClick={()=>void calendar.refetch()}>Thử lại lịch học</button>}</div>:upcoming.length?<div>{upcoming.map(item=><article className={styles.overviewLesson} key={item.id}><span className={styles.dateBadge}>{new Date(item.startsAt).toLocaleDateString("vi-VN",{timeZone:dashboardTimeZone,day:"2-digit",month:"2-digit"})}</span><div><h3>{item.title||`Buổi ${item.sessionNumber}`}</h3><p>{item.courseTitle} · {item.teacherDisplayName}</p><p>{timeFormat.format(new Date(item.startsAt))} – {timeFormat.format(new Date(item.endsAt))}</p><span className={styles.pill}>{item.rescheduled?"Đã đổi lịch":"Đã lên lịch"}</span></div><Link className="ui-button ui-button-secondary" href={`/student/dashboard/schedule?day=${dayKey(item.startsAt)}#session-${item.id}`}>Xem buổi học</Link></article>)}</div>:<div className={styles.empty} role="status"><strong>Chưa có buổi học sắp tới trong kỳ lịch này.</strong><p>Xem lịch học để chọn thời gian khác.</p></div>}
    <Link className={styles.overviewFooter} href="/student/dashboard/schedule">Xem lịch học đầy đủ</Link>
  </section>;
  const monthLabel = monthFormat.format(new Date(month + "-01T12:00:00Z"));
  const labelDate = (day: string) => dateFormat.format(new Date(day + "T12:00:00Z"));
  return <section className={schedule.page} aria-label="Lịch học đã đăng ký">
    <header className={schedule.heading}>
      <div><h2 id="calendar-title">Lịch học của tôi</h2><p>Giờ Việt Nam (UTC+7)</p></div>
      <button className="ui-button ui-button-secondary" disabled={calendar.isFetching} onClick={() => void calendar.refetch()}>Tải lại lịch học</button>
    </header>
    {loading && <p role="status">Đang tải lịch học…</p>}
    {error && <div className={schedule.message} role="alert">
      <p>{error === "denied" ? "Tài khoản không có quyền xem lịch học." : "Không thể tải lịch học. Vui lòng thử lại."}</p>
      {error !== "denied" && <button className="ui-button ui-button-secondary" disabled={calendar.isFetching} onClick={() => void calendar.refetch()}>Thử lại lịch học</button>}
    </div>}
    <div className={schedule.layout}>
      <section id="lich-hoc" className={schedule.sheet} aria-labelledby="calendar-title">
        <div className={schedule.toolbar}>
          <h3 aria-live="polite">{monthLabel}</h3>
          <div>
            <button type="button" onClick={() => selectDay(today)}>Hôm nay</button>
            <button type="button" aria-label="Tháng trước" onClick={() => navigateMonth(-1)}>‹</button>
            <button type="button" aria-label="Tháng sau" onClick={() => navigateMonth(1)}>›</button>
          </div>
        </div>
        <div className={schedule.weekdays} aria-hidden="true">{["T2","T3","T4","T5","T6","T7","CN"].map(day => <span key={day}>{day}</span>)}</div>
        <div aria-busy={loading} className={schedule.grid} role="group" aria-label="Các ngày trong tháng">
          {monthDays(month).map(day => {
            const items = sessions.filter(session => occursOn(session, day));
            return <button type="button" key={day} className={schedule.day} data-outside={!day.startsWith(month)}
              aria-pressed={selected === day} aria-current={day === today ? "date" : undefined}
              aria-label={labelDate(day) + (items.length ? ", " + items.length + " buổi học" : ", không có buổi học")}
              onClick={() => selectDay(day)}>
              <span className={schedule.dayNumber}>{Number(day.slice(-2))}</span>
              <span className={schedule.events} aria-hidden="true">
                {items.slice(0, 2).map(item => <span key={item.id} data-cancelled={item.status === "CANCELLED"}>
                  {timeFormat.format(new Date(item.startsAt))}
                </span>)}
                {items.length > 2 && <small>+{items.length - 2}</small>}
              </span>
            </button>;
          })}
        </div>
        <div className={schedule.legend}><span>Có buổi học</span><span>Đã hủy</span></div>
        {!loading && !error && <div id="calendar-day-details" className={schedule.details} aria-live="polite">
          <h3>{labelDate(selected)}</h3>
          {selectedSessions.length ? selectedSessions.map(session => <SessionCard key={session.id} session={session} />)
            : <p className={schedule.muted}>{sessions.length ? "Không có buổi học trong ngày này." : <>Chưa có buổi học trong kỳ lịch này. <Link href="/student/enrollments">Xem khóa học của tôi</Link></>}</p>}
        </div>}
      </section>
      <aside className={schedule.sheet} aria-labelledby="upcoming-title">
        <div className={schedule.asideHeading}><h2 id="upcoming-title">Sắp diễn ra</h2><p>{monthLabel}</p></div>
        {error ? <p className={schedule.muted}>Chưa thể tải các buổi sắp tới.</p> : !loading && (upcoming.length
          ? <ul className={schedule.upcoming}>
            {upcoming.map(item => <li key={item.id}>
              <time className={schedule.dateBadge} dateTime={item.startsAt}>
                {dayKey(item.startsAt).slice(8)}<small>thg {Number(dayKey(item.startsAt).slice(5, 7))}</small>
              </time>
              <div><strong>{item.title || `Buổi ${item.sessionNumber}`}</strong><p>{item.courseTitle}</p>
                <p>{timeFormat.format(new Date(item.startsAt))} – {timeFormat.format(new Date(item.endsAt))}</p>
                <span className={schedule.pill}>{item.rescheduled ? "Đã đổi lịch" : "Đã lên lịch"}</span>
                <button className={schedule.textButton} type="button" onClick={() => {
                  selectDay(dayKey(item.startsAt));
                  document.getElementById("calendar-day-details")?.scrollIntoView({block:"nearest"});
                }}>Xem trong lịch →</button>
              </div>
            </li>)}
          </ul> : <p className={schedule.muted}>Không có buổi học sắp tới trong kỳ lịch đang xem.</p>)}
      </aside>
    </div>
  </section>;
}

function SessionCard({ session }: { session: StudentCalendarSession }) {
  const { session: auth } = useSession();
  const cancelled = session.status === "CANCELLED";
  return <article id={`session-${session.id}`} className={schedule.session}>
    <div className={schedule.sessionTime}>
      <time dateTime={session.startsAt}>{timeFormat.format(new Date(session.startsAt))}</time>
      <time dateTime={session.endsAt}>{timeFormat.format(new Date(session.endsAt))}</time>
    </div>
    <div className={schedule.sessionInfo}>
      <p>{session.courseTitle}</p>
      <h4>{session.title || `Buổi ${session.sessionNumber}`}</h4>
      <p>{session.teacherDisplayName} · Buổi {session.sessionNumber}</p>
      <span className={schedule.pill} data-cancelled={cancelled}>{cancelled ? "Đã hủy" : session.rescheduled ? "Đã đổi lịch" : "Đã lên lịch"}</span>
    </div>
    <div className={schedule.actions}>
      <Link className="ui-button ui-button-secondary" href={`/student/dashboard/courses/${session.courseId}`}>Xem khóa học</Link>
      {cancelled ? <button className="ui-button ui-button-secondary" disabled>Buổi học đã hủy</button>
        : <MeetingAccess key={`${auth?.accessToken}:${session.id}:${session.startsAt}`} endpoint={`/student/sessions/${session.id}/join`} />}
    </div>
  </article>;
}
