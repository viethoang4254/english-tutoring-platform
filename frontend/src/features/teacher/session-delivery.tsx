"use client";
import Link from "next/link";
import styles from "./teacher-courses.module.css";
import { useEffect, useState } from "react";
import { authorized, safeMessage, type Session } from "../auth/browser-api";
import { ApiRequestError } from "../../lib/api";
import { useSession } from "../auth/session-provider";
import type { Lesson } from "./teacher-sessions";
type Overview={invitationsEnabled:boolean;remindersEnabled:boolean;sessions:{number:number;syncState:string|null}[]};
export function SessionDelivery({session,courseId,lesson,timezone}:{session:Session;courseId:string;lesson:Lesson;timezone:string}){
  const {clearSession}=useSession();const [data,setData]=useState<Overview>();const [error,setError]=useState("");const [revision,setRevision]=useState(0);
  useEffect(()=>{let active=true;
    authorized<Overview>(session.accessToken,`/integrations/google-calendar/courses/${courseId}/overview`).then(value=>{if(!value||!Array.isArray(value.sessions))throw new Error();if(active)setData(value);}).catch(e=>{if(active){setError(safeMessage(e));if(e instanceof ApiRequestError&&e.status===401)clearSession();}});
    return()=>{active=false;};
  },[session.accessToken,courseId,revision,clearSession]);
  const state=data?.sessions.find(s=>s.number===lesson.sessionNumber)?.syncState;
  const labels:Record<string,string>={SYNCED:"Đã đồng bộ",PENDING:"Chờ đồng bộ",FAILED:"Đồng bộ lỗi"};
  return <section className={styles.delivery} aria-label="Lời mời và nhắc lịch"><h5>Lời mời và nhắc lịch</h5>
    {error?<p role="alert">{error}</p>:!data?<p role="status">Đang tải trạng thái…</p>:<>
      <p>Lời mời: {data.invitationsEnabled?(state?labels[state]??"Chưa có trạng thái":"Chưa có trạng thái cho buổi này"):"Đang tắt"}</p>
      <p>Nhắc lịch qua email: {data.remindersEnabled?"Đã bật trong cấu hình":"Đang tắt"}</p>
      {lesson.status==="SCHEDULED"&&<p>Mốc nhắc dự kiến: {new Intl.DateTimeFormat("vi-VN",{timeZone:timezone,dateStyle:"short",timeStyle:"short"}).format(new Date(Date.parse(lesson.scheduledStartAt)-15*60*1000))}. Đây là mốc trước buổi học 15 phút, không xác nhận đã xếp hàng hoặc gửi email.</p>}
      <p>API hiện chưa cung cấp trạng thái gửi nhắc lịch riêng cho từng buổi.</p>
    </>}
    <button onClick={()=>{setData(undefined);setError("");setRevision(v=>v+1);}}>Làm mới trạng thái</button>{" "}<Link href={`/teacher/courses/${courseId}`}>Quản lý lời mời trong thẻ Google Calendar của khóa học</Link>
  </section>;
}
