"use client";

import { useEffect, useRef, useState } from "react";
import { prepareGoogleReturn } from "./google-return";
import { useSession } from "../auth/session-provider";
import { apiRequest, ApiRequestError } from "../../lib/api";
import styles from "./google-connection.module.css";

type Connection={status:"CLEANUP_PENDING"|"REVOCATION_PENDING"|"UNAVAILABLE"|"DISCONNECTED"|"CONNECTED"|"RECONNECT_REQUIRED";email:string|null;reconnectRequired:boolean;connectedAt:string|null;synchronizationAvailable:boolean};
type Sync={state:"PENDING"|"SYNCED"|"FAILED"|"EMPTY"|"REVIEW_REQUIRED";pending:number;failed:number;lastSuccess:string|null};
type Status={connection:Connection;csrfToken:string;sync?:Sync;popupReminderMinutes?:number};
const path="/integrations/google-calendar";
const messages:Record<string,string>={DISCONNECT_FIRST:"Vui lòng ngắt kết nối tài khoản Google hiện tại trước khi đổi tài khoản.",REVOCATION_PENDING:"Đã ngắt quyền truy cập trong ứng dụng. Đang chờ xác nhận thu hồi quyền từ Google.",CONNECTED:"Đã kết nối Google Calendar.",CONSENT_DENIED:"Bạn đã từ chối quyền truy cập Google.",EXPIRED_OR_INVALID:"Phiên kết nối đã hết hạn hoặc không hợp lệ. Vui lòng kết nối lại.",INVALID_RESPONSE:"Không thể xác minh phản hồi Google.",MISSING_PERMISSIONS:"Vui lòng cấp đầy đủ quyền Google Calendar.",RECONNECT_REQUIRED:"Cần kết nối lại tài khoản Google.",CONNECTION_CONFLICT:"Tài khoản Google đã được kết nối với tài khoản khác.",DENIED:"Tài khoản không có quyền kết nối.",UNAVAILABLE:"Kết nối Google Calendar hiện chưa khả dụng."};
export function GoogleConnection(){
  const {session,googleOutcome,dismissGoogleOutcome}=useSession();
  const [expanded,setExpanded]=useState(Boolean(googleOutcome));
  const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
  function close(){dialog.current?.close();setExpanded(false);dismissGoogleOutcome();trigger.current?.focus();}
  useEffect(()=>{
    if(!expanded)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialog.current?.showModal();
    return()=>{document.body.style.overflow=previous;};
  },[expanded]);
  if(session?.account.role!=="TEACHER")return null;
  return <><button ref={trigger} className="ui-button ui-button-secondary" aria-haspopup="dialog" onClick={()=>setExpanded(true)}>Kết nối Google Calendar</button>
    <dialog ref={dialog} className={styles.modal} aria-label="Google Calendar" onCancel={event=>{event.preventDefault();close();}} onClick={event=>{
      if(event.target!==event.currentTarget)return;
      const rect=event.currentTarget.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();
    }}>
      <button className={styles.close} onClick={close} aria-label="Đóng Google Calendar">×</button>
      {expanded&&<ConnectionPanel key={session.accessToken} accountId={session.account.id} token={session.accessToken}/>}
    </dialog></>;
}
export function ConnectionPanel({token,accountId,courseContent}:{token:string;accountId:string;courseContent?:(connected:boolean)=>import("react").ReactNode}){
  const {clearSession,googleOutcome,dismissGoogleOutcome}=useSession();
  const [result,setResult]=useState<Status>();const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0),[busy,setBusy]=useState(false);
  const [confirmDisconnect,setConfirmDisconnect]=useState(false);
  const flight=useRef(false),alive=useRef(true);
  const callback=googleOutcome ? messages[googleOutcome] : "";
  async function status(){return apiRequest<Status>(path,{credentials:"include",cache:"no-store",headers:{Authorization:`Bearer ${token}`}});}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{
    let active=true;
    apiRequest<Status>(path,{credentials:"include",cache:"no-store",headers:{Authorization:`Bearer ${token}`}})
      .then(data=>{if(!data?.connection||!data.csrfToken)throw new Error("Invalid connection response");if(active){setResult(data);setError("");}})
      .catch(e=>{if(active){if(e instanceof ApiRequestError&&e.status===401)clearSession();else setError(e instanceof ApiRequestError&&e.status===403?messages.DENIED:"Không thể tải kết nối Google. Vui lòng thử lại.");}});
    return()=>{active=false;};
  },[token,attempt,clearSession]);
  async function retrySync(){
    if(flight.current)return;
    flight.current=true;setBusy(true);setError("");
    try{
      const current=await status();
      if(!alive.current||!current?.csrfToken)return;
      await apiRequest(path+"/sync",{method:"POST",credentials:"include",headers:{Authorization:`Bearer ${token}`,"X-XSRF-TOKEN":current.csrfToken}});
      if(alive.current)setAttempt(a=>a+1);
    }catch(e){if(alive.current){if(e instanceof ApiRequestError&&e.status===401)clearSession();else setError("Không thể yêu cầu đồng bộ. Vui lòng thử lại.");}}
    finally{flight.current=false;if(alive.current)setBusy(false);}
  }
  async function mutate(disconnect:boolean){
    if(flight.current)return;flight.current=true;setBusy(true);setError("");dismissGoogleOutcome();
    try{
      const fresh=await status();if(!alive.current)return;
      if(!fresh?.csrfToken)throw new Error("Unavailable");
      const response=await apiRequest<{authorizationUrl?:string;remoteRevoked?:boolean}>(path+(disconnect?"":"/connect"),{
        method:disconnect?"DELETE":"POST",credentials:"include",cache:"no-store",headers:{Authorization:`Bearer ${token}`,"X-XSRF-TOKEN":fresh.csrfToken}});
      if(!alive.current)return;
      if(disconnect){const latest=await status();if(!alive.current)return;setResult(latest);if(response?.remoteRevoked===false)setError("Đã ngắt kết nối trong ứng dụng. Bạn có thể thu hồi quyền còn lại trong tài khoản Google.");}
      else{
        const url=new URL(response?.authorizationUrl??"");
        if(url.origin!=="https://accounts.google.com"||url.pathname!=="/o/oauth2/v2/auth"||url.username||url.password||url.hash)throw new Error("Invalid destination");
        prepareGoogleReturn(accountId);
        window.location.assign(url.href);
      }
    }catch(e){if(alive.current){if(e instanceof ApiRequestError&&e.status===401)clearSession();else if(e instanceof ApiRequestError && e.code==="GOOGLE_CLEANUP_PENDING")setError("Đang chờ hủy lời mời. Hãy kiểm tra trạng thái đồng bộ, kết nối lại nếu cần, rồi nhấn Ngắt kết nối lần nữa.");else setError("Chưa xác nhận được kết quả kết nối. Tải lại trạng thái trước khi thử lại.");}}
    finally{flight.current=false;if(alive.current)setBusy(false);}
  }
  const connection = result?.connection;
  const connectionLabel = connection?.status === "CONNECTED" ? "Đã kết nối"
    : connection?.status === "CLEANUP_PENDING" ? "Đang hủy lời mời"
    : connection?.status === "REVOCATION_PENDING" ? "Đang thu hồi quyền"
    : connection?.status === "UNAVAILABLE" ? "Chưa khả dụng"
    : connection?.reconnectRequired ? "Cần kết nối lại" : "Chưa kết nối";
  const latestSync = result?.sync;
  const showActions = connection && connection.status !== "UNAVAILABLE" && connection.status !== "REVOCATION_PENDING";
  return <section aria-label="Kết nối Google Calendar" className={styles.panel}>
    <header className={styles.header}>
      <h2>Google Calendar</h2>
    </header>
    {!courseContent && callback && !(googleOutcome === "CONNECTED" && connection?.status === "CONNECTED") &&
      <p role="status" className={styles.message}>{callback}</p>}
    {error && <p role="alert" className={styles.message}>{error}</p>}
    {!result && !error && <p role="status">Đang tải kết nối…</p>}
    {connection && <>
      <div className={styles.account}>
        <div><span>Tài khoản Google</span><strong>{connection.email ?? "Chưa có tài khoản"}</strong></div>
        <span role="status" className={styles.status} data-connected={connection.status === "CONNECTED"}>{connectionLabel}</span>
      </div>
      {connection.status === "UNAVAILABLE" && <p>{messages.UNAVAILABLE}</p>}
      {connection.status === "REVOCATION_PENDING" && <p>Google chưa xác nhận thu hồi quyền truy cập.</p>}
      {connection.status === "CLEANUP_PENDING" && <p>Sau khi hủy lời mời, nhấn Ngắt kết nối lần nữa.</p>}
      {!courseContent && connection.status === "CONNECTED" && !connection.synchronizationAvailable &&
        <p>Đồng bộ buổi học chưa hoạt động.</p>}
      {!courseContent && latestSync && <div className={styles.sync} role="status">
        <strong>{{PENDING:"Đang đồng bộ lịch học",SYNCED:"Đã đồng bộ Google Calendar",FAILED:"Đồng bộ thất bại, vui lòng thử lại",EMPTY:"Chưa có buổi học đủ điều kiện",REVIEW_REQUIRED:"Chưa xác định được lịch Google. Vui lòng liên hệ quản trị viên."}[latestSync.state]}</strong>
        {latestSync.lastSuccess && <p>Lần gần nhất: {new Intl.DateTimeFormat("vi-VN",{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(latestSync.lastSuccess))}</p>}
        {(latestSync.pending>0 || latestSync.failed>0) && <p>Đang chờ: {latestSync.pending} · Lỗi: {latestSync.failed}</p>}
        {latestSync.state === "FAILED" && (connection.synchronizationAvailable || connection.status === "CLEANUP_PENDING") &&
          <button className="ui-button ui-button-secondary" disabled={busy} onClick={()=>void retrySync()}>Thử đồng bộ lại</button>}
      </div>}
      {!courseContent && connection.synchronizationAvailable && result?.popupReminderMinutes === 15 &&
        <p>Lịch của gia sư có lời nhắc trước 15 phút trong Google Calendar.</p>}
    </>}
    {showActions && !courseContent && confirmDisconnect
      ? <div className={styles.confirm} role="group" aria-label="Xác nhận ngắt kết nối">
        <p>Ngắt kết nối sẽ dừng đồng bộ lịch học của bạn.</p>
        <div className={styles.actions}>
          <button className="ui-button ui-button-secondary" disabled={busy} onClick={()=>void mutate(true).finally(()=>setConfirmDisconnect(false))}>Xác nhận ngắt kết nối</button>
          <button className="ui-button ui-button-secondary" disabled={busy} onClick={()=>setConfirmDisconnect(false)}>Hủy</button>
        </div>
      </div>
      : <div className={styles.actions}>
        {showActions && !courseContent && connection.status !== "CLEANUP_PENDING" &&
          <button className="ui-button ui-button-primary" disabled={busy} onClick={()=>void mutate(false)}>{connection.status==="DISCONNECTED"?"Kết nối Google Calendar":"Kết nối lại Google Calendar"}</button>}
        {showActions && !courseContent && connection.status !== "DISCONNECTED" &&
          <button className="ui-button ui-button-secondary" disabled={busy} onClick={()=>setConfirmDisconnect(true)}>Ngắt kết nối Google Calendar</button>}
        {(!courseContent || error) && <button className="ui-button ui-button-secondary" disabled={busy} onClick={()=>setAttempt(a=>a+1)}>Tải lại kết nối</button>}
      </div>}
    {courseContent && connection?.status !== "CONNECTED" && <p>Quản lý kết nối Google tại <a href="/teacher">Tổng quan gia sư</a>.</p>}
    {connection && courseContent?.(connection.status === "CONNECTED" && connection.synchronizationAvailable && !error)}
  </section>;
}
