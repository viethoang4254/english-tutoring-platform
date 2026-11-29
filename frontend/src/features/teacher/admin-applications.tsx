"use client";

import ui from "./admin-applications.module.css";
import { adminMutation } from "../admin/admin-api";
import { useCallback, useEffect, useRef, useState } from "react";
import { statusLabels } from "../../lib/vi";
import { ApiRequestError } from "../../lib/api";
import { authorized, type Session } from "../auth/browser-api";

type Item = { fullName?:string; email?:string; id: string; teacherId: string; status: "PENDING" | "APPROVED" | "REJECTED"; submittedAt: string };
type Queue = { items: Item[]; page: number; size: number; hasNext: boolean };
type Detail = Omit<Item, "status"> & {
  status: "PENDING" | "APPROVED" | "REJECTED";
  specialization: string; teachingExperience: string; introduction: string;
  reviewedBy: string | null; reviewedAt: string | null; rejectionReason: string | null;
};
const formatDate = (value:string) => {
  const date=new Date(value);
  return Number.isNaN(date.getTime()) ? "Kh\u00f4ng x\u00e1c \u0111\u1ecbnh" : new Intl.DateTimeFormat("vi-VN", {
    day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Ho_Chi_Minh",
  }).format(date) + " (GMT+7)";
};
const root = "/admin/teacher-applications";
const id = (value: string) => typeof value === "string" && /^[1-9][0-9]*$/.test(value);

export function AdminApplications({ session, busy, run }: {
  session: Session; busy: boolean; run: (work: () => Promise<void>) => Promise<void>;
}) {
  const dialog=useRef<HTMLDialogElement>(null),flight=useRef(false);
  const [confirmation,setConfirmation]=useState<{action:"approve"|"reject";reason?:string}|null>(null);
  useEffect(()=>{if(confirmation)dialog.current?.showModal();else dialog.current?.close();},[confirmation]);
  const [search,setSearch]=useState("");
  const [status,setStatus]=useState("PENDING");
  const [applicant,setApplicant]=useState<{id:string;fullName:string;email:string}|null>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reviewable, setReviewable] = useState(false);
  const [notice, setNotice] = useState("");

  const loadQueue = useCallback(async (page = 0, clearDetail = true) => {
    setQueue(null);setApplicant(null);
    if (clearDetail) { setDetail(null); setApplicant(null); setReviewable(false); }
    const result = await authorized<Queue>(session.accessToken, !search&&status==="PENDING"?`${root}/pending?page=${page}&size=20`:`${root}?status=${status}&page=${page}&size=20${search?`&search=${encodeURIComponent(search)}`:""}`);
    if (!result || result.page !== page || result.size !== 20 || typeof result.hasNext !== "boolean" ||
        !Array.isArray(result.items) || result.items.some(item => !id(item.id) || !id(item.teacherId) || item.status !== status)) throw new Error("Invalid queue response");
    setQueue(result);
  },[session.accessToken,status,search]);
  useEffect(()=>{let active=true;Promise.resolve().then(()=>{if(active)void run(()=>loadQueue());});return()=>{active=false;};},[loadQueue,run]);
  async function loadDetail(applicationId: string) {
    setDetail(null); setApplicant(null); setReviewable(false);
    const result = await authorized<Detail>(session.accessToken, `${root}/${applicationId}`);
    if (!result || result.id !== applicationId || !id(result.teacherId) || !["PENDING", "APPROVED", "REJECTED"].includes(result.status)) throw new Error("Invalid application response");
    setDetail(result); setReviewable(result.status === "PENDING");
  }
  async function review(action: "approve" | "reject", reason?: string) {
    if (!detail || !reviewable || flight.current) return;
    if (action === "reject" && (!reason?.trim() || reason.includes("\0"))) throw new ApiRequestError(400, "INVALID_REQUEST", "Invalid input");
    flight.current=true;
    const selectedId = detail.id; const page = queue?.page ?? 0;
    setReviewable(false); setNotice("");
    try {
      await adminMutation<void>(session.accessToken, `${root}/${selectedId}/${action}`, action === "reject" ? { reason: reason! } : undefined);
    } catch (error) {
      flight.current=false;
      // Read committed state after conflicts/uncertainty; never replay a review mutation.
      setNotice("Chưa xác nhận được kết quả xét duyệt. Vui lòng kiểm tra hồ sơ đã cập nhật trước khi tiếp tục.");
      if (error instanceof ApiRequestError && [401, 403].includes(error.status)) { setDetail(null); throw error; }
      try { await loadDetail(selectedId); await loadQueue(page, false); }
      catch (lookupError) { setDetail(null); setApplicant(null); setReviewable(false); throw lookupError; }
      throw error;
    }
    flight.current=false;
    setDetail(null);
    setNotice(action === "approve" ? "Đã phê duyệt hồ sơ." : "Đã từ chối hồ sơ.");
    await loadQueue(page);
  }

  return <section className={ui.approvals} aria-labelledby="admin-applications-title">
    <h2 id="admin-applications-title">Duyệt hồ sơ gia sư</h2>
    <p>Xem hồ sơ đăng ký và quản lý quyết định xét duyệt.</p>
    <form className={ui.filters} onSubmit={e=>{e.preventDefault();const next=String(new FormData(e.currentTarget).get("search")??"").trim();if(next===search)void run(()=>loadQueue());else {setQueue(null);setSearch(next);}}}><label>Tìm ứng viên<input name="search" maxLength={100}/></label><button disabled={busy}>Tìm hồ sơ</button><button type="button" disabled={busy} aria-label={status==="PENDING"?"Cập nhật danh sách chờ xét duyệt":"Cập nhật danh sách hồ sơ"} onClick={() => void run(() => loadQueue())}>Làm mới</button></form>
    <nav aria-label="Trạng thái xét duyệt giáo viên">{[["PENDING","Chờ duyệt"],["APPROVED","Đã duyệt"],["REJECTED","Đã từ chối"]].map(([value,label])=><button disabled={busy} key={value} aria-pressed={status===value} onClick={()=>{if(status===value)return;setStatus(value);setQueue(null);setDetail(null);setApplicant(null);setReviewable(false);}}>{label}</button>)}</nav>
    {notice&&<p role="status">{notice}</p>}

    {!queue&&busy&&<p role="status" className={ui.loading}>Đang tải hồ sơ…</p>}
    {queue && <>

      {queue.items.length === 0 ? <p>{status==="PENDING"?"Không có hồ sơ chờ xét duyệt trên trang này.":"Không có hồ sơ trên trang này."}</p> : <ul className={ui.list}>
        {queue.items.map(item => <li key={item.id}>
          <div><strong>{item.fullName??`Gia sư ${item.teacherId}`}</strong>{item.email&&<p>{item.email}</p>}<small>Hồ sơ {item.id}</small></div><span className={ui.badge}>{statusLabels[item.status]}</span>
          <time dateTime={item.submittedAt}>{formatDate(item.submittedAt)}</time>{" "}
          <button disabled={busy} onClick={() => void run(() => loadDetail(item.id))} aria-label={`Xem hồ sơ ${item.id}`}>Xem chi tiết</button>
        </li>)}
      </ul>}
      {(queue.items.length>0||queue.page>0||queue.hasNext)&&<div className={ui.actions}>
        <button disabled={busy || queue.page === 0} onClick={() => void run(() => loadQueue(queue.page - 1))}>Trang trước</button>
        <button disabled={busy || !queue.hasNext || (queue.page + 1) * 20 > 2147483647} onClick={() => void run(() => loadQueue(queue.page + 1))}>Trang sau</button>
        <span>Trang {queue.page+1}</span>
      </div>}
    </>}
    {detail && <section className={ui.detail} aria-label="Chi tiết hồ sơ">
      <h3>Hồ sơ {detail.id}</h3>
      <button disabled={busy} onClick={()=>void run(async()=>{setApplicant(null);const value=await authorized<{id:string;fullName:string;email:string}>(session.accessToken,`/admin/users/${detail.teacherId}`);if(!value||value.id!==detail.teacherId)throw new Error("Invalid applicant");setApplicant(value);})}>Xem tài khoản ứng viên</button>
      {applicant&&<p>{applicant.fullName} · {applicant.email}</p>}
      <dl className={ui.details}>
        <dt>Mã gia sư</dt><dd>{detail.teacherId}</dd>
        <dt>Trạng thái</dt><dd>{statusLabels[detail.status]}</dd>
        <dt>Chuyên môn</dt><dd>{detail.specialization}</dd>
        <dt>Kinh nghiệm giảng dạy</dt><dd>{detail.teachingExperience}</dd>
        <dt>Giới thiệu</dt><dd>{detail.introduction}</dd>
        <dt>Ngày gửi</dt><dd>{formatDate(detail.submittedAt)}</dd>
        <dt>Mã người xét duyệt</dt><dd>{detail.reviewedBy ?? "Chưa xét duyệt"}</dd>
        <dt>Ngày xét duyệt</dt><dd>{detail.reviewedAt ? formatDate(detail.reviewedAt) : "Chưa xét duyệt"}</dd>
        <dt>Lý do từ chối</dt><dd>{detail.rejectionReason ?? "Không có"}</dd>
      </dl>
      {detail.status === "PENDING" && <>
        <button disabled={busy || !reviewable} onClick={() => setConfirmation({action:"approve"})}>Phê duyệt hồ sơ</button>
        <form key={detail.id} onSubmit={event => {
          event.preventDefault(); const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
          if(!reason.trim()||reason.includes("\0")){void run(async()=>{throw new ApiRequestError(400,"INVALID_REQUEST","Invalid input");});return;}
          setConfirmation({action:"reject",reason});
        }}><fieldset disabled={busy || !reviewable}><label>Lý do từ chối<textarea name="reason" required maxLength={2000} rows={3} /></label>
          <button type="submit">Từ chối hồ sơ</button>
        </fieldset></form>
      </>}
    </section>}
    <dialog ref={dialog} className={ui.dialog} aria-label="Xác nhận xét duyệt" onCancel={e=>{e.preventDefault();if(!busy)setConfirmation(null);}}>
      <h3>{confirmation?.action==="approve"?"Phê duyệt":"Từ chối"} hồ sơ {detail?.id}?</h3>
      <p>Quyết định sẽ được lưu vào lịch sử xét duyệt.</p>
      {confirmation?.reason&&<p>{confirmation.reason}</p>}
      <div className={ui.actions}><button disabled={busy} onClick={()=>{if(!confirmation)return;const choice=confirmation;void run(async()=>{try{await review(choice.action,choice.reason);}finally{setConfirmation(null);}});}}>Xác nhận quyết định</button><button disabled={busy} onClick={()=>setConfirmation(null)}>Hủy</button></div>
    </dialog>
  </section>;
}
