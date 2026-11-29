"use client";
import {EnrollmentPayment} from "./enrollment-payment";
import {CourseIcon} from "./course-icon";
import {EnrolledCourseDetail, type CourseTab} from "./enrolled-course-detail";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { authorized, type Session } from "../auth/browser-api";
import { useSession } from "../auth/session-provider";
import { type PublicCourseDetail, tuitionLabel } from "../course/public-courses";
import { apiRequest, ApiRequestError } from "../../lib/api";
import {formatVietnamDateTime} from "../../lib/vi";
import {privateRequest} from "../receiving/receiving";
import { enrollmentError, enrollmentStatuses, remainingSeconds, statusLabel, type Enrollment, type EnrollmentPage } from "./enrollment";
import styles from "./enrollments.module.css";

function initialTab(status: Enrollment["status"], hash: string): CourseTab {
  if (hash === "#bai-tap") return "assignments";
  if (hash === "#thanh-toan") return "payment";
  if (["#lich-hoc", "#lo-trinh", "#tong-quan"].includes(hash)) return "learning";
  return status === "PENDING" ? "payment" : "learning";
}

export function StudentEnrollments({ session, enrollmentId, status = null }: { session: Session; enrollmentId: string | null; status?: Enrollment["status"] | null }) {
  const { clearSession } = useSession();
  const [page, setPage] = useState(0), [attempt, setAttempt] = useState(0);
  const listPath = `/student/enrollments?page=${page}&size=20${status ? `&status=${status}` : ""}`;
  const [data, setData] = useState<EnrollmentPage | null>(null);
  const [tab, setTab] = useState<CourseTab | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [success, setSuccess] = useState("");
  const [blocked, setBlocked] = useState(false), [now, setNow] = useState(0);
  const [cancel, setCancel] = useState<Enrollment | null>(null);
  const flight = useRef(false), alive = useRef(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const onEnrollmentRead = useCallback((snapshot: Enrollment) => {
    setData(current => current && {...current, items: current.items.map(row =>
      row.id === snapshot.id && row.courseId === snapshot.courseId ? snapshot : row)});
  }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { const tick = () => setNow(Date.now()); tick(); const timer = setInterval(tick, 1000); return () => clearInterval(timer); }, []);
  useEffect(() => { if (cancel) dialog.current?.showModal(); else dialog.current?.close(); }, [cancel]);
  useEffect(() => {
    const controller = new AbortController();
    const current = () => !controller.signal.aborted;
    async function load() {
      setLoading(true); setData(null); setError("");
      try {
        if (enrollmentId !== null && !/^[1-9][0-9]*$/.test(enrollmentId)) throw new ApiRequestError(404, "ENROLLMENT_NOT_FOUND", "Not found");
        const path = "/student/enrollments";
        const request = privateRequest(session.accessToken, AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]));
        const result = enrollmentId ? await apiRequest<Enrollment>(`${path}/${enrollmentId}`, request)
          : await apiRequest<EnrollmentPage>(listPath, request);
        if (!result) throw new Error("Missing enrollment response");
        if (enrollmentId && (result as Enrollment).id !== enrollmentId) throw new Error("Enrollment mismatch");
        if (current()) {
          if (enrollmentId) setTab(currentTab => currentTab ?? initialTab((result as Enrollment).status, window.location.hash));
          setData(enrollmentId ? { items: [result as Enrollment], page: 0, size: 20, hasNext: false } : result as EnrollmentPage);
          setBlocked(false);
        }
      } catch (failure) {
        if (current()) { setError(enrollmentError(failure)); setBlocked(true); if (failure instanceof ApiRequestError && failure.status === 401) clearSession(); }
      } finally { if (current()) setLoading(false); }
    }
    void load(); return () => controller.abort();
  }, [session.accessToken, enrollmentId, listPath, attempt, clearSession]);
  // The payment panel owns its polling. Elsewhere only the enrollment status is needed.
  const watchEnrollment = (!enrollmentId || tab !== "payment") && !loading && !busy && !blocked
    && data?.page === page && data.items.some(row => row.status === "PENDING");
  useEffect(() => {
    if (!watchEnrollment) return;
    const controller = new AbortController();
    const stopAt = performance.now() + 15 * 60_000;
    let timer: ReturnType<typeof setTimeout>, reading = false, delay = 6000;
    function schedule() {
      clearTimeout(timer);
      if (!controller.signal.aborted && !document.hidden && !reading && performance.now() < stopAt) {
        timer = setTimeout(refresh, delay);
      }
    }
    async function refresh() {
      if (controller.signal.aborted || document.hidden || reading || performance.now() >= stopAt) return;
      reading = true;
      try {
        const request = privateRequest(session.accessToken, AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]));
        if (enrollmentId) {
          const fresh = await apiRequest<Enrollment>(`/student/enrollments/${enrollmentId}`, request);
          if (!controller.signal.aborted && fresh?.id === enrollmentId && Object.hasOwn(statusLabel, fresh.status)) onEnrollmentRead(fresh);
        } else {
          const fresh = await apiRequest<EnrollmentPage>(listPath, request);
          if (!controller.signal.aborted && fresh?.page === page && Array.isArray(fresh.items)) setData(fresh);
        }
      } catch (failure) {
        if (!controller.signal.aborted && failure instanceof ApiRequestError && [401,403].includes(failure.status)) {
          setData(null); setBlocked(true); setError(enrollmentError(failure));
          if (failure.status === 401) clearSession();
        }
      } finally {
        reading = false;
        delay = Math.min(30_000, delay * 2);
        schedule();
      }
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {controller.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", schedule);};
  }, [watchEnrollment, enrollmentId, session.accessToken, listPath, page, attempt, clearSession, onEnrollmentRead]);
  function selectTab(next: CourseTab) {
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setTab(next);
  }
  async function mutate(row: Enrollment, action: "renew" | "cancel") {
    if (flight.current || blocked || loading) return;
    flight.current = true; setBusy(true); setError(""); setSuccess(""); setCancel(null);
    try {
      const result = await authorized<Enrollment>(session.accessToken, `/student/enrollments/${row.id}/${action}`, undefined, "POST");
      if (!result || result.id !== row.id) throw new Error("Invalid mutation response");
      if (alive.current) { setSuccess(action === "renew" ? "Đã cập nhật thời hạn giữ chỗ." : "Đã hủy đăng ký."); setAttempt(value => value + 1); }
    } catch (failure) {
      if (alive.current) {
        setError(enrollmentError(failure)); setBlocked(true); setData(null);
        if (failure instanceof ApiRequestError && failure.status === 401) clearSession();
      }
    } finally { flight.current = false; if (alive.current) setBusy(false); }
  }
  return <section className={styles.workspace} aria-label="Quản lý đăng ký">
    {!enrollmentId && <nav className={styles.tabs} aria-label="Lọc khóa học theo trạng thái">
      <Link href="/student/enrollments" aria-current={!status ? "page" : undefined}>Tất cả</Link>
      {enrollmentStatuses.map(value => <Link key={value} href={`/student/enrollments?status=${value}`} aria-current={value === status ? "page" : undefined}>{statusLabel[value]}</Link>)}
    </nav>}
    <div className={enrollmentId ? styles.courseToolbar : styles.toolbar}>
      {enrollmentId
        ? <Link href="/student/enrollments"><CourseIcon name="arrowLeft"/>Khóa học của tôi</Link>
        : (loading || !!data?.items.length || !!error) && <Link className="ui-button ui-button-primary" href="/student/dashboard/courses">Khám phá khóa học</Link>}
      <button className={enrollmentId ? styles.reload : "ui-button ui-button-secondary"} disabled={loading || busy} onClick={() => setAttempt(value => value + 1)}>
        {enrollmentId && <CourseIcon name="refresh"/>}Tải lại đăng ký
      </button>
    </div>
    {success && <p role="status">{success}</p>}
    {error && <p role="alert">{error}</p>}
    {blocked && <p>Vui lòng tải lại đăng ký thành công trước khi tiếp tục. Yêu cầu không được tự động gửi lại.</p>}
    {loading && <p role="status">Đang tải đăng ký…</p>}
    {!loading && data && <>
      {!data.items.length && <div className={styles.empty}>
        <h2>{status ? "Không có khóa học ở trạng thái này." : page === 0 ? "Bạn chưa đăng ký khóa học nào." : "Không có đăng ký trên trang này."}</h2>
        {status ? <Link className="ui-button ui-button-primary" href="/student/enrollments">Xem tất cả đăng ký</Link> : <Link className="ui-button ui-button-primary" href="/student/dashboard/courses">Khám phá khóa học</Link>}
      </div>}
      <div className={styles.cards}>{data.items.map(row => {
        const seconds = remainingSeconds(row, now);
        const expired = row.reservationExpired || (now > 0 && seconds === 0);
        const href = `/student/enrollments?id=${encodeURIComponent(row.id)}`;
        const reservationTime = row.status === "PENDING" && <>
          <p>Hạn giữ chỗ: {row.seatReservedUntil ? <time dateTime={row.seatReservedUntil}>{formatVietnamDateTime(row.seatReservedUntil)}</time> : "Không còn thời hạn hợp lệ"}</p>
          <p>{expired ? "Giữ chỗ đã hết hạn." : now > 0 ? `Còn ${Math.floor(seconds / 60)} phút ${seconds % 60} giây` : "Đang tính thời gian còn lại…"}</p>
        </>;
        const reservationActions = row.status === "PENDING" && <>
          {expired && <button className="ui-button ui-button-primary" disabled={busy || blocked} onClick={() => void mutate(row, "renew")}>Gia hạn giữ chỗ</button>}
          <button className="ui-button ui-button-secondary" disabled={busy || blocked} onClick={() => setCancel(row)}>Hủy đăng ký</button>
        </>;
        const cancellation = <>
          {row.cancelledAt && <p>Đã hủy lúc: <time dateTime={row.cancelledAt}>{formatVietnamDateTime(row.cancelledAt)}</time></p>}
          {row.cancellationReason && <p>Lý do: {row.cancellationReason}</p>}
        </>;
        return enrollmentId
          ? <EnrolledCourseDetail key={row.id} session={session} row={row} tab={tab ?? "learning"} onTabChange={selectTab}>
              <EnrollmentPayment session={session} row={row} expired={expired} now={now} onEnrollmentRead={onEnrollmentRead}>
                {row.status === "PENDING" && <footer className={styles.reservation}>
                  <div>{reservationTime}</div><div className={styles.actions}>{reservationActions}</div>
                </footer>}
                {cancellation}
              </EnrollmentPayment>
            </EnrolledCourseDetail>
          : <article key={row.id} className={styles.card}>
              <div className={styles.cardHeading}><h2><Link className={styles.courseLink} href={href}>{row.courseTitle}</Link></h2><span className={styles.status}>{statusLabel[row.status]}</span></div>
              <CourseSummary key={row.courseId} courseId={row.courseId}/>
              {row.status === "PENDING" && <p>Thanh toán để hoàn tất đăng ký.</p>}
              {reservationTime}{cancellation}
              <div className={styles.actions}>
                <Link className="ui-button ui-button-primary" href={href}>Xem đăng ký</Link>{reservationActions}
              </div>
            </article>;
      })}</div>
      {!enrollmentId && (page>0 || data.hasNext) && <div className={styles.actions} aria-label="Phân trang đăng ký">
        <button disabled={page === 0 || busy} onClick={() => setPage(value => value - 1)}>Trang trước</button>
        <span>Trang {page + 1}</span><button disabled={!data.hasNext || busy} onClick={() => setPage(value => value + 1)}>Trang sau</button>
      </div>}
    </>}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="cancel-enrollment-title" onCancel={() => setCancel(null)}>
      <h2 id="cancel-enrollment-title">Hủy giữ chỗ?</h2><p>Bạn sẽ mất chỗ đã giữ. Chưa hỗ trợ đăng ký lại sau khi hủy.</p>
      <div className={styles.actions}><button autoFocus onClick={() => setCancel(null)}>Giữ đăng ký</button><button disabled={busy} onClick={() => { if (cancel) void mutate(cancel, "cancel"); }}>Xác nhận hủy</button></div>
    </dialog>
  </section>;
}

function CourseSummary({courseId}:{courseId:string}){
  const [course,setCourse]=useState<PublicCourseDetail["course"]>();
  useEffect(()=>{const controller=new AbortController();
    apiRequest<PublicCourseDetail>(`/public/courses/${encodeURIComponent(courseId)}`,{credentials:"omit",cache:"no-store",signal:controller.signal}).then(data=>{if(!controller.signal.aborted&&data?.course?.id===courseId)setCourse(data.course);}).catch(()=>{/* Historical courses may no longer be public; enrollment remains available. */});
    return()=>controller.abort();
  },[courseId]);
  return course?<p className={styles.note}>Gia sư: {course.teacher.fullName} · Học phí hiện tại: {tuitionLabel(course.tuition.amount)}</p>:null;
}
