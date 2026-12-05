"use client";

import {useCallback, useEffect, useRef, useState, type FormEvent} from "react";
import {apiRequest, ApiRequestError} from "../../lib/api";
import type {Session} from "../auth/browser-api";
import banks from "./bank-options.json";
import {fieldsError, imageError, privateRequest, read, statuses, teacherPath, type Account, type Page} from "./receiving";
import {message, PrivateQr, useAccess, useLoad} from "./private-view";
import styles from "./teacher-accounts.module.css";

const bins=banks.map(bank=>bank.bin);
async function currentAccounts(token:string,signal:AbortSignal){
  let active:Account|undefined,pending:Account|undefined,latest:Account|undefined,rejected:Account|undefined;
  for(let page=0;;page++){
    const batch=await read<Page<Account>>(token,`${teacherPath}?page=${page}&size=100`,signal);
    if(batch.page!==page||!Array.isArray(batch.items)||(batch.hasNext&&!batch.items.length))throw new Error("Invalid page");
    latest ??= batch.items[0];
    active ??= batch.items.find(a=>a.selectionStatus==="ACTIVE"&&a.reviewStatus==="APPROVED");
    pending ??= batch.items.find(a=>a.reviewStatus==="PENDING");
    // The updated API includes only the current actionable rejection, even if an active row sorts first.
    rejected ??= batch.items.find(a=>a.reviewStatus==="REJECTED"&&a.selectionStatus==="INACTIVE"&&a.rejectionReason!==undefined);
    if(!batch.hasNext)return {active,pending,latest,rejected};
  }
}
export function TeacherAccounts({session}:{session:Session}) {
  const token=session.accessToken,{denied,handle}=useAccess();
  const [version,setVersion]=useState(0),[changing,setChanging]=useState(false),[notice,setNotice]=useState("");
  const load=useCallback((signal:AbortSignal)=>currentAccounts(token,signal),[token]);
  const result=useLoad(load,handle,version);
  function refresh(){setChanging(false);setVersion(v=>v+1);}
  if(denied)return <p role="alert">Bạn không có quyền xem tài khoản nhận tiền.</p>;
  const {active,pending,latest,rejected}=result?.value??{};
  // V15 omits the rejection reason and only supports creating a fresh application.
  const lastRejected=latest?.reviewStatus==="REJECTED"&&latest.selectionStatus==="INACTIVE"&&latest.rejectionReason===undefined?latest:undefined;
  async function reconcile(signal:AbortSignal){
    const fresh=await currentAccounts(token,signal);
    if(fresh.pending||fresh.latest?.id!==latest?.id||fresh.rejected?.id!==rejected?.id){refresh();return true;}
    return false;
  }
  function completed(){setNotice("Hồ sơ đã được ghi nhận. Đang kiểm tra trạng thái mới nhất.");refresh();}
  return <section className={styles.panel} aria-label="Quản lý tài khoản nhận tiền">
    <section className={styles.card}>
      <header className={styles.header}><div><h2>Tài khoản nhận học phí</h2><p>Chỉ một tài khoản được chọn để nhận học phí. Mọi thay đổi cần được Admin phê duyệt.</p></div><button onClick={refresh}>Cập nhật trạng thái</button></header>
      {notice&&<p role="status">{notice}</p>}
      {!result?<p role="status">Đang tải tài khoản…</p>:result.error?<p role="alert">{result.error}</p>:<>
        {active&&<AccountSummary token={token} handle={handle} account={active} title="Tài khoản đang nhận tiền"/>}
        {pending?<><AccountSummary token={token} handle={handle} account={pending} title="Hồ sơ đang xét duyệt"/><p role="status">Đang chờ Admin xét duyệt. Không cần gửi lại hồ sơ.</p></>:<>
          {rejected?<><AccountSummary token={token} handle={handle} account={rejected} title="Hồ sơ bị từ chối"/>
            <p><strong>Lý do từ chối</strong><br/><span>{rejected.rejectionReason||"Chưa có thông tin lý do từ chối."}</span></p>
            {changing?<RejectedCorrection id={rejected.id} token={token} handle={handle} completed={completed} reconcile={reconcile} cancel={()=>setChanging(false)}/>:
              <div className={styles.actions}><button onClick={()=>{setNotice("");setChanging(true);}}>Sửa và gửi lại</button>
                <Withdraw id={rejected.id} token={token} handle={handle} finished={text=>{setNotice(text);refresh();}}/></div>}
          </>:<>
            {lastRejected&&<><AccountSummary token={token} handle={handle} account={lastRejected} title="Hồ sơ bị từ chối"/>
              <p>Phiên bản hiện tại chưa hiển thị lý do từ chối. Bạn có thể gửi hồ sơ mới để xét duyệt.</p></>}
            {!active&&!latest&&<p>Chưa có tài khoản nhận tiền. Điền thông tin bên dưới để gửi Admin xét duyệt.</p>}
            {(!active||changing)?<Submission token={token} handle={handle} reconcile={reconcile} completed={completed} cancel={changing?()=>setChanging(false):undefined}/>:
              <button onClick={()=>{setNotice("");setChanging(true);}}>Yêu cầu thay đổi tài khoản</button>}
          </>}
        </>}
      </>}
    </section>
  </section>;
}
function AccountSummary({account:a,title,token,handle}:{account:Account;title:string;token:string;handle:(e:unknown)=>void}){
  return <section aria-label={title}><h3>{title}</h3><span className={styles.badge} data-status={a.reviewStatus}>{a.reviewStatus==="REJECTED"?"Bị từ chối":statuses[a.reviewStatus]}{a.selectionStatus==="ACTIVE"?" · Đang sử dụng":""}</span>
    <dl className={styles.details}><div><dt>Ngân hàng</dt><dd>{a.bankName??a.bankCode}</dd></div><div><dt>Số tài khoản</dt><dd>{a.accountNumber.includes("*")?a.accountNumber:"****"+(a.accountNumber.length>4?a.accountNumber.slice(-4):"")}</dd></div><div><dt>Chủ tài khoản</dt><dd>{a.holderName}</dd></div></dl>{a.hasQrImage&&<PrivateQr token={token} path={`${teacherPath}/${a.id}/qr-image`} handle={handle}/> }
  </section>;
}
function Withdraw({id,token,handle,finished}:{id:string;token:string;handle:(e:unknown)=>void;finished:(text:string)=>void}){
  const dialog=useRef<HTMLDialogElement>(null),flight=useRef(false);
  const [busy,setBusy]=useState(false);
  async function confirm(){
    if(flight.current)return;
    flight.current=true;setBusy(true);
    try{
      await apiRequest(`${teacherPath}/${id}`,{...privateRequest(token),method:"DELETE"});
      finished("Đã xóa hồ sơ bị từ chối.");
    }catch(error){
      handle(error);
      finished(error instanceof ApiRequestError&&error.status<500
        ?message(error):"Chưa xác nhận được việc xóa hồ sơ. Vui lòng kiểm tra trạng thái hồ sơ bên dưới.");
    }finally{flight.current=false;setBusy(false);dialog.current?.close();}
  }
  return <><button className={styles.danger} onClick={()=>dialog.current?.showModal()}>Xóa hồ sơ</button>
    <dialog ref={dialog} className={styles.dialog} aria-label="Xóa hồ sơ bị từ chối" onCancel={e=>{if(flight.current)e.preventDefault();}}>
      <h3>Xóa hồ sơ bị từ chối?</h3>
      <p>Bạn có thể gửi hồ sơ mới sau khi xóa. Lịch sử xét duyệt vẫn được lưu cho Admin.</p>
      <div className={styles.actions}><button type="button" disabled={busy} onClick={()=>dialog.current?.close()}>Quay lại</button>
        <button className={styles.danger} type="button" disabled={busy} onClick={()=>void confirm()}>{busy?"Đang xóa…":"Xác nhận xóa"}</button></div>
    </dialog></>;
}
type SubmissionProps={token:string;handle:(e:unknown)=>void;completed:()=>void;reconcile:(signal:AbortSignal)=>Promise<boolean>;cancel?:()=>void};
function RejectedCorrection({id,...props}:SubmissionProps&{id:string}){
  const {token,handle}=props;
  const load=useCallback((signal:AbortSignal)=>read<Account>(token,`${teacherPath}/${id}`,signal),[id,token]);
  const detail=useLoad(load,handle);
  if(!detail)return <p role="status">Đang tải hồ sơ để chỉnh sửa…</p>;
  if(detail.error||detail.value?.reviewStatus!=="REJECTED"||detail.value.id!==id||detail.value.selectionStatus!=="INACTIVE")
    return <><p role="alert">{detail.error||"Trạng thái hồ sơ đã thay đổi. Vui lòng cập nhật trạng thái."}</p><button onClick={props.cancel}>Quay lại</button></>;
  return <Submission {...props} original={detail.value}/>;
}
function Submission({token,handle,completed,reconcile,cancel,original}:SubmissionProps&{original?:Account}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[uncertain,setUncertain]=useState(false);
  const flight=useRef(false),key=useRef("");
  const request=useRef<AbortController | null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(flight.current || uncertain) return;
    const form=event.currentTarget, data=new FormData(form);
    const file=data.get("qrImage");
    const controller=new AbortController();request.current=controller;
    flight.current=true;setBusy(true);setError("");
    try {
      const reuseImage=original?.hasQrImage&&file instanceof File&&file.name===""&&file.size===0;
      if(reuseImage)data.delete("qrImage");
      const invalid=fieldsError(String(data.get("bankBin")),bins,String(data.get("holderName")),String(data.get("accountNumber"))) ??
        (reuseImage?undefined:await imageError(file instanceof File?file:null));
      if(controller.signal.aborted)return;
      if(invalid){setError(invalid);return;}
      key.current ||= crypto.randomUUID();
      const headers=new Headers(privateRequest(token).headers);headers.set("Idempotency-Key",key.current);
      const path=original?`${teacherPath}/${original.id}/resubmit`:teacherPath;
      const account=await apiRequest<Account>(path,{...privateRequest(token,controller.signal),method:"POST",headers,body:data});
      if(!account?.id) throw new Error("Invalid submission response");
      key.current="";form.reset();completed();
    } catch(e){if(!controller.signal.aborted){handle(e);setError(e instanceof ApiRequestError?`${message(e)} (HTTP ${e.status})`:message(e));
      if(!(e instanceof ApiRequestError)||e.status>=500||e.status===409){
        setUncertain(true);
        try{if(await reconcile(controller.signal))return;}catch(failure){handle(failure);}
      }
    }}
    finally{flight.current=false;if(!controller.signal.aborted)setBusy(false);}
  }
  async function checkStatus(){
    if(flight.current)return;flight.current=true;setBusy(true);
    const controller=new AbortController();request.current=controller;
    try{if(!await reconcile(controller.signal)){setUncertain(false);setError("Chưa có hồ sơ chờ duyệt trong dữ liệu mới nhất. Không tự động gửi lại; chỉ thử lại sau khi vấn đề dịch vụ được xử lý.");}}
    catch(e){handle(e);setError("Chưa kiểm tra được trạng thái. Tạm khóa gửi lại để tránh trùng hồ sơ.");}
    finally{flight.current=false;if(!controller.signal.aborted)setBusy(false);}
  }
  return <form onSubmit={submit} onChange={()=>{key.current="";setError("");}} autoComplete="off">
    <h2>{original?"Chỉnh sửa hồ sơ":"Gửi tài khoản để xét duyệt"}</h2>
    <fieldset disabled={busy||uncertain}><legend>Thông tin nhận tiền</legend>
      <label htmlFor="receiving-bank">Ngân hàng<select id="receiving-bank" name="bankBin" required defaultValue={original?.bankBin??""}><option value="">Chọn ngân hàng</option>{banks.map(b=><option key={b.bin} value={b.bin}>{b.code} — {b.name}</option>)}</select></label>
      <label>Tên chủ tài khoản<input name="holderName" required maxLength={150} defaultValue={original?.holderName}/></label>
      <label>Số tài khoản<input name="accountNumber" inputMode="numeric" pattern="[0-9]{1,34}" maxLength={34} required defaultValue={original?.accountNumber}/></label>
      <label>Ảnh QR ngân hàng<input name="qrImage" type="file" accept="image/png,image/jpeg" required={!original?.hasQrImage}/>{original?.hasQrImage&&<small>Để trống để giữ ảnh QR đã gửi.</small>}</label>
      <small>PNG hoặc JPEG, tối đa 5 MiB, 4096 px mỗi chiều và 16 megapixel.</small>
      <div className={styles.actions}><button type="submit">{busy?"Đang gửi…":original?"Gửi lại để xét duyệt":"Gửi hồ sơ"}</button>{cancel&&<button type="button" onClick={cancel}>Hủy thay đổi</button>}</div></fieldset>
    {error && <p role="alert">{error}</p>}{uncertain&&<button type="button" disabled={busy} onClick={()=>void checkStatus()}>Kiểm tra trạng thái trước khi thử lại</button>}
  </form>;
}
