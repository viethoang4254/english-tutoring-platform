"use client";
import {reviewedAmount,rememberReview} from "./payment-review";
import Link from "next/link";
import styles from "./enrollment-payment.module.css";
import {useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode} from "react";
import {authorized, type Session} from "../auth/browser-api";
import {useSession} from "../auth/session-provider";
import {apiRequest, ApiRequestError} from "../../lib/api";
import {formatVietnamDateTime} from "../../lib/vi";
import {PrivateQr} from "../receiving/private-view";
import {privateRequest} from "../receiving/receiving";
import {tuitionLabel} from "../course/public-courses";
import {enrollmentError, statusLabel, type Enrollment} from "./enrollment";
import {CourseIcon} from "./course-icon";

const statuses = {PENDING:"Chờ xác nhận", CONFIRMED:"Đã xác nhận", EXPIRED:"Đã hết hạn", CANCELLED:"Đã hủy"};
type Payment = {id:string; enrollmentId:string; status:keyof typeof statuses; finalAmount:string; currency:string;
  bankName:string; accountNumber:string; accountHolderName:string; transferReference:string; expiresAt:string; createdAt?:string};

function checked(value:Payment|undefined, enrollment:string){
  if (!value || value.enrollmentId!==enrollment || !/^[1-9]\d*$/.test(value.id) ||
      !Object.hasOwn(statuses,value.status) || value.currency!=="VND" || !/^\d+(\.\d+)?$/.test(value.finalAmount) ||
      !Number.isFinite(Date.parse(value.expiresAt)))
    throw new Error("Invalid payment response");
  return value;
}

export function EnrollmentPayment({session,row,expired,now,onEnrollmentRead,children}:{session:Session;row:Enrollment;expired:boolean;now:number;onEnrollmentRead:(snapshot:Enrollment)=>void;children?:ReactNode}) {
  const {clearSession}=useSession();
  const [busy,setBusy]=useState(true), [error,setError]=useState("");
  const [accepted,setAccepted]=useState<{id:string;amount:string}|null>(null);
  const [copied,setCopied]=useState("");
  const [motionPaused,setMotionPaused]=useState(false);
  const [payment,setPayment]=useState<Payment|null>(null), [meet,setMeet]=useState("");
  const [revision,setRevision]=useState(0),[paused,setPaused]=useState(false);
  const pending=useRef(false), alive=useRef(false);
  const root=`/student/enrollments/${row.id}`;
  const handle=useCallback((failure:unknown)=>{
    if(!alive.current)return;
    setPayment(null);setMeet("");setError(enrollmentError(failure));
    if(failure instanceof ApiRequestError && failure.status===401)clearSession();
  },[clearSession]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const readPayment=useCallback(async(signal:AbortSignal,id?:string)=>{
    const init=privateRequest(session.accessToken,signal);
    if (!id) {
      const latest=await apiRequest<{id:string}>(root+"/payments/latest",init);
      if(!latest)return null;
      id=latest.id;
    }
    if(typeof id!=="string" || !/^[1-9]\d*$/.test(id))throw new Error("Invalid payment ID");
    const data=checked(await apiRequest<Payment>(`/student/payments/${id}`,init),row.id);
    if(data.id!==id)throw new Error("Invalid payment ID");
    return data;
  },[root,row.id,session.accessToken]);
  const readEnrollment=useCallback(async(signal:AbortSignal)=>{
    const snapshot=await apiRequest<Enrollment>(root,privateRequest(session.accessToken,signal));
    if(!snapshot || snapshot.id!==row.id || snapshot.courseId!==row.courseId || !Object.hasOwn(statusLabel,snapshot.status))
      throw new Error("Invalid enrollment response");
    if(!signal.aborted)onEnrollmentRead(snapshot);
  },[root,row.id,row.courseId,session.accessToken,onEnrollmentRead]);
  const enrollmentPending=useEffectEvent(()=>row.status==="PENDING");
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    async function load(){
      // A discarded Strict Mode mount must not start a private payment read.
      await Promise.resolve();
      if(signal.aborted)return;
      const request=AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
      const data=await readPayment(request);
      if(revision && !(data?.status==="CONFIRMED" && enrollmentPending()))await readEnrollment(request);
      if(!signal.aborted)setPayment(data);
    }
    load().catch(e=>{if(!signal.aborted)handle(e);}).finally(()=>{if(!signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[readPayment,readEnrollment,revision,handle]);

  // Remove the QR on confirmation, then check course access independently.
  const confirmedPendingId=row.status==="PENDING" && payment?.status==="CONFIRMED" ? payment.id : undefined;
  useEffect(()=>{
    if(!confirmedPendingId)return;
    const controller=new AbortController();
    const request=AbortSignal.any([controller.signal,AbortSignal.timeout(12_000)]);
    void readEnrollment(request).catch(failure=>{
      if(controller.signal.aborted)return;
      if(failure instanceof ApiRequestError && [401,403,404].includes(failure.status))handle(failure);
      else setError("Chưa tải được trạng thái ghi danh. Vui lòng kiểm tra lại.");
    });
    return ()=>controller.abort();
  },[confirmedPendingId,readEnrollment,handle]);

  const watchId=!busy && row.status==="PENDING" && payment?.status==="PENDING" ? payment.id : undefined;
  const paymentDeadline=payment ? Date.parse(payment.expiresAt) : 0;
  useEffect(()=>{
    if(!watchId)return;
    const controller=new AbortController();
    const {signal}=controller;
    let timer:ReturnType<typeof setTimeout>,reading=false,checks=0,finished=false;
    let lastRead=performance.now();
    const stopAt=lastRead+15*60_000;
    function schedule(delay:number){
      clearTimeout(timer);
      if(signal.aborted || finished || reading || document.hidden)return;
      const remaining=paymentDeadline-Date.now();
      if(remaining>0 && (checks>=35 || performance.now()>=stopAt)){setPaused(true);return;}
      timer=setTimeout(()=>void refresh(),Math.max(0,Math.min(delay,remaining)));
    }
    async function refresh(){
      if(signal.aborted || finished || reading || document.hidden || pending.current)return;
      // Read once at the server-supplied deadline; the clock alone cannot settle the payment.
      finished=Date.now()>=paymentDeadline;
      if(!finished && (checks>=35 || performance.now()>=stopAt)){setPaused(true);return;}
      reading=true;checks++;lastRead=performance.now();
      try{
        const request=AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
        const data=await readPayment(request,watchId);
        if(signal.aborted)return;
        setPayment(data);
        setError("");
        if(data?.status!=="PENDING")finished=true;
        else if(finished)setPaused(true);
      }catch(failure){
        if(signal.aborted)return;
        if(failure instanceof ApiRequestError && [401,403,404].includes(failure.status)){handle(failure);return;}
        setError(finished ? "Chưa cập nhật được trạng thái. Vui lòng tải lại để kiểm tra." : "Chưa cập nhật được trạng thái thanh toán. Hệ thống sẽ kiểm tra lại.");
      }finally{
        reading=false;
        schedule(Math.min(30_000,5_000*2**checks));
      }
    }
    function resume(){schedule(Math.max(0,5_000-(performance.now()-lastRead)));}
    schedule(5_000);
    window.addEventListener("focus",resume);
    document.addEventListener("visibilitychange",resume);
    return ()=>{controller.abort();clearTimeout(timer);window.removeEventListener("focus",resume);document.removeEventListener("visibilitychange",resume);};
  },[watchId,paymentDeadline,readPayment,handle]);
  const reload=useCallback(()=>{
    setBusy(true);setError("");setPayment(null);setMeet("");setPaused(false);setRevision(n=>n+1);
  },[]);
  const handleQr=useCallback((failure:unknown)=>{
    if(failure instanceof ApiRequestError){
      if(failure.status===401 || failure.status===403)handle(failure);
      if(failure.status===409)reload();
    }
  },[handle,reload]);
  async function act(access:boolean){
    if(pending.current||busy)return;
    pending.current=true;setBusy(true);setError("");
    try {
      if(access){
        const data=await authorized<{meetUrl:string}>(session.accessToken,root+"/course-access");
        const url=new URL(data?.meetUrl??"");
        if(url.origin!=="https://meet.google.com"||url.password||url.username)throw new Error("Invalid Meet URL");
        if(alive.current)setMeet(url.href);
      }else{
        const data=checked(await authorized<Payment>(session.accessToken,root+"/payments",undefined,"POST"),row.id);
        if(alive.current)setPayment(data);
      }
    }catch(e){handle(e);}finally{pending.current=false;if(alive.current)setBusy(false);}
  }
  async function copy(label:string,value:string) {
    try {await navigator.clipboard.writeText(value);if(alive.current)setCopied(`Đã sao chép ${label}.`);}
    catch {if(alive.current)setCopied("Không thể sao chép tự động. Vui lòng chọn và sao chép thông tin trên màn hình.");}
  }
  const payable=row.status==="PENDING"&&!expired;
  const paymentSeconds=payment?.status==="PENDING" && now>0
    ? Math.max(0,Math.ceil((Date.parse(payment.expiresAt)-now)/1000)) : null;
  const pastPaymentDeadline=paymentSeconds===0;
  const waiting=payable && paymentSeconds!==null && paymentSeconds>0 && !error && !busy;
  const validQr=waiting && !!payment?.accountNumber && !!payment.bankName && !!payment.accountHolderName && !!payment.transferReference;
  const reviewed=payment && reviewedAmount(session.account.id,row.id,payment.id,payment.expiresAt);
  const acknowledged=payment && (reviewed===payment.finalAmount ||
    (accepted?.id===payment.id && accepted.amount===payment.finalAmount));
  const active=row.status==="ACTIVE";
  const canJoin=active && !!payment && !error;
  const heading=active ? "Thông tin học phí" : "Thanh toán khóa học";
  const reloadLabel=active ? "Tải lại thông tin học phí" : payment?.status==="CONFIRMED" ? "Kiểm tra ghi danh" : "Tải lại thanh toán";
  const confirmed=canJoin && payment.status==="CONFIRMED";
  function copyButton(label:string,value:string,description=label) {
    return <button className={styles.copy} type="button" aria-label={`Sao chép ${label}`} title={`Sao chép ${label}`}
      onClick={()=>void copy(description,value)}><CourseIcon name="copy"/></button>;
  }
  const accessActions=canJoin && <div className={styles.actions}>
    <button className="ui-button ui-button-primary" disabled={busy} onClick={()=>void act(true)}><CourseIcon name="book"/>Mở khóa học</button>
    <Link href="/student/dashboard/schedule" className="ui-button ui-button-secondary"><CourseIcon name="calendar"/>Xem lịch học</Link>
    {meet && <a className={styles.meetLink} href={meet} target="_blank" rel="noopener noreferrer">Vào lớp qua Google Meet<CourseIcon name="external"/></a>}
  </div>;
  return <section className={styles.panel} aria-label={heading} data-motion-paused={motionPaused || undefined}>
    <header className={styles.header}>
      <div className={styles.title}><span className={styles.icon}><CourseIcon name={active?"receipt":"card"}/></span><h2>{heading}</h2></div>
      {payment&&<div className={styles.statusTools}>
        <strong className={styles.badge} role="status" data-status={payment.status} data-waiting={waiting || undefined}>
          {waiting ? "Đang chờ xác nhận thanh toán" : pastPaymentDeadline ? "Đã qua hạn thanh toán" : statuses[payment.status]}
        </strong>
        {waiting && <button type="button" className={styles.motionToggle}
          aria-label={motionPaused ? "Bật hiệu ứng" : "Tạm dừng hiệu ứng"} title={motionPaused ? "Bật hiệu ứng" : "Tạm dừng hiệu ứng"}
          onClick={()=>setMotionPaused(paused=>!paused)}>
          <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            {motionPaused ? <path d="M6 3.5 16 10 6 16.5z"/> : <path d="M5 4h3.5v12H5zm6.5 0H15v12h-3.5z"/>}
          </svg>
        </button>}
      </div>}
    </header>
    {error&&<p role="alert" className={styles.warning}>{error}</p>}
    {busy&&<p className={styles.note} role="status">Đang tải thông tin học phí…</p>}
    {active&&!busy&&!error&&!payment&&<p className={styles.note}>Chưa có thông tin giao dịch.</p>}
    {payment&&<div className={confirmed?styles.receipt:styles.summary}>
      <div className={styles.totals}>
        <div className={styles.amountRow}><p className={styles.amount}><span>{confirmed?"Học phí đã thanh toán":"Số tiền:"} </span><strong>{tuitionLabel(payment.finalAmount,true)}</strong></p>
          {validQr&&acknowledged&&copyButton("số tiền",payment.finalAmount)}</div>
        {confirmed&&<dl className={styles.receiptMeta}>
          {payment.transferReference&&<div><dt>Mã tham chiếu</dt><dd>{payment.transferReference}</dd></div>}
          {payment.createdAt && Number.isFinite(Date.parse(payment.createdAt)) && <div><dt>Ngày lập yêu cầu</dt><dd><time dateTime={payment.createdAt}>{formatVietnamDateTime(payment.createdAt)}</time></dd></div>}
        </dl>}
      </div>
      {payment.status!=="CONFIRMED"&&<div className={styles.deadline}><CourseIcon name="clock"/><p>Hết hạn thanh toán: <time dateTime={payment.expiresAt}>{formatVietnamDateTime(payment.expiresAt)}</time></p></div>}
      {confirmed&&<div className={styles.success}>
        <div className={styles.successHeading}><span className={styles.check}><CourseIcon name="check"/></span><h3>Đăng ký khóa học thành công</h3></div>
        <p role="status">Thanh toán đã được xác nhận. Đăng ký đang hoạt động.</p>
        {accessActions}
      </div>}
    </div>}
    {!busy && !canJoin && payment && (payment.status==="EXPIRED" || pastPaymentDeadline)&&<p className={styles.warning}>Yêu cầu đã hết hạn. Nếu đã chuyển tiền, hãy liên hệ gia sư để đối chiếu trước khi tạo yêu cầu mới.</p>}
    {!busy && payment?.status==="PENDING" && expired && row.status==="PENDING" && !pastPaymentDeadline && <p className={styles.warning}>Chỗ giữ đã hết hạn. Không chuyển tiền theo mã này. Nếu đã chuyển, hãy liên hệ gia sư để đối chiếu.</p>}
    {payment?.status==="CANCELLED"&&<p className={styles.warning}>Yêu cầu thanh toán đã hủy. Không chuyển tiền theo mã cũ.</p>}
    {validQr&&payment&&!acknowledged&&<div className={styles.review}>
      <p role="status">{reviewed ? "Học phí đã thay đổi. Vui lòng kiểm tra số tiền mới." : "Vui lòng kiểm tra số tiền trước khi chuyển khoản."}</p>
      <button className="ui-button ui-button-primary" onClick={()=>{
        rememberReview(session.account.id,row.id,{amount:payment.finalAmount,paymentId:payment.id,deadline:null});
        setAccepted({id:payment.id,amount:payment.finalAmount});
      }}>Xác nhận số tiền thanh toán</button>
    </div>}
    {validQr&&payment&&acknowledged&&<div className={styles.transfer}>
      <section className={styles.details}><h3><CourseIcon name="bank"/>Thông tin chuyển khoản</h3>
        <dl className={styles.bank}>
          <div><dt>Ngân hàng</dt><dd>{payment.bankName}</dd></div>
          <div><dt>Chủ tài khoản</dt><dd>{payment.accountHolderName}</dd></div>
          <div><dt>Số tài khoản</dt><dd><span>{payment.accountNumber}</span>{copyButton("số tài khoản",payment.accountNumber)}</dd></div>
        </dl>
        <div className={styles.reference}><p>Nội dung chuyển khoản: <strong>{payment.transferReference}</strong></p>
          {copyButton("nội dung",payment.transferReference,"nội dung chuyển khoản")}</div>
        <div className={styles.scanHelp}><h4>Cách thanh toán bằng VietQR</h4>
          <ol><li>Mở ứng dụng ngân hàng, chọn <strong>Quét mã QR</strong>. Nếu đang dùng cùng một điện thoại, hãy chụp ảnh mã rồi chọn ảnh từ thư viện nếu ứng dụng hỗ trợ.</li>
            <li>Kiểm tra người nhận, số tiền và nội dung chuyển khoản trước khi xác nhận.</li></ol>
          <p>Gia sư sẽ xác nhận sau khi đối chiếu khoản tiền đã nhận.</p>
        </div>
      </section>
      <section className={styles.qrPanel}><h3><CourseIcon name="qr"/>Quét mã VietQR</h3>
        <div className={styles.countdown}>
          <span>Thời gian thanh toán còn lại</span>
          <strong role="timer" aria-label="Thời gian thanh toán còn lại" aria-live="off">
            {String(Math.floor(paymentSeconds/60)).padStart(2,"0")}:{String(paymentSeconds%60).padStart(2,"0")}
          </strong>
        </div>
        <PrivateQr key={payment.id} token={session.accessToken} path={`/student/payments/${payment.id}/qr-image`} handle={handleQr} label="VietQR thanh toán khóa học" imageFrameClassName={styles.scanFrame}/>
      </section>
    </div>}
    {copied&&<p className={styles.note} role="status">{copied}</p>}
    {payment?.status==="CONFIRMED"&&row.status==="PENDING"&&<p role="status">Thanh toán đã được xác nhận. Ghi danh chưa có hiệu lực.</p>}
    {paused&&watchId&&<p>Đã tạm dừng kiểm tra tự động.</p>}
    {!confirmed&&accessActions}
    {(!active || error)&&<div className={styles.controls}>
      {!busy&&payable&&!error&&(!payment||payment.status==="EXPIRED"||payment.status==="CANCELLED")&&<button className="ui-button ui-button-primary" disabled={busy} onClick={()=>void act(false)}>Tạo yêu cầu thanh toán</button>}
      <button className="ui-button ui-button-secondary" disabled={busy} onClick={reload}>{reloadLabel}</button>
    </div>}
    {!busy && children}
  </section>;
}
