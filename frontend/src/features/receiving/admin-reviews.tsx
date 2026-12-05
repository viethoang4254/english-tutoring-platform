"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useCallback, useEffect, useRef, useState} from "react";
import {adminMutation} from "../admin/admin-api";
import {formatReviewDate, ReviewDialog, ReviewFields, ReviewFilters, ReviewPagination, ReviewSection, ReviewStatusBadge} from "../admin/admin-review";
import ui from "../admin/admin-review.module.css";
import {type Session} from "../auth/browser-api";
import {adminPath, read, reasonError, statuses, type Page, type QueueItem, type Review} from "./receiving";
import {message, PrivateQr, useAccess, useLoad} from "./private-view";

const queueUrl = "/admin/dashboard?section=receiving";
type QueueStatus = "PENDING" | "APPROVED" | "REJECTED";

export function AdminReviews({session, id}: {session: Session; id?: string}) {
  const {denied, handle} = useAccess();
  const router = useRouter();
  const [status, setStatus] = useState<QueueStatus>("PENDING");
  const [page, setPage] = useState(0), [version, setVersion] = useState(0);
  const token = session.accessToken;
  const load = useCallback((signal: AbortSignal) => {
    const path = status === "PENDING" ? adminPath + "/pending?" : adminPath + "?status=" + status + "&";
    return read<Page<QueueItem>>(token, path + "page=" + page + "&size=20", signal);
  }, [token, page, status]);
  const result = useLoad(load, handle, version);

  if (denied) return <p role="alert">Bạn không có quyền xét duyệt tài khoản nhận tiền.</p>;
  if (id && !/^[1-9][0-9]*$/.test(id)) return <p role="alert">Mã hồ sơ không hợp lệ. <Link href={queueUrl}>Danh sách chờ</Link></p>;
  const items = result?.value?.items ?? [];

  return <section className={ui.panel} aria-labelledby="receiving-title">
    <h2 id="receiving-title">Hồ sơ tài khoản nhận tiền</h2>
    <div className={ui.toolbar}>
      <ReviewFilters label="Trạng thái xét duyệt ngân hàng" status={status} onChange={value => {setStatus(value); setPage(0);}}/>
      <button type="button" onClick={() => setVersion(v => v + 1)}>Cập nhật danh sách</button>
    </div>
    {!result ? <p role="status" className={ui.empty}>Đang tải danh sách…</p>
      : result.error ? <p role="alert">{result.error}</p>
      : items.length === 0 ? <p className={ui.empty}>{status === "PENDING" ? "Không có hồ sơ chờ trên trang này." : "Không có hồ sơ trên trang này."}</p>
      : <ul className={ui.rows}>
        {items.map(account => <li className={ui.row} key={account.id}>
          <div className={ui.identity}>
            <strong>{account.bankName}</strong>
            <p>{account.holderName}{account.accountNumber && " · " + account.accountNumber}</p>
          </div>
          <div>
            <strong>Gia sư #{account.teacherId}</strong>
            <time dateTime={account.submittedAt}>{formatReviewDate(account.submittedAt)}</time>
          </div>
          <div><ReviewStatusBadge status={status}>{statuses[status]}</ReviewStatusBadge></div>
          <Link className={ui.rowAction} href={queueUrl + "&id=" + account.id} scroll={false}
            aria-label={"Xem hồ sơ " + account.id}>Xem chi tiết</Link>
        </li>)}
      </ul>}
    {result?.value && (items.length > 0 || page > 0 || result.value.hasNext) && <ReviewPagination page={page}
      hasNext={result.value.hasNext} onChange={setPage}/>}
    {id && <ReviewDetail key={id} token={token} id={id} handle={handle}
      onClose={refresh => {
        if (refresh) {setPage(0); setVersion(v => v + 1);}
        router.replace(queueUrl, {scroll: false});
      }}/>}
  </section>;
}

function ReviewDetail({token, id, handle, onClose}: {
  token: string; id: string; handle: (error: unknown) => void; onClose: (refresh: boolean) => void;
}) {
  const [version, setVersion] = useState(0), [mode, setMode] = useState<"approve" | "reject">(), [reason, setReason] = useState("");
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const approveButton = useRef<HTMLButtonElement>(null), rejectButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null), reasonInput = useRef<HTMLTextAreaElement>(null);
  const restore = useRef<"approve" | "reject" | undefined>(undefined);
  useEffect(() => {
    const target = mode === "reject" ? reasonInput.current : mode === "approve" ? confirmButton.current :
      restore.current === "approve" ? approveButton.current : restore.current === "reject" ? rejectButton.current : null;
    if (target?.isConnected && !target.disabled) target.focus();
    restore.current = undefined;
  }, [mode]);
  const path = adminPath + "/" + id;
  const load = useCallback((signal: AbortSignal) => read<Review>(token, path, signal), [token, path]);
  const result = useLoad(load, handle, version), detail = result?.value;
  const account = detail?.account;

  async function decide() {
    if (flight.current || !mode || account?.reviewStatus !== "PENDING") return;
    const invalid = mode === "reject" && reasonError(reason);
    if (invalid) {setError(invalid); return;}
    flight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await adminMutation(token, path + "/" + mode, mode === "reject" ? {reason: reason.trim()} : undefined, "POST");
      setNotice("Đã ghi nhận quyết định xét duyệt.");
    } catch (e) {handle(e); setError(message(e));}
    finally {
      setMode(undefined); setReason(""); setVersion(v => v + 1); flight.current = false; setBusy(false);
    }
  }

  const close = () => onClose(Boolean(notice || error));
  return <ReviewDialog title="Chi tiết tài khoản nhận tiền" heading={account?.bankName ?? account?.bankCode}
    note={"Hồ sơ #" + id} onClose={close} busy={busy}
    status={account && <ReviewStatusBadge status={account.reviewStatus}>{statuses[account.reviewStatus]}</ReviewStatusBadge>}
    footer={account && (account.reviewStatus === "PENDING" ? <div className={ui.actions}>
      {mode ? <>
        <button ref={confirmButton} className="ui-button ui-button-primary" disabled={busy}
          onClick={() => void decide()}>{mode === "approve" ? "Xác nhận phê duyệt" : "Xác nhận từ chối"}</button>
        <button disabled={busy} onClick={() => {restore.current = mode; setMode(undefined); setReason(""); setError("");}}>Quay lại</button>
      </> : <>
        <button ref={approveButton} className="ui-button ui-button-primary" onClick={() => setMode("approve")}>Phê duyệt</button>
        <button ref={rejectButton} onClick={() => setMode("reject")}>Từ chối</button>
      </>}
    </div> : <button onClick={close}>Đóng</button>)}>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!result ? <p role="status">Đang tải hồ sơ…</p> : !detail || !account ? <>
      <p role="alert">{result.error}</p>
      <div className={ui.actions}><button type="button" onClick={() => setVersion(v => v + 1)}>Thử lại</button></div>
    </> : <>
      <div className={ui.detailGrid}>
        <ReviewSection title="Thông tin gia sư">
          <ReviewFields fields={[
            ["Mã gia sư", "#" + detail.teacherId],
            ["Ngày gửi", formatReviewDate(account.createdAt)],
          ]}/>
        </ReviewSection>
        <ReviewSection title="Tài khoản nhận tiền">
          <ReviewFields fields={[
            ["Chủ tài khoản", account.holderName],
            ["Số tài khoản", account.accountNumber],
          ]}/>
          {account.hasQrImage && <PrivateQr token={token} path={path + "/qr-image"} handle={handle}/>}
        </ReviewSection>
        <ReviewSection title="Lịch sử xét duyệt" wide>
          <ReviewFields fields={[
            ["Trạng thái", statuses[account.reviewStatus] + " · " + (account.selectionStatus === "ACTIVE" ? "Đang sử dụng" : "Không được chọn")],
            ["Người xét duyệt", detail.reviewedBy ? "Quản trị viên #" + detail.reviewedBy : "Chưa xét duyệt"],
            ["Ngày xét duyệt", detail.reviewedAt ? formatReviewDate(detail.reviewedAt) : "Chưa xét duyệt"],
          ]}/>
          {detail.rejectionReason && <div className={ui.detailNote}>
            <strong>Lý do từ chối</strong><p className={ui.longText}>{detail.rejectionReason}</p>
          </div>}
        </ReviewSection>
      </div>
      {account.reviewStatus === "PENDING" && mode && <fieldset disabled={busy}>
        <legend>{mode === "approve" ? "Xác nhận phê duyệt" : "Từ chối hồ sơ"}</legend>
        {mode === "approve" ? <p>Tài khoản này sẽ được chọn để nhận tiền và thay thế tài khoản đang sử dụng của gia sư. Việc xét duyệt không xác minh quyền sở hữu tại ngân hàng.</p>
          : <label>Lý do từ chối<textarea ref={reasonInput} required maxLength={2000} rows={3} value={reason} onChange={e => setReason(e.target.value)}/></label>}
      </fieldset>}
    </>}
  </ReviewDialog>;
}
