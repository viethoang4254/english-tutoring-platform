"use client";

import ui from "../admin/admin-review.module.css";
import {formatReviewDate, ReviewDialog, ReviewFields, ReviewFilters, ReviewPagination, ReviewSection, ReviewStatusBadge} from "../admin/admin-review";
import {adminMutation} from "../admin/admin-api";
import {useCallback, useEffect, useId, useRef, useState} from "react";
import {statusLabels} from "../../lib/vi";
import {ApiRequestError} from "../../lib/api";
import {authorized, type Session} from "../auth/browser-api";

type Item = {fullName?: string; email?: string; id: string; teacherId: string; status: "PENDING" | "APPROVED" | "REJECTED"; submittedAt: string};
type Queue = {items: Item[]; page: number; size: number; hasNext: boolean};
type Detail = Item & {
  specialization: string; teachingExperience: string; introduction: string;
  reviewedBy: string | null; reviewedAt: string | null; rejectionReason: string | null;
};
type Applicant = {id: string; fullName: string; email: string};
const root = "/admin/teacher-applications";
const id = (value: string) => typeof value === "string" && /^[1-9][0-9]*$/.test(value);

async function readApplicant(token: string, teacherId: string) {
  const value = await authorized<Applicant>(token, "/admin/users/" + teacherId);
  if (!value || value.id !== teacherId) throw new Error("Invalid applicant");
  return value;
}

export function AdminApplications({session, busy, run, message}: {
  session: Session; busy: boolean; run: (work: () => Promise<void>) => Promise<void>; message: string;
}) {
  const confirmationDialog = useRef<HTMLDialogElement>(null), flight = useRef(false);
  const rejectFormId = useId();
  const [detailTrigger, setDetailTrigger] = useState<HTMLButtonElement | null>(null);
  const [confirmation, setConfirmation] = useState<{action: "approve" | "reject"; reason?: string} | null>(null);
  useEffect(() => {
    if (confirmation) confirmationDialog.current?.showModal();
    else confirmationDialog.current?.close();
  }, [confirmation]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Item["status"]>("PENDING");
  const [applicant, setApplicant] = useState<Applicant | null>(null);
  const [identity, setIdentity] = useState<Pick<Applicant, "id" | "fullName"> | null>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reviewable, setReviewable] = useState(false);
  const [notice, setNotice] = useState("");
  const teacherId = detail?.teacherId;
  const listedName = detail?.fullName?.trim() || queue?.items.find(item => item.id === detail?.id)?.fullName?.trim();
  const teacherName = (applicant?.id === teacherId ? applicant?.fullName?.trim() : undefined) || listedName ||
    (identity?.id === teacherId ? identity?.fullName : undefined);

  useEffect(() => {
    if (!teacherId || listedName) return;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      try {
        const value = await readApplicant(session.accessToken, teacherId);
        const fullName = value.fullName?.trim();
        if (active && fullName) setIdentity({id: value.id, fullName});
      } catch {
        // Keep the application usable if its optional account name cannot be read.
      }
    });
    return () => {active = false;};
  }, [session.accessToken, teacherId, listedName]);

  const loadQueue = useCallback(async (page = 0, clearDetail = true) => {
    setQueue(null); setApplicant(null);
    if (clearDetail) {setDetail(null); setReviewable(false);}
    const path = !search && status === "PENDING"
      ? root + "/pending?page=" + page + "&size=20"
      : root + "?" + new URLSearchParams({status, page: String(page), size: "20", ...(search ? {search} : {})});
    const result = await authorized<Queue>(session.accessToken, path);
    if (!result || result.page !== page || result.size !== 20 || typeof result.hasNext !== "boolean" ||
      !Array.isArray(result.items) || result.items.some(item => !id(item.id) || !id(item.teacherId) || item.status !== status)) {
      throw new Error("Invalid queue response");
    }
    setQueue(result);
  }, [session.accessToken, status, search]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {if (active) void run(() => loadQueue());});
    return () => {active = false;};
  }, [loadQueue, run]);

  async function loadDetail(applicationId: string) {
    setDetail(null); setApplicant(null); setReviewable(false);
    const result = await authorized<Detail>(session.accessToken, root + "/" + applicationId);
    if (!result || result.id !== applicationId || !id(result.teacherId) || !["PENDING", "APPROVED", "REJECTED"].includes(result.status)) {
      throw new Error("Invalid application response");
    }
    setDetail(result); setReviewable(result.status === "PENDING");
  }

  async function review(action: "approve" | "reject", reason?: string) {
    if (!detail || !reviewable || flight.current) return;
    if (action === "reject" && (!reason?.trim() || reason.includes("\0"))) throw new ApiRequestError(400, "INVALID_REQUEST", "Invalid input");
    flight.current = true;
    const selectedId = detail.id, page = queue?.page ?? 0;
    setReviewable(false); setNotice("");
    try {
      await adminMutation<void>(session.accessToken, root + "/" + selectedId + "/" + action, action === "reject" ? {reason: reason!} : undefined);
    } catch (error) {
      flight.current = false;
      // Read committed state after conflicts/uncertainty; never replay a review mutation.
      setNotice("Chưa xác nhận được kết quả xét duyệt. Vui lòng kiểm tra hồ sơ đã cập nhật trước khi tiếp tục.");
      if (error instanceof ApiRequestError && [401, 403].includes(error.status)) {setDetail(null); throw error;}
      try {await loadDetail(selectedId); await loadQueue(page, false);}
      catch (lookupError) {setDetail(null); setApplicant(null); setReviewable(false); throw lookupError;}
      throw error;
    }
    flight.current = false;
    setDetail(null);
    setNotice(action === "approve" ? "Đã phê duyệt hồ sơ." : "Đã từ chối hồ sơ.");
    await loadQueue(page);
  }

  return <section className={ui.panel} aria-labelledby="admin-applications-title">
    <h2 id="admin-applications-title">Duyệt hồ sơ gia sư</h2>
    <div className={ui.toolbar}>
      <form className={ui.search} onSubmit={event => {
        event.preventDefault();
        const next = String(new FormData(event.currentTarget).get("search") ?? "").trim();
        if (next === search) void run(() => loadQueue());
        else {setQueue(null); setSearch(next);}
      }}>
        <input type="search" name="search" aria-label="Tìm ứng viên" placeholder="Tìm theo tên hoặc email" maxLength={100}/>
        <button className="ui-button ui-button-primary" disabled={busy}>Tìm hồ sơ</button>
      </form>
      <ReviewFilters label="Trạng thái xét duyệt giáo viên" status={status} busy={busy} onChange={value => {
        if (status === value) return;
        setStatus(value); setQueue(null); setDetail(null); setApplicant(null); setReviewable(false);
      }}/>
      <button type="button" disabled={busy} aria-label={status === "PENDING" ? "Cập nhật danh sách chờ xét duyệt" : "Cập nhật danh sách hồ sơ"}
        onClick={() => void run(() => loadQueue())}>Làm mới</button>
    </div>
    {notice && !detail && <p role="status">{notice}</p>}
    {!queue && busy && <p role="status" className={ui.empty}>Đang tải hồ sơ…</p>}
    {queue && <>
      {queue.items.length === 0 ? <p className={ui.empty}>{status === "PENDING" ? "Không có hồ sơ chờ xét duyệt trên trang này." : "Không có hồ sơ trên trang này."}</p>
        : <ul className={ui.rows}>
          {queue.items.map(item => <li className={ui.row} key={item.id}>
            <div className={ui.identity}>
              <strong>{item.fullName ?? "Gia sư " + item.teacherId}</strong>
              {item.email && <p>{item.email}</p>}
              <small>Hồ sơ #{item.id}</small>
            </div>
            <div><time dateTime={item.submittedAt}>{formatReviewDate(item.submittedAt)}</time></div>
            <div><ReviewStatusBadge status={item.status}>{statusLabels[item.status]}</ReviewStatusBadge></div>
            <button className={ui.rowAction} disabled={busy} aria-label={"Xem hồ sơ " + item.id}
              onClick={event => {setDetailTrigger(event.currentTarget); void run(() => loadDetail(item.id));}}>Xem chi tiết</button>
          </li>)}
        </ul>}
      {(queue.items.length > 0 || queue.page > 0 || queue.hasNext) && <ReviewPagination page={queue.page} busy={busy}
        hasNext={queue.hasNext && (queue.page + 1) * 20 <= 2147483647} onChange={page => void run(() => loadQueue(page))}/>}
    </>}
    {detail && <ReviewDialog title="Chi tiết hồ sơ gia sư" heading={teacherName || "Gia sư #" + detail.teacherId}
      note={"Hồ sơ #" + detail.id} avatar busy={busy} returnFocus={detailTrigger}
      status={<ReviewStatusBadge status={detail.status}>{statusLabels[detail.status]}</ReviewStatusBadge>}
      onClose={() => {setDetail(null); setApplicant(null); setReviewable(false);}}
      footer={<>
        <button disabled={busy} onClick={() => void run(async () => {
          setApplicant(null);
          setApplicant(await readApplicant(session.accessToken, detail.teacherId));
        })}>Xem tài khoản ứng viên</button>
        {detail.status === "PENDING" && <div className={ui.actions}>
          <button type="submit" form={rejectFormId} disabled={busy || !reviewable}>Từ chối hồ sơ</button>
          <button className="ui-button ui-button-primary" disabled={busy || !reviewable}
            onClick={() => setConfirmation({action: "approve"})}>Phê duyệt hồ sơ</button>
        </div>}
      </>}>
      {message && <p role="alert">{message}</p>}
      {notice && <p role="status">{notice}</p>}
      <section className={ui.detailGrid} aria-label="Chi tiết hồ sơ">
        <ReviewSection title="Thông tin gia sư">
          <ReviewFields fields={[
            ["Mã gia sư", "#" + detail.teacherId],
            ["Ngày gửi", formatReviewDate(detail.submittedAt)],
            ...(detail.email ? [["Email", detail.email] as const] : []),
          ]}/>
          {applicant && <p role="status">{applicant.fullName} · {applicant.email}</p>}
        </ReviewSection>
        <ReviewSection title="Chuyên môn và kinh nghiệm giảng dạy">
          <ReviewFields fields={[
            ["Chuyên môn", detail.specialization],
            ["Kinh nghiệm giảng dạy", detail.teachingExperience],
          ]}/>
        </ReviewSection>
        <ReviewSection title="Giới thiệu bản thân" wide>
          <p className={ui.longText}>{detail.introduction}</p>
        </ReviewSection>
        <ReviewSection title="Thông tin xét duyệt" wide>
          <ReviewFields fields={[
            ["Trạng thái", statusLabels[detail.status]],
            ["Mã người xét duyệt", detail.reviewedBy ?? "Chưa xét duyệt"],
            ["Ngày xét duyệt", detail.reviewedAt ? formatReviewDate(detail.reviewedAt) : "Chưa xét duyệt"],
          ]}/>
          {detail.rejectionReason && <div className={ui.detailNote}>
            <strong>Lý do từ chối</strong><p className={ui.longText}>{detail.rejectionReason}</p>
          </div>}
        </ReviewSection>
      </section>
      {detail.status === "PENDING" && <form id={rejectFormId} key={detail.id} onSubmit={event => {
        event.preventDefault();
        const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
        if (!reason.trim() || reason.includes("\0")) {
          void run(async () => {throw new ApiRequestError(400, "INVALID_REQUEST", "Invalid input");});
          return;
        }
        setConfirmation({action: "reject", reason});
      }}>
        <fieldset disabled={busy || !reviewable}>
          <label>Lý do từ chối<textarea name="reason" required maxLength={2000} rows={3}/></label>
        </fieldset>
      </form>}
    </ReviewDialog>}
    <dialog ref={confirmationDialog} className={ui.confirm} aria-label="Xác nhận xét duyệt"
      onCancel={event => {event.preventDefault(); if (!busy) setConfirmation(null);}}>
      <h3>{confirmation?.action === "approve" ? "Phê duyệt" : "Từ chối"} hồ sơ {detail?.id}?</h3>
      <p>Quyết định sẽ được lưu vào lịch sử xét duyệt.</p>
      {confirmation?.reason && <p>{confirmation.reason}</p>}
      <div className={ui.actions}>
        <button className="ui-button ui-button-primary" disabled={busy} onClick={() => {
          if (!confirmation) return;
          const choice = confirmation;
          void run(async () => {try {await review(choice.action, choice.reason);} finally {setConfirmation(null);}});
        }}>Xác nhận quyết định</button>
        <button disabled={busy} onClick={() => setConfirmation(null)}>Hủy</button>
      </div>
    </dialog>
  </section>;
}
