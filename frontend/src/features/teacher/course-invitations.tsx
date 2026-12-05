"use client";
import { useEffect, useState } from "react";
import { apiRequest, ApiRequestError } from "../../lib/api";
import { useSession } from "../auth/session-provider";
import type { Session } from "../auth/browser-api";
import { ConnectionPanel } from "../google-calendar/google-connection";
import type { Course } from "./teacher-courses";
import styles from "./teacher-courses.module.css";

type Props = {course:Course;session:Session};
type Summary = {eligibleStudents:number;invitationsEnabled:boolean;remindersEnabled:boolean;sessions:{
  number:number;start:string;end:string;status:"SCHEDULED"|"CANCELLED";syncState:"SYNCED"|"PENDING"|"FAILED"|null
}[]};
type Counts = {pending:number;synchronizedSessions:number;failed:number};
const integration="/integrations/google-calendar";

export function CourseInvitations({course,session}:Props) {
  if(session.account.role!=="TEACHER")return null;
  return <ConnectionPanel token={session.accessToken} accountId={session.account.id}
    courseContent={connected=><InvitationPanel key={course.status+":"+connected} course={course} session={session} connected={connected}/>}/>;

}

function InvitationPanel({course,session,connected}:Props & {connected:boolean}) {
  const {clearSession}=useSession();
  const [summary,setSummary]=useState<Summary>();
  const [counts,setCounts]=useState<Counts>();
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [revision,refresh]=useState(0);
  const root=integration+"/courses/"+course.id;
  const token=session.accessToken;
  useEffect(()=>{
    let current=true;
    const options={headers:{Authorization:"Bearer "+token},credentials:"include",cache:"no-store"} as const;
    async function read(){
      const info=await apiRequest<Summary>(root+"/overview",options);
      if(!current)return;
      if(!info || !Array.isArray(info.sessions))throw new Error();
      setSummary(info);
      if(connected && info.invitationsEnabled && course.status==="PUBLISHED"){
        const progress=await apiRequest<Counts>(root+"/invitations",options);
        if(current)setCounts(progress);
      }
    }
    void read().catch(e=>{
      if(current){if(e instanceof ApiRequestError && e.status===401)clearSession();
        else setError(e instanceof ApiRequestError && e.status===403?"Bạn không có quyền quản lý khóa học này.":"Không thể tải trạng thái lời mời.");}
    }).finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[token,root,connected,course.status,revision,clearSession]);

  const format=new Intl.DateTimeFormat("vi-VN",{timeZone:course.timezone,dateStyle:"short",timeStyle:"short"});
  return <section aria-label="Lời mời theo khóa học">

    {error&&<p role="alert">{error}</p>}
    {loading&&<p role="status">Đang tải trạng thái lời mời…</p>}
    <div className={styles.toolbar}>
      <button className="ui-button ui-button-secondary" disabled={loading} onClick={()=>{
        setLoading(true);setError("");setSummary(undefined);setCounts(undefined);
        refresh(v=>v+1);
      }}>Tải lại trạng thái lời mời</button>
    </div>
    {summary&&<>
      <dl className={styles.invitationMetrics}><div><dt>Học viên đủ điều kiện</dt><dd>{summary.eligibleStudents}</dd></div>
        <div><dt>Buổi sắp tới đã lên lịch</dt><dd>{summary.sessions.filter(s=>s.status==="SCHEDULED").length}</dd></div>
        {counts&&Object.entries({"Đã đồng bộ":counts.synchronizedSessions})
          .map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {!summary.invitationsEnabled?<p>Tính năng gửi lời mời đang tắt.</p>:course.status!=="PUBLISHED"?<p>Chỉ có thể đồng bộ khóa học đã công bố.</p>:!connected?<p>Cần kết nối Google và bật đồng bộ để gửi lời mời.</p>:<p>Lời mời được đồng bộ tự động cho học viên đã xác nhận thanh toán và đang học khóa này.</p>}
    </>}
    {counts&&(counts.pending>0||counts.failed>0)&&<details><summary>Tiến độ · {counts.pending} chờ · {counts.failed} lỗi</summary><dl>
      <div><dt>Chờ đồng bộ</dt><dd>{counts.pending}</dd></div><div><dt>Đồng bộ lỗi</dt><dd>{counts.failed}</dd></div>
    </dl></details>}

    {summary&&<><h4>Buổi học sắp tới</h4>{summary.sessions.length===0?<p>Chưa có buổi học sắp tới.</p>:
      <ul className={styles.list}>{summary.sessions.map(s=><li key={s.number}><div><strong>Buổi {s.number} · {s.status==="SCHEDULED"?"Đã lên lịch":"Đã hủy"}</strong>
      <p>{format.format(new Date(s.start))} – {format.format(new Date(s.end))} ({course.timezone})</p>
      {s.syncState&&<span>{{SYNCED:"Đã đồng bộ",PENDING:"Chờ đồng bộ",FAILED:"Đồng bộ lỗi"}[s.syncState]}</span>}</div></li>)}</ul>}</>}
    {summary&&<p>{summary.remindersEnabled?"Đã bật email nhắc học viên trước buổi học 15 phút.":"Nhắc lịch qua email đang tắt."}</p>}
  </section>;
}
