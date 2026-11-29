"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ApiRequestError } from "../../lib/api";
import { vietnamDateTime } from "../../lib/vi";
import { safeDriveUrl } from "../assignment/drive-links";
import { authorized, type Session } from "../auth/browser-api";
import { validGrade, type Grade } from "../assignment/grade";
import { useSession } from "../auth/session-provider";
import { read } from "../receiving/receiving";
import styles from "./teacher-assignments.module.css";

type Submission = {studentId:string; studentName:string; answer?:string|null; driveUrl:string|null; submittedAt:string; grade?:Grade|null};
type SubmissionPage = {items:Submission[]; page:number; hasNext:boolean};

type Props = {path:string; session:Session; maxScore:number};

export function AssignmentSubmissions({path,session,maxScore}: Props) {
  const [open,setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary>Bài học viên đã nộp</summary>
    {open && <SubmissionList path={path} session={session} maxScore={maxScore}/>}
  </details>;
}

function Grading({path,session,maxScore,grade,onRefresh}: Props & {grade:Grade|null; onRefresh:()=>Promise<void>}) {
  const {clearSession} = useSession();
  const [edit,setEdit] = useState<{score:string; feedback:string; version:string|null}|null>(null);
  const [saving,setSaving] = useState(false);
  const lock = useRef(false);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  function open() {
    setEdit({score:grade?.score?.toString() ?? "", feedback:grade?.feedback ?? "", version:grade?.gradedAt ?? null});
    setNotice(""); setError("");
  }
  async function save(event:React.FormEvent) {
    event.preventDefault();
    if (!edit || lock.current) return;
    const score = edit.score === "" ? null : Number(edit.score);
    const feedback = edit.feedback.trim() || null;
    if (score === null && feedback === null) {setError("Nhập điểm hoặc nhận xét để lưu kết quả."); return;}
    lock.current=true; setSaving(true); setNotice(""); setError("");
    try {
      const saved=await authorized<Grade>(session.accessToken,path,{score,feedback,expectedGradedAt:edit.version},"PUT");
      if (!validGrade(saved,maxScore)) throw new Error("Invalid grading receipt");
      setEdit(null); setNotice("Đã lưu kết quả chấm bài.");
      await onRefresh();
    } catch (failure) {
      if (failure instanceof ApiRequestError && failure.status===401) {clearSession(); return;}
      if (failure instanceof ApiRequestError && failure.code==="GRADE_CHANGED") {
        await onRefresh();
        setError("Kết quả đã thay đổi. Hãy đối chiếu với kết quả hiện tại trước khi sửa lại.");
      } else {
        setError(failure instanceof ApiRequestError && failure.status===400
          ? "Kiểm tra điểm và nhận xét trước khi lưu." : "Chưa xác nhận được kết quả. Vui lòng thử lại.");
      }
    } finally {lock.current=false; setSaving(false);}
  }
  return <div className={styles.grading}>
    <strong>{grade ? "Đã chấm" : "Chưa chấm"}</strong>
    {grade && <div>{grade.score !== null && <b>Điểm: {grade.score.toLocaleString("vi-VN")} / {maxScore.toLocaleString("vi-VN")}</b>}
      {grade.feedback && <p>{grade.feedback}</p>}<time dateTime={grade.gradedAt}>{vietnamDateTime.format(new Date(grade.gradedAt))}</time></div>}
    {edit ? <form onSubmit={save} className={styles.gradeForm}><fieldset disabled={saving}>
      <label>Điểm (tối đa {maxScore.toLocaleString("vi-VN")})<input type="number" inputMode="decimal" min="0" max={maxScore} step="0.01"
        value={edit.score} onChange={event=>setEdit({...edit,score:event.target.value})}/></label>
      <label>Nhận xét của gia sư<textarea maxLength={4000} rows={3} value={edit.feedback}
        onChange={event=>setEdit({...edit,feedback:event.target.value})}/></label>
      <div className={styles.actions}><button className={styles.primary} disabled={edit.version !== (grade?.gradedAt ?? null)}>{saving ? "Đang lưu…" : "Lưu kết quả"}</button>
        <button type="button" onClick={()=>{setEdit(null);setError("");}}>Hủy</button></div>
      </fieldset></form> : <button type="button" onClick={open}>{grade ? "Sửa kết quả" : "Chấm bài"}</button>}
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </div>;
}

function SubmissionList({path,session,maxScore}: Props) {
  const [page,setPage] = useState(0);
  const {clearSession} = useSession();
  const result = useQuery({
    queryKey:["assignmentSubmissions", session.account.id, path, page], retry:false, gcTime:0,
    queryFn:async ({signal}) => {
      // A discarded development mount should never send the private submissions request.
      await Promise.resolve();
      signal.throwIfAborted();
      const data = await read<SubmissionPage>(session.accessToken, path + `?page=${page}&size=20`, signal);
      if (data.page !== page || typeof data.hasNext !== "boolean" || !Array.isArray(data.items) ||
        !data.items.every(item => item && typeof item.studentId==="string" && typeof item.studentName==="string" &&
          (item.grade == null || validGrade(item.grade,maxScore)) && (item.answer==null || typeof item.answer==="string") &&
          (item.driveUrl===null || typeof item.driveUrl==="string") && Number.isFinite(Date.parse(item.submittedAt)))) throw new Error("Invalid submission page");
      return data;
    },
  });
  useEffect(() => {
    if (result.error instanceof ApiRequestError && result.error.status===401) clearSession();
  },[result.error,clearSession]);
  if (result.isPending) return <p role="status">Đang tải bài đã nộp…</p>;
  if (result.isError) return <p role="alert">Chưa tải được bài đã nộp. <button type="button" onClick={() => void result.refetch()}>Thử lại</button></p>;
  return <>
    {result.data.items.length ? <ul className={styles.submissions}>{result.data.items.map(item => {
      const href = safeDriveUrl(item.driveUrl);
      return <li key={item.studentId}><div><strong>{item.studentName}</strong><br/><time dateTime={item.submittedAt}>{vietnamDateTime.format(new Date(item.submittedAt))}</time></div>
        {href ? <a href={href} target="_blank" rel="noopener noreferrer">Mở bài trên Google Drive</a>
          : item.answer?.trim() ? <p>{item.answer}</p> : <span>Không có liên kết Google Drive.</span>}
        {item.grade !== undefined && <Grading path={path + "/" + item.studentId + "/grade"} session={session} maxScore={maxScore}
          grade={item.grade} onRefresh={async () => { await result.refetch(); }}/>}
      </li>;
    })}</ul> : <p>Chưa có bài nộp.</p>}
    {(page>0 || result.data.hasNext) && <nav className={styles.actions} aria-label="Phân trang bài đã nộp">
      <button type="button" disabled={!page} onClick={() => setPage(page-1)}>Trang trước</button><span>Trang {page+1}</span>
      <button type="button" disabled={!result.data.hasNext} onClick={() => setPage(page+1)}>Trang sau</button>
    </nav>}
  </>;
}
