"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ApiRequestError } from "../../lib/api";
import { authorized, type Session } from "../auth/browser-api";
import { useSession } from "../auth/session-provider";
import { read } from "../receiving/receiving";
import { dashboardTimeZone } from "../student/calendar-dates";
import { AssignmentDocuments, type AssignmentDocument } from "../assignment/assignment-document";
import { safeDriveUrl, splitDocumentInstructions } from "../assignment/drive-links";
import type { Enrollment } from "./enrollment";
import { validGrade, type Grade } from "../assignment/grade";
import { CourseIcon } from "./course-icon";
import styles from "./student-assignments.module.css";

type SubmissionStatus = "NONE" | "DRAFT" | "SUBMITTED" | "GRADED";
type Assignment = {
  id: string; courseId: string; sessionId: string | null; sessionNumber: number | null;
  title: string; instructions: string | null; dueAt: string; maxScore: number;
  status: "PUBLISHED"; submissionStatus: SubmissionStatus; overdue: boolean;
};
type Detail = { assignment: Assignment; answer: string | null; driveUrl?: string | null; submittedAt: string | null; grade?: Grade | null };
type List = { items: Assignment[]; page: number; hasNext: boolean };

const labels = { NONE: "Chưa làm", DRAFT: "Đang làm", SUBMITTED: "Đã nộp", GRADED: "Đã chấm" };
const date = new Intl.DateTimeFormat("vi-VN", { timeZone: dashboardTimeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const isFinal = (status: SubmissionStatus) => status === "SUBMITTED" || status === "GRADED";

function validAssignment(a: Assignment, courseId: string) {
  return a?.courseId === courseId && typeof a.id === "string" && /^[1-9]\d*$/.test(a.id) && a.status === "PUBLISHED" &&
    typeof a.title === "string" && (a.instructions === null || typeof a.instructions === "string") &&
    Number.isFinite(Date.parse(a.dueAt)) && Number.isFinite(a.maxScore) && typeof a.overdue === "boolean" &&
    Object.hasOwn(labels, a.submissionStatus) && (a.sessionId === null ? a.sessionNumber === null : Number.isInteger(a.sessionNumber));
}

function validDetail(data: Detail | undefined, courseId: string, id: string): data is Detail {
  return !!data && validAssignment(data.assignment, courseId) && data.assignment.id === id &&
    (data.grade == null || (data.assignment.submissionStatus === "GRADED" && validGrade(data.grade,data.assignment.maxScore))) &&
    (data.answer === null || typeof data.answer === "string") &&
    (data.driveUrl == null || (typeof data.driveUrl === "string" && !!safeDriveUrl(data.driveUrl))) &&
    (isFinal(data.assignment.submissionStatus) ? Number.isFinite(Date.parse(data.submittedAt ?? "")) : data.submittedAt === null);
}

function message(error: unknown) {
  if (error instanceof ApiRequestError) {
    if (error.code === "SUBMISSION_DEADLINE_PASSED") return "Đã hết hạn nộp bài.";
    if (error.code === "SUBMISSION_FINALIZED") return "Bài đã nộp và không thể chỉnh sửa.";
    if (error.code === "INVALID_DRIVE_LINK") return invalidDriveMessage;
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn.";
    if (error.status === 403 || error.status === 404) return "Bạn không có quyền truy cập bài tập này hoặc bài tập không còn khả dụng.";
    if (error.status === 400) return "Vui lòng kiểm tra lại liên kết bài làm.";
  }
  return "Chưa nhận được phản hồi hợp lệ từ máy chủ.";
}

const invalidDriveMessage = "Nhập liên kết chia sẻ HTTPS tới tệp, thư mục Google Drive hoặc tài liệu Google Docs, Sheets, Slides.";

function Badge({ item }: { item: Assignment }) {
  const overdue = item.overdue && !isFinal(item.submissionStatus);
  return <span className={styles.badge} data-state={overdue ? "overdue" : item.submissionStatus}>
    {overdue ? "Quá hạn" : labels[item.submissionStatus]}
  </span>;
}

function AssignmentFacts({ item }: { item: Assignment }) {
  return <dl className={styles.facts}>
    <div><dt><CourseIcon name="clock"/>Hạn nộp</dt><dd><time dateTime={item.dueAt}>{date.format(new Date(item.dueAt))}</time></dd></div>
    <div><dt><CourseIcon name="score"/>Điểm tối đa</dt><dd>{item.maxScore.toLocaleString("vi-VN")}</dd></div>
  </dl>;
}

function SessionLabel({item}: {item: Assignment}) {
  return <span className={styles.scope}><CourseIcon name="book"/>{item.sessionId ? `Buổi ${item.sessionNumber}` : "Toàn khóa học"}</span>;
}

function DownloadLabel(file: AssignmentDocument, downloading: boolean) {
  const unit = file.fileSize < 1024 ? "B" : file.fileSize < 1024 ** 2 ? "KiB" : "MiB";
  const size = file.fileSize / (unit === "B" ? 1 : unit === "KiB" ? 1024 : 1024 ** 2);
  return <><span className={styles.resourceIcon}><CourseIcon name="file"/></span>
    <span className={styles.resourceText}><strong>{file.fileName}</strong><small>
      {downloading ? "Đang tải…" : `${file.contentType === "application/pdf" ? "PDF" : "DOCX"} · ${size.toLocaleString("vi-VN", {maximumFractionDigits: 1})} ${unit}`}
    </small></span><CourseIcon name="download"/></>;
}

function DriveResource({href, title, label}: {href: string; title: string; label: string}) {
  return <a className={styles.resource} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
    <span className={styles.resourceIcon}><CourseIcon name="link"/></span>
    <span className={styles.resourceText}><strong>{title}</strong><small>Google Drive</small></span><CourseIcon name="external"/>
  </a>;
}

// The browser clock only schedules a read. The API decides whether work is overdue.
function useDeadlineRead(due: number, refetch: () => Promise<unknown>) {
  useEffect(() => {
    if (!Number.isFinite(due) || due <= Date.now()) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const remaining = due - Date.now();
      if (remaining <= 0) { void refetch(); return; }
      timer = setTimeout(schedule, Math.min(remaining + 30, 2_147_483_647));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [due, refetch]);
}

export function StudentAssignments({ session, enrollment }: { session: Session; enrollment: Enrollment }) {
  const { clearSession } = useSession();
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const path = `/student/enrollments/${enrollment.id}/assignments`;
  const list = useQuery({
    queryKey: ["studentAssignments", session.account.id, enrollment.id, page], retry: false, gcTime: 0,
    queryFn: async ({ signal }) => {
      const data = await read<List>(session.accessToken, `${path}?page=${page}&size=20`, signal);
      if (data.page !== page || typeof data.hasNext !== "boolean" || !Array.isArray(data.items) ||
          !data.items.every(a => validAssignment(a, enrollment.courseId))) throw new Error("Invalid assignment list");
      return data;
    },
  });
  useEffect(() => {
    if (list.error instanceof ApiRequestError && list.error.status === 401) clearSession();
  }, [list.error, clearSession]);
  const nextDue = Math.min(...(list.data?.items ?? []).filter(a => !a.overdue && !isFinal(a.submissionStatus))
    .map(a => Date.parse(a.dueAt)).filter(value => value > list.dataUpdatedAt));
  useDeadlineRead(selected ? Infinity : nextDue, list.refetch);

  if (selected && !(list.error instanceof ApiRequestError && [401, 403, 404].includes(list.error.status))) {
    return <AssignmentDetail key={selected} session={session} enrollment={enrollment}
      path={path + "/" + selected} id={selected} onBack={() => setSelected(null)} />;
  }
  return <div className={styles.assignments}>
    <h2 className={styles.sectionTitle}>Bài tập</h2>
    {list.isPending ? <p role="status" className={styles.state}>Đang tải bài tập…</p> :
      list.isError ? <div role="alert" className={styles.state}>Chưa tải được danh sách bài tập. {message(list.error)}{" "}
        <button className="ui-button ui-button-secondary" type="button" onClick={() => void list.refetch()}>Thử lại</button></div> :
      list.data.items.length > 0 ?
      <div className={styles.list}>{list.data.items.map(item => {
        const preview = splitDocumentInstructions(item.instructions).text;
        const label = isFinal(item.submissionStatus) ? "Xem bài đã nộp" : item.overdue ? "Xem bài tập" : item.submissionStatus === "DRAFT" ? "Tiếp tục làm bài" : "Mở bài tập";
        return <article key={item.id} className={styles.item} aria-label={item.title}>
          <div className={styles.topline}><SessionLabel item={item}/><Badge item={item}/></div>
          <h3>{item.title}</h3>
          {preview && <p className={styles.excerpt}>{preview}</p>}
          <div className={styles.cardFooter}><AssignmentFacts item={item} />
            <button className={styles.open} type="button" onClick={() => setSelected(item.id)}>{label}<CourseIcon name="arrowRight"/></button>
          </div>
        </article>;
      })}</div> :
      <div className={styles.empty}><span className={styles.emptyIcon}><CourseIcon name="file"/></span>
        <div><h3>{page === 0 ? "Chưa có bài tập" : "Trang này chưa có bài tập"}</h3>{page === 0 && <p>Bài tập sẽ xuất hiện tại đây khi gia sư giao bài.</p>}</div>
      </div>}
    {list.data && (page > 0 || list.data.hasNext) && <nav className={styles.actions} aria-label="Phân trang bài tập">
      <button className="ui-button ui-button-secondary" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Trang trước</button>
      <span>Trang {page + 1}</span><button className="ui-button ui-button-secondary" type="button" disabled={!list.data.hasNext} onClick={() => setPage(page + 1)}>Trang sau</button>
    </nav>}
  </div>;
}

function AssignmentDetail({ session, enrollment, path, id, onBack }: {
  session: Session; enrollment: Enrollment; path: string; id: string; onBack: () => void;
}) {
  const client = useQueryClient();
  const { clearSession } = useSession();
  const key = ["studentAssignment", session.account.id, enrollment.id, id];
  const detail = useQuery({
    queryKey: key, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => {
      const data = await read<Detail>(session.accessToken, path, signal);
      if (!validDetail(data, enrollment.courseId, id)) throw new Error("Invalid assignment detail");
      return data;
    },
  });
  const [edited, setEdited] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (detail.error instanceof ApiRequestError && detail.error.status === 401) clearSession();
  }, [detail.error, clearSession]);

  const data = detail.data;
  const item = data?.assignment;
  const editable = !!item && !item.overdue && !isFinal(item.submissionStatus);
  const savedLink = safeDriveUrl(data?.driveUrl === undefined ? data?.answer : data.driveUrl);
  const legacyText = !savedLink ? data?.answer : null;
  const answer = edited ?? savedLink ?? "";
  const instructions = splitDocumentInstructions(item?.instructions);
  useDeadlineRead(editable ? Date.parse(item.dueAt) : Infinity, detail.refetch);
  useEffect(() => {
    const element = dialog.current;
    if (confirming && editable) element?.showModal();
    return () => element?.close();
  }, [confirming, editable]);

  function validate() {
    if (!safeDriveUrl(answer)) {
      setError(invalidDriveMessage); setNotice(""); return false;
    }
    return true;
  }
  async function save(final: boolean) {
    if (!editable || inFlight.current || !validate()) return;
    inFlight.current = true; setBusy(true); setConfirming(false); setError(""); setNotice("");
    try {
      const saved = await authorized<Detail>(session.accessToken, path + "/submission", { answer: answer.trim() }, final ? "POST" : "PUT");
      if (!mounted.current) return;
      if (!validDetail(saved, enrollment.courseId, id) || saved.answer !== answer.trim() ||
          (final ? !isFinal(saved.assignment.submissionStatus) : saved.assignment.submissionStatus !== "DRAFT")) {
        throw new Error("Invalid submission receipt");
      }
      await client.cancelQueries({queryKey: key, exact: true});
      client.setQueryData(key, saved);
      setEdited(null); setNotice(final ? "Đã nộp bài thành công." : "Đã lưu bản nháp.");
    } catch (failure) {
      if (!mounted.current) return;
      setError(message(failure));
      if (failure instanceof ApiRequestError && failure.status === 401) { clearSession(); return; }
      await detail.refetch();
    } finally {
      if (mounted.current) {
        void client.invalidateQueries({queryKey: ["studentAssignments", session.account.id, enrollment.id]});
      }
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div className={styles.detail}>
    <button type="button" className={styles.back} disabled={busy} onClick={onBack}><CourseIcon name="arrowLeft"/>Danh sách bài tập</button>
    {detail.isPending ? <p role="status" className={styles.state}>Đang tải nội dung bài tập…</p> : detail.isError || !data || !item ?
      <div role="alert" className={styles.state}>{message(detail.error)} <button type="button" className="ui-button ui-button-secondary" onClick={() => void detail.refetch()}>Thử lại</button></div> :
      <article aria-label={item.title} className={styles.sheet}>
        <header className={styles.assignmentHead}>
          <div className={styles.topline}><SessionLabel item={item}/><Badge item={item}/></div>
          <h2>{item.title}</h2>
          <AssignmentFacts item={item} />
        </header>
        <div className={styles.body}>
          <section className={styles.instructions}>
            <h3>Hướng dẫn làm bài</h3>
            <p className={styles.answer}>{instructions.text || "Gia sư chưa bổ sung hướng dẫn bằng văn bản."}</p>
            <div className={styles.materials}>
              {instructions.url && <DriveResource href={instructions.url} title="Tài liệu của gia sư" label="Mở tài liệu của gia sư trên Google Drive"/>}
              <AssignmentDocuments path={path + "/documents"} session={session} renderFile={DownloadLabel}/>
            </div>
          </section>
          {editable ? <section className={styles.editor}>
            <h3><CourseIcon name="edit"/>Bài làm của bạn</h3>
            <p id="drive-sharing-help">Tải bài làm lên Google Drive, cấp quyền xem cho gia sư rồi dán liên kết. Bạn có thể dùng tệp ghi âm hoặc video.</p>
            {legacyText && <div className={styles.legacy}><h4>Bản nháp văn bản trước đây</h4><p className={styles.answer}>{legacyText}</p>
              <p>Liên kết mới sẽ thay thế nội dung này khi bạn lưu hoặc nộp bài.</p></div>}
            <label htmlFor="student-assignment-answer">Liên kết Google Drive của bài làm</label>
            <div className={styles.urlInput}><CourseIcon name="link"/><input id="student-assignment-answer" type="url" inputMode="url" dir="ltr" spellCheck={false} autoCapitalize="none"
              aria-describedby={error === invalidDriveMessage ? "drive-sharing-help drive-validation" : "drive-sharing-help"}
              aria-invalid={error === invalidDriveMessage || undefined} autoComplete="off" maxLength={2048} placeholder="https://drive.google.com/…" value={answer} disabled={busy} onChange={event => {
              setEdited(event.target.value); setNotice(""); setError("");
            }} /></div>
            <div className={styles.actions}><button className="ui-button ui-button-secondary" type="button" disabled={busy} onClick={() => void save(false)}>Lưu nháp</button>
              <button className="ui-button ui-button-primary" type="button" disabled={busy} onClick={() => { if (validate()) { setError(""); setConfirming(true); } }}><CourseIcon name="send"/>Nộp bài</button>
            </div>
            {busy && <p role="status">Đang lưu bài làm…</p>}
            {notice && <p className={styles.notice} role="status">{notice}</p>}
          </section> : <section className={isFinal(item.submissionStatus) ? styles.receipt : styles.closed}>
            <div className={styles.receiptHead}><span className={styles.receiptIcon}><CourseIcon name={isFinal(item.submissionStatus) ? "check" : "lock"}/></span>
              <div><h3>{isFinal(item.submissionStatus) ? "Bài làm đã nộp" : data.answer ? "Bản nháp của bạn" : "Bài làm của bạn"}</h3>
                {data.submittedAt && <p>Nộp lúc <time dateTime={data.submittedAt}>{date.format(new Date(data.submittedAt))}</time></p>}
              </div>
            </div>
            {savedLink && <DriveResource href={savedLink} title={isFinal(item.submissionStatus) ? "Bài nộp của bạn" : "Bản nháp trên Drive"} label="Mở bài làm trên Google Drive"/>}
            {legacyText && <div className={styles.legacy}><p className={styles.answer}>{legacyText}</p></div>}
            {item.overdue && !isFinal(item.submissionStatus) && <p>{data.answer ? "Đã hết hạn nộp bài. Bản nháp của bạn đã được giữ lại." : "Đã hết hạn nộp bài. Bạn chưa nộp câu trả lời."}</p>}
          </section>}
          {item.submissionStatus === "GRADED" && data.grade && <section className={styles.closed} aria-label="Kết quả chấm bài">
            <h3>Kết quả chấm bài</h3>
            {data.grade.score !== null && <strong>Điểm: {data.grade.score.toLocaleString("vi-VN")} / {item.maxScore.toLocaleString("vi-VN")}</strong>}
            {data.grade.feedback && <p className={styles.answer}>{data.grade.feedback}</p>}
            <small>Chấm lúc <time dateTime={data.grade.gradedAt}>{date.format(new Date(data.grade.gradedAt))}</time></small>
          </section>}
        </div>
        {error && <p id="drive-validation" className={styles.error} role="alert">{error}</p>}
        {notice && isFinal(item.submissionStatus) && <p className={styles.srOnly} role="status">{notice}</p>}
        {confirming && editable && <dialog ref={dialog} className={styles.dialog} aria-labelledby="confirm-student-assignment" onCancel={() => setConfirming(false)}>
          <span className={styles.emptyIcon}><CourseIcon name="send"/></span><h3 id="confirm-student-assignment">Nộp bài tập?</h3>
          <p><strong>{item.title}</strong></p><p>Kiểm tra quyền xem của gia sư trên Google Drive. Sau khi nộp, bạn không thể thay đổi bài làm.</p>
          {safeDriveUrl(answer) && <DriveResource href={safeDriveUrl(answer)!} title="Kiểm tra liên kết bài làm" label="Kiểm tra liên kết bài làm trên Google Drive"/>}
          <div className={styles.actions}><button type="button" className="ui-button ui-button-secondary" autoFocus onClick={() => setConfirming(false)}>Hủy</button>
            <button type="button" className="ui-button ui-button-primary" onClick={() => void save(true)}>Xác nhận nộp bài</button></div>
        </dialog>}
      </article>}
  </div>;
}
