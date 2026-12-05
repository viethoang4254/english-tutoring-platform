"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "../../lib/api";
import { authorized, safeMessage, type Session } from "../auth/browser-api";
import { useSession } from "../auth/session-provider";
import { readRosterPayments } from "./roster-payments";
import { TeacherPaymentDialog } from "./teacher-payment-dialog";
import styles from "./teacher-courses.module.css";

type Row = {
  enrollmentId: string;
  studentDisplayName: string;
  studentEmail?: string;
  status: string;
  paymentStatus: string | null;
  attendanceEligible: boolean;
};
type Page = { items: Row[]; page: number; size: number; hasNext: boolean };
const enrollment: Record<string, string> = {
  PENDING: "Chờ kích hoạt", ACTIVE: "Đang học", COMPLETED: "Hoàn thành", CANCELLED: "Đã hủy",
};
const payment: Record<string, string> = {
  PENDING: "Chờ xác nhận thanh toán", CONFIRMED: "Đã thanh toán", EXPIRED: "Hết hạn", CANCELLED: "Đã hủy",
};
const pageSize = 20;

async function readRoster(token: string, courseId: string, page: number) {
  const data = await authorized<Page>(token, `/teacher/courses/${courseId}/enrollments?page=${page}&size=${pageSize}`);
  if (!data || data.page !== page || data.size !== pageSize || typeof data.hasNext !== "boolean"
    || !Array.isArray(data.items) || !data.items.every(row => row
      && typeof row.enrollmentId === "string" && typeof row.studentDisplayName === "string"
      && (row.studentEmail === undefined || typeof row.studentEmail === "string")
      && Object.hasOwn(enrollment, row.status)
      && (row.paymentStatus === null || Object.hasOwn(payment, row.paymentStatus))
      && typeof row.attendanceEligible === "boolean")) {
    throw new Error("Invalid roster");
  }
  return data;
}

type Props = { courseId: string; courseName: string; courseStatus: string; session: Session; onConfirmed: () => void };

export function CourseRoster({courseId, courseName, courseStatus, session, onConfirmed}: Props) {
  const { clearSession } = useSession();
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const [opened, setOpened] = useState<{ enrollmentId: string; paymentId: string } | null>(null);
  const [now, setNow] = useState(Date.now);
  const rosterKey = ["teacher-roster", session.account.id, courseId];
  const paymentKey = ["teacher-roster-payments", session.account.id, courseId];
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: [...rosterKey, page],
    queryFn: () => readRoster(session.accessToken, courseId, page),
    retry: false,
    gcTime: 0,
  });
  const candidates = data?.items.filter(row => row.status === "PENDING" && !row.attendanceEligible
    && (row.paymentStatus === "PENDING" || row.paymentStatus === "EXPIRED")) ?? [];
  const review = useQuery({
    queryKey: [...paymentKey, page, candidates.map(row => [row.enrollmentId, row.paymentStatus])],
    queryFn: () => readRosterPayments(session.accessToken, courseId, candidates),
    enabled: courseStatus === "PUBLISHED" && candidates.length > 0 && !error,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if ([error, review.error].some(e => e instanceof ApiRequestError && e.status === 401)) clearSession();
  }, [error, review.error, clearSession]);

  useEffect(() => {
    if (!review.data?.firstStart) return;
    const deadlines = [Date.parse(review.data.firstStart), ...Object.values(review.data.payments).map(p => Date.parse(p.expiresAt))];
    function update() {
      const time = Date.now();
      setNow(time);
      const next = Math.min(...deadlines.filter(d => d > time));
      if (Number.isFinite(next)) timer = window.setTimeout(update, Math.min(next - time + 1, 2_147_483_647));
    }
    let timer = window.setTimeout(update, 0);
    return () => window.clearTimeout(timer);
  }, [review.data]);

  function finish(message: string, confirmed = false) {
    setOpened(null);
    setNotice(message);
    void Promise.all([client.invalidateQueries({queryKey: rosterKey}), client.invalidateQueries({queryKey: paymentKey})]);
    if (confirmed) onConfirmed();
  }
  async function copyEmail(email: string) {
    setCopyNotice("");
    try {
      await navigator.clipboard.writeText(email);
      setCopyNotice("Đã sao chép địa chỉ email.");
    } catch {
      setCopyNotice("Không thể sao chép tự động. Bạn có thể chọn và sao chép địa chỉ email.");
    }
  }
  const firstStart = review.data?.firstStart;
  const beforeStart = courseStatus === "PUBLISHED" && firstStart && Date.parse(firstStart) > now;
  const selected = data?.items.find(row => row.enrollmentId === opened?.enrollmentId && row.status === "PENDING");
  const selectedPayment = selected && review.data?.payments[selected.enrollmentId];

  return <section aria-label="Học viên khóa học">
    <h3>Học viên</h3>
    <div role="status" aria-live="polite">{copyNotice && <p className={styles.notice}>{copyNotice}</p>}</div>
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {error ? <>
      <p role="alert">{error instanceof ApiRequestError ? safeMessage(error) : "Chưa thể tải danh sách học viên."}</p>
      <button type="button" disabled={isFetching} onClick={() => void refetch()}>Thử lại</button>
    </> : !data ? <p role="status">Đang tải học viên…</p> : data.items.length === 0 ? <>
      <p className={styles.notice}>{page === 0 ? "Chưa có học viên đăng ký khóa học này." : "Không còn học viên trên trang này."}</p>
      {page > 0 && <button type="button" onClick={() => setPage(0)}>Về trang đầu</button>}
    </> : <>
      {review.isLoading && <p role="status">Đang tải thông tin đối soát…</p>}
      {review.error && <p role="alert">Chưa thể tải thông tin đối soát. <button type="button" disabled={review.isFetching} onClick={() => void review.refetch()}>Thử lại</button></p>}
      <ul className={styles.roster}>{data.items.map(row => {
        const bill = review.data?.payments[row.enrollmentId];
        const late = bill && (bill.status === "EXPIRED" || Date.parse(bill.expiresAt) <= now);
        return <li key={row.enrollmentId}>
        <div className={styles.rosterIdentity}>
          <strong>{row.studentDisplayName}</strong>
          {row.studentEmail && <>
            <span className={styles.rosterEmail}>{row.studentEmail}</span>
            <button type="button" className={styles.copyEmail} onClick={() => void copyEmail(row.studentEmail!)}
              aria-label={`Sao chép email của ${row.studentDisplayName}`}>Sao chép email</button>
          </>}
        </div>
        <dl>
          <div><dt>Ghi danh</dt><dd>{enrollment[row.status]}</dd></div>
          <div><dt>Thanh toán</dt><dd>{row.paymentStatus ? payment[row.paymentStatus] : "Chưa có thanh toán"}
            {late && row.paymentStatus === "PENDING" && <small>Đã quá hạn giữ chỗ</small>}</dd></div>
          <div><dt>Tham gia</dt><dd>{row.attendanceEligible ? "Được tham gia khóa học" : "Chưa đủ điều kiện"}</dd></div>
        </dl>
        {bill && beforeStart && !review.error && <button type="button" className={styles.reconcile}
          disabled={isFetching || review.isFetching}
          onClick={() => { setNotice(""); setOpened({enrollmentId: row.enrollmentId, paymentId: bill.id}); }}>
          {late ? "Đối soát quá hạn" : "Xác nhận đã nhận tiền"}
        </button>}
      </li>;})}</ul>
      {opened && selected && selectedPayment && selectedPayment.id === opened.paymentId && firstStart && !review.error &&
        <TeacherPaymentDialog key={selectedPayment.id} token={session.accessToken} courseId={courseId} courseName={courseName}
          studentName={selected.studentDisplayName} payment={selectedPayment} firstStart={firstStart}
          onClose={() => setOpened(null)} onResult={finish} onUnauthorized={clearSession}/>}
      {(page > 0 || data.hasNext) && <nav aria-label="Phân trang học viên" className={styles.toolbar}>
        <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Học viên: trang trước</button>
        <span>Trang {page + 1}</span>
        <button type="button" disabled={!data.hasNext} onClick={() => setPage(page + 1)}>Học viên: trang sau</button>
      </nav>}
    </>}
  </section>;
}
