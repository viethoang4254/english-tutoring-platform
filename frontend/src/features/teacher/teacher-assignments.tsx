"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiRequest, ApiRequestError } from "../../lib/api";
import { vietnamDateTime, vietnamTimeZone } from "../../lib/vi";
import { authorized, safeMessage, type Session } from "../auth/browser-api";
import { useSession } from "../auth/session-provider";
import { localInput, localToInstant, nullableText } from "./session-input";
import type { Course } from "./teacher-courses";
import type { Lesson } from "./teacher-sessions";
import styles from "./teacher-assignments.module.css";
import { AssignmentDocuments, documentAccept, uploadError, useAssignmentDocuments, validDocument, type AssignmentDocument } from "../assignment/assignment-document";
import { formatDocumentInstructions, safeDriveUrl, splitDocumentInstructions } from "../assignment/drive-links";
import { AssignmentSubmissions } from "./assignment-submissions";

const statusText = { DRAFT: "Bản nháp", PUBLISHED: "Đã xuất bản", CANCELLED: "Đã hủy" };
type Assignment = {
  id: string; courseId: string; sessionId: string | null; title: string; instructions: string | null;
  dueAt: string; maxScore: number; status: keyof typeof statusText;
};
type Page<T> = {items: T[]; page: number; hasNext: boolean};
type Editor = { item?: Assignment; requestId: string };
type Decision = {item: Assignment; action: "publish" | "delete"};

function deadlineText(local: string) {
  if (!local) return "";
  const [date, time] = local.split("T");
  return date.split("-").reverse().join("/") + " " + time;
}

function deadlineLocal(text: string) {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!parts) return "";
  const [, day, month, year, hour, minute] = parts;
  return `${year}-${month.padStart(2,"0")}-${day.padStart(2,"0")}T${hour.padStart(2,"0")}:${minute}`;
}

function AssignmentDeadline({instant}: {instant?: string}) {
  const initial = instant ? localInput(instant, vietnamTimeZone) : "";
  const text = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  function choose() {
    if (!picker.current) return;
    picker.current.value = deadlineLocal(text.current?.value ?? "");
    if (picker.current.showPicker) picker.current.showPicker();
    else text.current?.focus();
  }
  return <div>
    <label htmlFor="assignment-deadline">Hạn nộp</label>
    <div className={styles.deadline}>
      <input id="assignment-deadline" name="dueAt" ref={text} type="text" required
        placeholder="DD/MM/YYYY HH:mm" defaultValue={deadlineText(initial)} aria-describedby="assignment-timezone"/>
      <input className={styles.nativePicker} type="datetime-local" ref={picker} step="60" tabIndex={-1} aria-hidden="true"
        onChange={event => { if (text.current) text.current.value = deadlineText(event.currentTarget.value); }}/>
      <button type="button" aria-label="Chọn ngày và giờ bằng lịch" title="Chọn ngày và giờ bằng lịch" onClick={choose}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
          <rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>
        </svg>
      </button>
    </div>
    <small id="assignment-timezone">Ngày/tháng/năm, giờ Việt Nam (24 giờ).</small>
  </div>;
}

function isAssignment(item: Assignment | undefined, courseId: string): item is Assignment {
  return !!item && typeof item.id === "string" && /^[1-9]\d*$/.test(item.id) && item.courseId === courseId &&
    (item.sessionId === null || (typeof item.sessionId === "string" && /^[1-9]\d*$/.test(item.sessionId))) &&
    typeof item.title === "string" && (item.instructions === null || typeof item.instructions === "string") &&
    Number.isFinite(Date.parse(item.dueAt)) && Number.isFinite(item.maxScore) && Object.hasOwn(statusText, item.status);
}

function errorMessage(error: unknown) {
  if (error instanceof ApiRequestError) {
    if (error.code === "ASSIGNMENT_PUBLISH_CONFLICT") return "Chỉ có thể xuất bản bài tập còn hạn trong khóa học đã công bố. Hãy kiểm tra hướng dẫn hoặc tài liệu đính kèm.";
    if (error.code === "DOCUMENT_INVALID" || error.status === 413) return "Máy chủ không chấp nhận tệp này. Chọn PDF hoặc DOCX hợp lệ, tối đa 5 MiB.";
    if (error.code === "DOCUMENT_CONFLICT") return "Tài liệu đã thay đổi. Kiểm tra tệp hiện tại trước khi thử lại.";
    if (error.code === "DOCUMENT_STORAGE_UNAVAILABLE") return "Kho tài liệu hiện không khả dụng. Bạn có thể dùng liên kết tài liệu Google Drive bên dưới.";
    if (error.code === "SESSION_NOT_EDITABLE") return "Buổi học này đã hủy. Hãy chọn buổi khác hoặc chọn toàn khóa học.";
    if (error.code === "ASSIGNMENT_NOT_EDITABLE") return "Chỉ được thay đổi bản nháp trong khóa học đang mở.";
    if (error.code === "ASSIGNMENT_REQUEST_CONFLICT") return "Yêu cầu này đã được lưu với nội dung khác. Hãy quay lại danh sách để kiểm tra bài tập.";
    if (error.status === 404) return "Không tìm thấy khóa học, buổi học hoặc bài tập được phép truy cập.";
    if (error.status === 409) return "Trạng thái bài tập hoặc khóa học đã thay đổi. Hãy kiểm tra lại danh sách.";
    if (error.status === 400) return "Kiểm tra tiêu đề, hướng dẫn, buổi học, hạn nộp và điểm tối đa.";
  }
  return safeMessage(error);
}

export function TeacherAssignments({course, session}: {course: Course; session: Session}) {
  const { clearSession } = useSession();
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedFileName, setSelectedFileName] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const uncertainDraft = useRef<string | null>(null);
  const mounted = useRef(false), flight = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const root = `/teacher/courses/${course.id}`;
  const key = ["teacherAssignments", session.account.id, course.id];
  const draftDocuments = useAssignmentDocuments(`${root}/assignments/${editor?.item?.id}/documents`, session, !!editor?.item);
  const initialInstructions = splitDocumentInstructions(editor?.item?.instructions);
  const editableCourse = course.status === "DRAFT" || course.status === "PUBLISHED";
  const list = useQuery({
    queryKey: [...key, page], retry: false, gcTime: 0,
    queryFn: async () => {
      const data = await authorized<Page<Assignment>>(session.accessToken, `${root}/assignments?page=${page}&size=20`);
      if (!data || data.page !== page || typeof data.hasNext !== "boolean" ||
          !Array.isArray(data.items) || !data.items.every(a => isAssignment(a, course.id))) throw new Error("Invalid assignment page");
      return data;
    },
  });
  const lessons = useQuery({
    queryKey: ["assignmentSessionOptions", session.account.id, course.id],
    enabled: !!editor || !!list.data?.items.some(item => item.sessionId !== null), retry: false, gcTime: 0,
    queryFn: async ({signal}) => {
      const options: Lesson[] = [];
      for (let number = 0; ; number++) {
        signal.throwIfAborted();
        const data = await authorized<Page<Lesson>>(session.accessToken, `${root}/sessions?page=${number}&size=100`);
        if (!data || data.page !== number || typeof data.hasNext !== "boolean" || !Array.isArray(data.items) ||
            (data.hasNext && data.items.length !== 100) || !data.items.every(s => s.courseId === course.id &&
              typeof s.id === "string" && Number.isInteger(s.sessionNumber) && ["SCHEDULED","CANCELLED"].includes(s.status))) throw new Error("Invalid session page");
        options.push(...data.items);
        if (!data.hasNext) return options;
      }
    },
  });
  const sessions = lessons.data ?? [];
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if ([list.error, lessons.error].some(e => e instanceof ApiRequestError && e.status === 401)) clearSession();
  }, [list.error, lessons.error, clearSession]);
  useEffect(() => {
    const deadlines = list.data?.items.filter(a => a.status === "DRAFT").map(a => Date.parse(a.dueAt));
    if (!deadlines?.length) return;
    function update() {
      const time = Date.now();
      setNow(time);
      const next = Math.min(...deadlines!.filter(d => d > time));
      if (Number.isFinite(next)) timer = window.setTimeout(update, Math.min(next - time + 1, 2_147_483_647));
    }
    let timer = window.setTimeout(update, 0);
    return () => window.clearTimeout(timer);
  }, [list.data]);
  useEffect(() => {
    if (!decision) return;
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, [decision]);

  function startEdit(item?: Assignment) {
    uncertainDraft.current = null;
    setSelectedFileName("");
    setEditor({item, requestId: crypto.randomUUID()});
    setError(""); setNotice("");
  }
  function lessonLabel(s: Lesson) {
    return `Buổi ${s.sessionNumber}${s.title ? " · " + s.title : ""}${s.status === "CANCELLED" ? " (đã hủy)" : ""}`;
  }
  async function mutate(operation: () => Promise<void>, success: string, createPayload?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      await operation();
      if (!mounted.current) return;
      setEditor(null); setDecision(null); setNotice(success);
    } catch (cause) {
      if (!mounted.current) return;
      setDecision(null);
      setError(cause instanceof DocumentSaveError ? cause.message : errorMessage(cause));
      if (createPayload && !(cause instanceof DocumentSaveError) && (!(cause instanceof ApiRequestError) || cause.status >= 500 || cause.code === "INVALID_RESPONSE")) {
        uncertainDraft.current = createPayload;
        setError("Chưa xác nhận được kết quả lưu. Bạn có thể gửi lại đúng nội dung này hoặc quay lại danh sách để kiểm tra.");
      }
      if (cause instanceof ApiRequestError && cause.status === 401) clearSession();
    } finally {
      await client.invalidateQueries({queryKey: key});
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || flight.current) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    const value = (name: string) => String(fields.get(name) ?? "").trim();
    const title = value("title"), documentUrl = value("documentUrl"), rawScore = value("maxScore");
    if (!title) { setError("Nhập tiêu đề bài tập."); return; }
    if (documentUrl && !safeDriveUrl(documentUrl)) { setError("Nhập liên kết chia sẻ Google Drive hoặc Google Docs hợp lệ cho tài liệu."); return; }
    const instructions = formatDocumentInstructions(value("instructions"), documentUrl);
    const selectedFile = fields.get("file");
    const file = selectedFile instanceof File && selectedFile.name ? selectedFile : null;
    if (file) {
      const invalid = uploadError(file);
      if (invalid) { setError(invalid); return; }
      if (editor.item && !draftDocuments.isSuccess) { setError("Cần tải danh sách tài liệu hiện tại trước khi thay tệp."); return; }
    }
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(rawScore) || Number(rawScore) <= 0) {
      setError("Điểm tối đa phải từ 0,01 đến 999,99, với tối đa hai chữ số thập phân."); return;
    }
    let dueAt: string;
    try {
      nullableText(title, 200); nullableText(instructions, 10000, true);
      const local = deadlineLocal(value("dueAt"));
      if (!local) throw new Error("Nhập hạn nộp theo ngày/tháng/năm và giờ:phút (24 giờ).");
      dueAt = editor.item && localInput(editor.item.dueAt, vietnamTimeZone) === local
        ? editor.item.dueAt : localToInstant(local, vietnamTimeZone);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Kiểm tra lại hạn nộp."); return; }
    const body = {title, instructions: instructions || null, sessionId: value("sessionId") || null, dueAt, maxScore: Number(rawScore)};
    // FormData omits a selected disabled option when the linked session has been cancelled.
    if (!fields.has("sessionId") || (body.sessionId && !sessions.some(s => s.id === body.sessionId && s.status === "SCHEDULED"))) {
      setError("Chọn buổi học còn lịch hoặc chọn toàn khóa học."); return;
    }
    const item = editor.item;
    const createPayload = item ? undefined : JSON.stringify(body);
    if (!item && uncertainDraft.current && uncertainDraft.current !== createPayload) {
      setError("Hãy quay lại danh sách kiểm tra bản đã gửi trước khi tạo bài tập với nội dung khác."); return;
    }
    void mutate(async () => {
      const saved = item
        ? await authorized<Assignment>(session.accessToken, `${root}/assignments/${item.id}`, body, "PUT")
        : await authorized<Assignment>(session.accessToken, `${root}/assignments`, {...body, requestId: editor.requestId});
      if (!isAssignment(saved, course.id) || (item && saved.id !== item.id)) throw new Error("Invalid assignment response");
      if (!item && mounted.current) setPage(0);
      if (file) {
        const path = `${root}/assignments/${saved.id}/documents`;
        const replaceId = value("replaceDocumentId") || draftDocuments.data?.[0]?.id;
        const data = new FormData();
        data.set("file", file);
        try {
          const result = await apiRequest<AssignmentDocument>(replaceId ? path + "/" + replaceId : path, {
            method:"POST", headers:{Authorization:`Bearer ${session.accessToken}`}, credentials:"omit", cache:"no-store", body:data,
          });
          if (!validDocument(result)) throw new Error("Invalid document response");
        } catch (cause) {
          if (mounted.current) {
            const picker = form.elements.namedItem("file");
            if (picker instanceof HTMLInputElement) picker.value = "";
            setSelectedFileName("");
            setEditor({...editor, item:saved});
          }
          if (cause instanceof ApiRequestError && cause.status === 401) clearSession();
          throw new DocumentSaveError("Đã lưu bản nháp. Chưa xác nhận được tài liệu. " + errorMessage(cause) + " Kiểm tra tệp trước khi chọn tải lại.");
        } finally {
          await client.invalidateQueries({queryKey:["assignmentDocuments",session.account.id,path]});
        }
      }
    }, file ? "Đã lưu bài tập và tài liệu." : "Đã lưu bài tập.", createPayload);
  }
  function confirmDecision() {
    if (!decision) return;
    const {item, action} = decision;
    const path = `${root}/assignments/${item.id}`;
    void mutate(async () => {
      if (action === "delete") {
        await authorized(session.accessToken, path, undefined, "DELETE");
        if (mounted.current && page > 0 && list.data?.items.length === 1) setPage(page - 1);
      } else {
        const saved = await authorized<Assignment>(session.accessToken, path + "/publish", undefined, "POST");
        if (!isAssignment(saved, course.id) || saved.id !== item.id || saved.status !== "PUBLISHED") throw new Error("Invalid publication response");
      }
    }, action === "delete" ? "Đã xóa bản nháp." : "Đã xuất bản bài tập.");
  }
  function ask(item: Assignment, action: Decision["action"]) {
    setError(""); setNotice(""); setDecision({item, action});
  }

  return <section className={styles.assignments} aria-label="Bài tập của khóa học">
    <header className={styles.heading}><div><h3>Bài tập</h3><p>{course.name}</p></div>
      {list.isSuccess && editableCourse && !editor && <button type="button" className={styles.primary} disabled={busy} onClick={() => startEdit()}>Tạo bài tập</button>}
    </header>
    {error && <p role="alert" className={styles.alert}>{error}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {list.isPending ? <p role="status">Đang tải bài tập…</p> : list.isError ? <div role="alert" className={styles.alert}>
      <p>Chưa thể tải danh sách bài tập. {errorMessage(list.error)}</p><button type="button" onClick={() => void list.refetch()}>Thử lại</button>
    </div> : editor ? <form key={editor.requestId} className={styles.form} onSubmit={save} onChange={() => setError("")} noValidate>
      <h4>{editor.item ? "Chỉnh sửa bản nháp" : "Tạo bài tập"}</h4>
      <fieldset disabled={busy}><label>Tiêu đề bài tập<input name="title" required maxLength={200} defaultValue={editor.item?.title}/></label>
        <label>Hướng dẫn (không bắt buộc)<textarea name="instructions" maxLength={10000} rows={3} defaultValue={initialInstructions.text}/></label>
        <div className={styles.documents}>
          {editor.item && <AssignmentDocuments path={`${root}/assignments/${editor.item.id}/documents`} session={session}/>}
          {editor.item && draftDocuments.data && draftDocuments.data.length > 1 && <label>Tệp cần thay thế<select name="replaceDocumentId">
            {draftDocuments.data.map(doc => <option key={doc.id} value={doc.id}>{doc.fileName}</option>)}
          </select></label>}
          <label><span id="assignment-file-label">{draftDocuments.data?.length ? "Thay tệp tài liệu" : "Tệp tài liệu bài tập"}</span>
            <span className={styles.fileControl}>
              <input type="file" name="file" accept={documentAccept} aria-labelledby="assignment-file-label" aria-describedby="assignment-document-format"
                onChange={event => setSelectedFileName(event.currentTarget.files?.[0]?.name ?? "")}/>
              <span className={styles.fileAction} aria-hidden="true">{draftDocuments.data?.length ? "Chọn tệp thay thế" : "Chọn tệp"}</span>
              <span className={styles.fileName} aria-hidden="true">{selectedFileName || "Chưa chọn tệp"}</span>
            </span>
          </label>
          <small id="assignment-document-format">PDF hoặc DOCX, tối đa 5 MiB.</small>
          <label>Liên kết tài liệu Google Drive (thay cho tệp)<input name="documentUrl" type="url" defaultValue={initialInstructions.url ?? ""} aria-describedby="assignment-document-sharing"/></label>
          <small id="assignment-document-sharing">Nếu dùng liên kết, hãy cấp quyền xem cho học viên của khóa học.</small>
        </div>
        <label>Buổi học (không bắt buộc)<select name="sessionId" defaultValue={editor.item?.sessionId ?? ""}>
          <option value="">Toàn khóa học</option>
          {editor.item?.sessionId && !sessions.some(s => s.id === editor.item?.sessionId) && <option value={editor.item.sessionId}>Buổi học đã liên kết #{editor.item.sessionId}</option>}
          {sessions.map(s => <option key={s.id} value={s.id} disabled={s.status !== "SCHEDULED"}>{lessonLabel(s)}</option>)}
        </select></label>
        {lessons.isPending && <small role="status">Đang tải buổi học…</small>}
        {lessons.isError && <div role="alert">Chưa tải được danh sách buổi học. <button type="button" onClick={() => void lessons.refetch()}>Tải lại buổi học</button></div>}
        <div className={styles.fields}><AssignmentDeadline instant={editor.item?.dueAt}/>
          <label>Điểm tối đa<input name="maxScore" type="number" min="0.01" max="999.99" step="0.01" required defaultValue={editor.item?.maxScore}/></label></div>
        <div className={styles.actions}><button type="submit" className={styles.primary}>{busy ? "Đang lưu…" : "Lưu bản nháp"}</button>
          <button type="button" onClick={() => {setEditor(null); setError("");}}>Hủy</button></div>
      </fieldset>
    </form> : <>
      {lessons.isError && list.data.items.some(item => item.sessionId !== null) && <div role="alert">Chưa tải được thông tin buổi học. <button type="button" onClick={() => void lessons.refetch()}>Tải lại buổi học</button></div>}
      {!list.data.items.length && <p className={styles.empty}>{page === 0 ? "Khóa học này chưa có bài tập." : "Trang này chưa có bài tập."}</p>}
      {list.data.items.map(item => {
        const lesson = sessions.find(s => s.id === item.sessionId);
        const canEdit = editableCourse && item.status === "DRAFT";
        const instructions = splitDocumentInstructions(item.instructions);
        return <article key={item.id} aria-label={item.title} className={styles.card}>
          <div className={styles.heading}><h4>{item.title}</h4><span className={styles.badge} data-status={item.status}>{statusText[item.status]}</span></div>
          <dl className={styles.meta}><div><dt>Buổi học</dt><dd>{lesson ? lessonLabel(lesson) : item.sessionId ? `Buổi học #${item.sessionId}` : "Toàn khóa học"}</dd></div>
            <div><dt>Hạn nộp</dt><dd><time dateTime={item.dueAt}>{vietnamDateTime.format(new Date(item.dueAt))}</time> · giờ Việt Nam</dd></div>
            <div><dt>Điểm tối đa</dt><dd>{item.maxScore.toLocaleString("vi-VN")}</dd></div></dl>
          <details open={detailsId === item.id} onToggle={event => {
            if (event.currentTarget.open) setDetailsId(item.id);
            else setDetailsId(id => id === item.id ? null : id);
          }}><summary>Hướng dẫn và tài liệu</summary>{detailsId === item.id && <>
            {instructions.text && <p>{instructions.text}</p>}
            {instructions.url && <a href={instructions.url} target="_blank" rel="noopener noreferrer">Mở tài liệu trên Google Drive</a>}
            <AssignmentDocuments path={`${root}/assignments/${item.id}/documents`} session={session}/>
          </>}</details>
          {item.status === "PUBLISHED" && <AssignmentSubmissions path={`${root}/assignments/${item.id}/submissions`} session={session} maxScore={item.maxScore}/>}
          {canEdit && <div className={styles.actions}>
            {course.status === "PUBLISHED" && (item.sessionId === null || lesson?.status === "SCHEDULED") && Date.parse(item.dueAt) > now &&
              <button type="button" className={styles.primary} disabled={busy} onClick={() => ask(item,"publish")}>Xuất bản</button>}
            <button type="button" disabled={busy} onClick={() => startEdit(item)}>Chỉnh sửa</button>
            <button type="button" disabled={busy} onClick={() => ask(item,"delete")}>Xóa bản nháp</button>
          </div>}
        </article>;
      })}
      {(page > 0 || list.data.hasNext) && <nav aria-label="Phân trang bài tập" className={styles.actions}>
        <button type="button" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>Trang {page + 1}</span><button type="button" disabled={busy || !list.data.hasNext} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </>}
    {decision && <dialog ref={dialog} className={styles.dialog} aria-labelledby="assignment-decision-title" onCancel={e => {
      e.preventDefault(); if (!flight.current) setDecision(null);
    }}>
      <h4 id="assignment-decision-title">{decision.action === "delete" ? "Xóa bản nháp" : "Xuất bản bài tập"}</h4>
      <p><strong>{decision.item.title}</strong><br/>{course.name}</p>
      <p>{decision.action === "delete" ? "Bản nháp sẽ được xóa khỏi khóa học." : "Học viên đủ điều kiện trong khóa học sẽ thấy bài tập này. Sau khi xuất bản, bạn không thể chỉnh sửa bản nháp."}</p>
      <div className={styles.actions}><button type="button" disabled={busy} onClick={() => setDecision(null)}>Hủy</button>
        <button type="button" className={styles.primary} disabled={busy} onClick={confirmDecision}>{busy ? "Đang xử lý…" : decision.action === "delete" ? "Xác nhận xóa" : "Xác nhận xuất bản"}</button></div>
    </dialog>}
  </section>;
}

class DocumentSaveError extends Error {}
