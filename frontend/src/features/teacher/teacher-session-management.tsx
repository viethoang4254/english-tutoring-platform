"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { authorized, safeMessage, type Session } from "../auth/browser-api";
import { ApiRequestError } from "../../lib/api";
import { useSession } from "../auth/session-provider";
import { TeacherSessions } from "./teacher-sessions";
import type { Course } from "./teacher-courses";
import styles from "./teacher-courses.module.css";

type Page={items:Course[];page:number;hasNext:boolean};
export function TeacherSessionManagement({session}:{session:Session}) {
  const {clearSession}=useSession();
  const [page,setPage]=useState<Page>();
  const [number,setNumber]=useState(0),[revision,setRevision]=useState(0);
  const [selected,setSelected]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    let current=true;
    authorized<Page>(session.accessToken,`/teacher/courses?page=${number}&size=20`).then(data=>{
      if(!data||data.page!==number||!Array.isArray(data.items))throw new Error("Invalid course list");
      if(current)setPage(data);
    }).catch(e=>{if(current){setError(safeMessage(e));if(e instanceof ApiRequestError&&e.status===401)clearSession();}});
    return()=>{current=false;};
  },[session.accessToken,number,revision,clearSession]);
  const course=page?.items.find(c=>c.id===selected);
  function changePage(n:number){setPage(undefined);setSelected("");setError("");setNumber(n);}
  return <section className={styles.panel} aria-label="Quản lý buổi học">
    <header className={styles.pageHeader}><h2>Buổi học</h2><p>Chọn khóa học của bạn để xem và chỉnh sửa các buổi học đã tạo.</p></header>

    {error?<div role="alert"><p>{error}</p><button onClick={()=>{setError("");setRevision(v=>v+1);}}>Thử lại</button></div>:!page?<p role="status">Đang tải khóa học…</p>:<>
      {!page.items.length?<div className={styles.empty}><p>Chưa có khóa học trên trang này. Tạo khóa học trước khi quản lý buổi học.</p><Link className="ui-button ui-button-primary" href="/teacher/courses">Quản lý khóa học</Link></div>:<label className={styles.selector}>Khóa học<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Chọn khóa học</option>{page.items.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      {(number>0||page.hasNext)&&<div className={styles.toolbar}><button disabled={number===0} onClick={()=>changePage(number-1)}>Khóa học: trang trước</button><span>Trang {number+1}</span><button disabled={!page.hasNext} onClick={()=>changePage(number+1)}>Khóa học: trang sau</button></div>}
      {!!page.items.length&&<p><Link href="/teacher/courses">Quản lý khóa học</Link></p>}
      {course&&<TeacherSessions key={course.id} session={session} course={course} managementOnly/>}
    </>}
  </section>;
}
