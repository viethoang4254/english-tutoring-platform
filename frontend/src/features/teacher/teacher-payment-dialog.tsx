"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiUrl } from "../../lib/api";
import { tuitionLabel } from "../course/public-courses";
import type { ReviewPayment } from "./roster-payments";
import styles from "./teacher-payment-dialog.module.css";

type Props = {
  courseId: string;
  courseName: string;
  studentName: string;
  token: string;
  payment: ReviewPayment;
  firstStart: string;
  onClose: () => void;
  onResult: (message: string, confirmed?: boolean) => void;
  onUnauthorized: () => void;
};

const conflictMessages: Record<string, string> = {
  RECEIVER_MISMATCH: "Tài khoản nhận tiền không khớp yêu cầu thanh toán.",
  AMOUNT_MISMATCH: "Số tiền ghi có không khớp học phí cần thanh toán.",
  CURRENCY_MISMATCH: "Đơn vị tiền tệ không khớp.",
  REFERENCE_MISMATCH: "Nội dung chuyển khoản hoặc mã thanh toán không khớp.",
  RECEIVED_TIME_INVALID: "Thời điểm nhận tiền không nằm trong khoảng hợp lệ.",
  BANK_TRANSACTION_ALREADY_ALLOCATED: "Giao dịch ngân hàng đã được dùng để đối soát.",
  PAYMENT_ALREADY_CONFIRMED: "Thanh toán đã được xác nhận trước đó.",
  CONFLICTING_PAYMENT: "Ghi danh đã có yêu cầu thanh toán khác.",
  LATE_RECONCILIATION_REQUIRED: "Đã hết hạn giữ chỗ. Vui lòng kiểm tra lại để đối soát quá hạn.",
  COURSE_NOT_ELIGIBLE: "Khóa học không còn đủ điều kiện nhận ghi danh.",
  MANUAL_RESOLUTION_REQUIRED_NO_CAPACITY: "Lớp đã hết chỗ. Giao dịch cần được xử lý riêng.",
};
const unknownResult = "Chưa xác định được kết quả đối soát. Hãy kiểm tra trạng thái đã tải lại trước khi thao tác tiếp.";
const changedWindow = "Đã hết hạn giữ chỗ. Kiểm tra trạng thái mới và mở đối soát quá hạn nếu bạn đã nhận tiền.";
const firstLessonStarted = "Đã đến giờ buổi học đầu tiên. Khóa học không còn nhận ghi danh.";

export function TeacherPaymentDialog({ courseId, courseName, studentName, token, payment, firstStart, onClose, onResult, onUnauthorized }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attested, setAttested] = useState(false);
  const expires = Date.parse(payment.expiresAt);
  const cutoff = Date.parse(firstStart);
  const [late] = useState(() => payment.status === "EXPIRED" || Date.now() >= expires);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    node?.querySelector("h3")?.focus({ preventScroll: true });
    return () => node?.close();
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (inFlight.current) return;
      if (!(Date.now() < cutoff)) onResult(firstLessonStarted);
      else if (!late && Date.now() >= expires) onResult(changedWindow);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cutoff, expires, late, onResult]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!attested || inFlight.current) return;
    if (!(Date.now() < cutoff)) { onResult(firstLessonStarted); return; }
    if (!late && Date.now() >= expires) { onResult(changedWindow); return; }
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "");
    const receivedAt = new Date(field("receivedAt") + "+07:00");
    const amount = field("observedAmount");
    if (!Number.isFinite(receivedAt.getTime()) || receivedAt.getTime() > Date.now()) {
      setError("Kiểm tra thời điểm ghi có và chọn thời điểm đã qua theo giờ Việt Nam."); return;
    }
    if (!/^\d{1,13}$/.test(amount) || Number(amount) !== Number(payment.finalAmount)) {
      setError("Số tiền thực nhận phải khớp số tiền của yêu cầu thanh toán."); return;
    }
    const evidence = {
      bankBin: field("bankBin"), accountNumber: field("accountNumber"), bankTransactionReference: field("bankTransactionReference"),
      receivedAt: receivedAt.toISOString(), observedAmount: Number(amount), currency: "VND",
      transferDescription: field("transferDescription"), transferReference: field("transferReference"), attested,
    };
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const path = `/teacher/courses/${courseId}/payments/${payment.id}/${late ? "reconcile-late" : "confirm-manually"}`;
      // A reconciliation conflict returns an audit attempt, unlike the usual API error envelope.
      const response = await fetch(apiUrl(path), {
        method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(evidence),
      });
      if (response.status === 401) { onUnauthorized(); return; }
      if (response.status === 400) { setError("Thông tin giao dịch chưa hợp lệ. Vui lòng kiểm tra lại các trường đã nhập."); return; }
      if (response.status === 403 || response.status === 404) {
        onResult("Bạn không còn quyền xử lý yêu cầu thanh toán này."); return;
      }
      const attempt = await response.json();
      if (response.status === 409 && attempt?.outcome === "FAILED" && attempt.paymentId === payment.id) {
        const reason = attempt.failureReason;
        onResult(typeof reason === "string" && Object.hasOwn(conflictMessages, reason)
          ? conflictMessages[reason] : "Chưa thể xác nhận giao dịch. Vui lòng kiểm tra lại thanh toán và ghi danh.");
      } else if (response.status === 200 && attempt?.outcome === "SUCCESS" && attempt.paymentId === payment.id
        && (attempt.allocated === true || (attempt.allocated === false && typeof attempt.replayOf === "string"))) {
        onResult("Đã xác nhận thanh toán. Ghi danh của học viên đã được kích hoạt.", true);
      } else {
        onResult(unknownResult);
      }
    } catch {
      onResult(unknownResult);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="payment-review-title"
    onCancel={event => { event.preventDefault(); if (!inFlight.current) onClose(); }}>
    <h3 id="payment-review-title" tabIndex={-1}>{late ? "Đối soát quá hạn" : "Đối soát thanh toán"}</h3>
    <p><strong>{studentName}</strong> · {courseName}</p>
    <div className={styles.expected}>
      <strong>{tuitionLabel(payment.finalAmount, true)}</strong>
      <span>{payment.bankName} · {payment.maskedAccount}</span>
      <span>Mã thanh toán: <b>{payment.transferReference}</b></span>
    </div>
    {late && <p>Đã hết hạn giữ chỗ. Hệ thống sẽ kiểm tra lại chỗ trống trước khi kích hoạt ghi danh.</p>}
    <form onSubmit={submit} autoComplete="off">
      <fieldset disabled={busy} className={styles.fields}>
        <legend>Thông tin từ giao dịch ghi có</legend>
        <label>Mã BIN ngân hàng nhận<input name="bankBin" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required /></label>
        <label>Số tài khoản nhận<input name="accountNumber" inputMode="numeric" pattern="[0-9]{6,19}" maxLength={19} required /></label>
        <label>Mã giao dịch ngân hàng<input name="bankTransactionReference" maxLength={128} required /></label>
        <label>Thời điểm nhận tiền (giờ Việt Nam)<input type="datetime-local" name="receivedAt" step="1" required /></label>
        <label>Số tiền thực nhận (VND)<input name="observedAmount" inputMode="numeric" pattern="[0-9]{1,13}" maxLength={13} required /></label>
        <label>Mã thanh toán trong giao dịch<input name="transferReference" maxLength={128} required /></label>
        <label className={styles.full}>Nội dung chuyển khoản<input name="transferDescription" maxLength={1000} required /></label>
        <label className={styles.attest}><input type="checkbox" checked={attested} onChange={e => setAttested(e.target.checked)} required />
          Tôi đã kiểm tra giao dịch ghi có trong tài khoản nhận tiền.</label>
      </fieldset>
      <p id="payment-review-effect">Sau khi bạn xác nhận đã nhận tiền, hệ thống sẽ kích hoạt ghi danh nếu đủ điều kiện, cho phép học viên vào khóa học và tham gia buổi học qua Google Meet.</p>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button type="button" onClick={() => { if (!inFlight.current) onClose(); }} disabled={busy}>Quay lại</button>
        <button type="submit" className="ui-button ui-button-primary" aria-describedby="payment-review-effect" disabled={busy || !attested}>{busy ? "Đang đối soát…" : "Xác nhận đã nhận tiền"}</button>
      </div>
    </form>
  </dialog>;
}
