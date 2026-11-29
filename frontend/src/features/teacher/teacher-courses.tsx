"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TeacherMeetingStatus } from "./teacher-meeting-status";
import { courseDate } from "../course/public-courses";
import { CourseCoverUpload } from "./course-cover-upload";
import { OutlineEditor } from "./outline-editor";

import { Activity, useEffect, useRef, useState, type FormEvent } from "react";
import { authorized, safeMessage, type Session } from "../auth/browser-api";
import { ApiRequestError } from "../../lib/api";
import styles from "./teacher-courses.module.css";
import { useSession } from "../auth/session-provider";
import { useRouter } from "next/navigation";
import { TeacherSessions } from "./teacher-sessions";
import { CourseRoster } from "./course-roster";
import { TeacherAssignments } from "./teacher-assignments";
import { CourseInvitations } from "./course-invitations";
import { TeacherCoursePreview } from "./teacher-course-preview";

type Category = { id: string; name: string; active: boolean };
export type Course = { id: string; name: string; status: string; category: Category; description?: string;
  tuition: { amount: string; currency: string }; minStudents: number; maxStudents: number;
  plannedStartDate: string; timezone: string; sessionCount: number;
  discount?: { percent: string; startAt: string; endAt: string } | null };
type Page<T> = { items: T[]; page: number; size: number; hasNext: boolean };
export const states: Record<string,string> = { DRAFT:"Bản nháp", PUBLISHED:"Đã công bố", COMPLETED:"Hoàn thành", CANCELLED:"Đã hủy", ARCHIVED:"Lưu trữ" };
const root = "/teacher/courses";
function tuitionLabel(amount:string) {
  const [whole, fraction=""] = amount.split(".");
  return `${BigInt(whole).toLocaleString("vi-VN")}${/[1-9]/.test(fraction) ? ","+fraction : ""} ₫`;
}
function valid(c: Course | undefined): c is Course {
  return !!c && typeof c.id === "string" && /^[1-9][0-9]*$/.test(c.id) && typeof c.name === "string" &&
    Object.hasOwn(states,c.status) && typeof c.category?.id === "string" && typeof c.category.name === "string" &&
    typeof c.category.active === "boolean" && typeof c.tuition?.amount === "string" && /^\d+(?:\.\d{1,2})?$/.test(c.tuition.amount) && c.tuition.currency === "VND" &&
    typeof c.plannedStartDate === "string" && typeof c.timezone === "string" &&
    Number.isInteger(c.minStudents) && Number.isInteger(c.maxStudents) && Number.isInteger(c.sessionCount);
}
export function TeacherCourses({ session, courseId, lastCourseId, section }: { session: Session; courseId?: string; lastCourseId?:string; section?: "schedule" | "sessions" }) {
  const router = useRouter();
  const [savedMeet,setSavedMeet]=useState("");
  const [tab,setTab]=useState("overview");
  const [today]=useState(()=>new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Ho_Chi_Minh"}));
  const [sessionsFor, setSessionsFor] = useState("");
  const [openedSessionCourse, setOpenedSessionCourse] = useState("");
  const [previewFor, setPreviewFor] = useState("");
  const preview = !!courseId && previewFor === courseId;
  const schedulePanel = !!courseId && (sessionsFor === courseId || !!section);
  const onSchedule = () => { setTab("overview"); setPreviewFor(""); setSessionsFor(courseId ?? ""); };
  const { clearSession } = useSession();
  const [pageNumber,setPageNumber]=useState(0), [filter,setFilter]=useState("");
  const client=useQueryClient();
  const listKey=["teacherCourses",session.account.id] as const;
  const directory=useQuery({
    queryKey:[...listKey,filter,pageNumber],
    enabled:!courseId,
    retry:false,
    gcTime:0,
    queryFn:async()=>{
      const data=await authorized<Page<Course>>(session.accessToken,`${root}?page=${pageNumber}&size=20${filter?`&status=${filter}`:""}`);
      if(!data || data.page!==pageNumber || !Array.isArray(data.items) || !data.items.every(valid) || typeof data.hasNext!=="boolean")throw new Error("Invalid course page");
      return data;
    }
  });
  const page=directory.isSuccess?directory.data:null;
  const denied=directory.error instanceof ApiRequestError && [401,403].includes(directory.error.status);
  useEffect(()=>{
    if(directory.error instanceof ApiRequestError && directory.error.status===401)clearSession();
  },[directory.error,clearSession]);
  const [selected,setSelected]=useState<Course|null>(null), [editing,setEditing]=useState(false);
  if (schedulePanel && selected?.id === courseId && selected && openedSessionCourse !== selected.id) {
    setOpenedSessionCourse(selected.id);
  }
  const [courseRevision, setCourseRevision] = useState(0);
  const [categories,setCategories]=useState<Category[]>([]), [categoryPage,setCategoryPage]=useState(-1), [more,setMore]=useState(false);
  const [busy,setBusy]=useState(false), [blocked,setBlocked]=useState(false), [message,setMessage]=useState("");
  const flight=useRef(false);
  useEffect(() => {
    if (!courseId) return;
    let active = true;
    queueMicrotask(()=>{
      if (!active)return;
      authorized<Course>(session.accessToken, `${root}/${courseId}`).then(data => {
        if (!valid(data) || data.id !== courseId || typeof data.description !== "string") throw new Error("Invalid course detail");
        if (active) { setSelected(data); setEditing(false); setBlocked(false); }
      }).catch(error => {
        if (!active) return;
        setMessage(error instanceof ApiRequestError && error.status === 404 ? "Không tìm thấy khóa học của bạn." : safeMessage(error));
        setSelected(null); setBlocked(true);
        if (error instanceof ApiRequestError && error.status === 401) clearSession();
      });
    });
    return () => { active = false; };
  }, [courseId, session.accessToken, clearSession, courseRevision]);
  async function run(work:()=>Promise<void>, mutation=false) {
    if(flight.current)return;
    flight.current=true;setBusy(true);setMessage("");
    try { await work(); } catch(error) {
      const known=error instanceof ApiRequestError;
      if(mutation && (!known || error.status>=500)) {
        setBlocked(true);setMessage("Chưa xác nhận được kết quả. Hãy tải lại khóa học trước khi tiếp tục. Yêu cầu không được tự động gửi lại.");
      } else {
        const messages: Record<string,string>={ COURSE_MEET_URL_INVALID:"Nhập liên kết Google Meet dạng https://meet.google.com/abc-defg-hij.", COURSE_PUBLICATION_SESSIONS:"Lưu lịch tuần và tạo đủ số buổi học. Tất cả các buổi phải còn lịch và chưa bắt đầu.", COURSE_RECEIVING_ACCOUNT_REQUIRED:"Để xuất bản, bạn cần tài khoản nhận tiền có ảnh QR đã được quản trị viên phê duyệt và đang hoạt động. Kiểm tra mục Tài khoản nhận tiền.", COURSE_PUBLICATION_TUITION:"Học phí phải lớn hơn 0 để xuất bản.", CATEGORY_INACTIVE:"Danh mục đã ngừng hoạt động. Hãy tải lại danh mục và chọn mục khác.", CATEGORY_NOT_FOUND:"Không tìm thấy danh mục.", COURSE_NOT_DRAFT:"Khóa học không còn là bản nháp. Hãy tải lại để xem trạng thái mới.", COURSE_NOT_FOUND:"Không tìm thấy khóa học của bạn." };
        setMessage(known ? messages[error.code] ?? safeMessage(error) : safeMessage(error));
        if(known && [401,403].includes(error.status)) {setBlocked(true);setSelected(null);setEditing(false);if(error.status===401)clearSession();}
      }
    } finally {flight.current=false;setBusy(false);}
  }
  async function loadCategories(number=0) {
    const data=await authorized<Page<Category>>(session.accessToken,`/teacher/categories?page=${number}&size=100`);
    if(!data || data.page!==number || typeof data.hasNext!=="boolean" || !Array.isArray(data.items) || !data.items.every(c=>typeof c.id==="string" && c.active===true && typeof c.name==="string"))throw new Error("Invalid category page");
    setCategories(old=>number===0?data.items:[...old,...data.items.filter(c=>!old.some(o=>o.id===c.id))]);setCategoryPage(number);setMore(data.hasNext);
  }
  async function detail(id:string) {
    const data=await authorized<Course>(session.accessToken,`${root}/${id}`);
    if(!valid(data)||data.id!==id||typeof data.description!=="string")throw new Error("Invalid course detail");
    setSelected(data);setEditing(false);
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(blocked||(!courseId&&denied)||flight.current)return;
    const f=new FormData(event.currentTarget), value=(key:string)=>String(f.get(key)??"");
    const body:Record<string,unknown>={categoryId:value("categoryId"),name:value("name"),description:value("description"),
      tuition:{amount:value("amount"),currency:"VND"},minStudents:Number(value("minStudents")),maxStudents:Number(value("maxStudents")),
      sessionCount:Number(value("sessionCount")),plannedStartDate:value("plannedStartDate"),timezone:value("timezone"),discount:null};
    if(Number(value("maxStudents"))<Number(value("minStudents"))) {setMessage("Số học viên tối đa phải lớn hơn hoặc bằng tối thiểu.");return;}
    if(value("percent")||value("startAt")||value("endAt")) {
      if(!value("percent")||!value("startAt")||!value("endAt")) {setMessage("Vui lòng nhập đủ phần trăm và thời gian giảm giá.");return;}
      body.discount={percent:value("percent"),startAt:value("startAt"),endAt:value("endAt")};
    }
    void run(async()=>{
      const saved=await authorized<Course>(session.accessToken,selected?`${root}/${selected.id}`:root,body,selected?"PATCH":"POST");
      if(!valid(saved)||typeof saved.description!=="string"||(selected&&saved.id!==selected.id))throw new Error("Invalid saved course");
      setSelected(saved);setEditing(false);void client.invalidateQueries({queryKey:listKey});router.push(`/teacher/courses/${saved.id}`);setMessage("Đã lưu bản nháp khóa học.");
    },true);
  }
  return <section className={styles.panel} aria-label="Khóa học của tôi" aria-busy={busy}>
    {busy&&<p role="status">Đang xử lý…</p>}{message&&<p className={styles.notice} role="alert">{message}</p>}
    {editing && <>
      <ol className={styles.steps} aria-label="Các bước xây dựng khóa học">
        {["Thông tin cơ bản", "Học phí & sĩ số", "Lịch giảng dạy", "Nội dung từng buổi", "Xem trước"].map((label, index) => <li key={label}><span>{index + 1}</span>{label}</li>)}
      </ol>
      <p>Tạo bản nháp → lưu lịch tuần → tạo buổi học → soạn nội dung từng buổi → xem trước thông tin đã lưu.</p>
    </>}
    {courseId && selected?.id === courseId && !editing && !blocked && <nav className={styles.courseTabs} aria-label="Các phần của khóa học">
      {[["overview","Tổng quan"],["sessions","Buổi học"],["assignments","Bài tập"],["students","Học viên"],["settings","Cài đặt"]].map(([value,label])=>
        <button key={value} className="ui-button ui-button-secondary" disabled={busy} aria-pressed={!preview && (value==="sessions"?schedulePanel:!schedulePanel&&tab===value)} onClick={()=>{
          setPreviewFor("");
          if(value==="sessions")onSchedule();
          else {setTab(value);setSessionsFor("");router.replace(`/teacher/courses/${courseId}`);}
        }}>{label}</button>)}
    </nav>}
    {selected&&selected.id===courseId&&!editing&&!blocked&&<button className="ui-button ui-button-secondary" onClick={()=>setPreviewFor(courseId!)}>Xem trước khóa học</button>}
    {selected&&selected.id===courseId&&!editing&&!blocked&&schedulePanel&&<details className={styles.invitationSection}><summary>Lời mời và nhắc lịch</summary><CourseInvitations key={selected.id} course={selected} session={session}/></details>}
    {selected&&selected.id===courseId&&!editing&&!blocked&&!preview&&!schedulePanel&&tab==="students"&&<CourseRoster key={`${selected.id}:${session.accessToken}`} courseId={selected.id} courseName={selected.name} courseStatus={selected.status} session={session} onConfirmed={() => setCourseRevision(n => n + 1)}/>}
    {selected&&selected.id===courseId&&!editing&&!blocked&&!preview&&!schedulePanel&&tab==="assignments"&&<TeacherAssignments key={`${selected.id}:${session.accessToken}`} course={selected} session={session}/>}
    {preview && courseId && selected?.id === courseId && !blocked && <TeacherCoursePreview key={courseId} session={session} courseId={courseId} />}
    <div hidden={schedulePanel || preview || (!!courseId && tab!=="overview" && tab!=="settings")}>
    {!courseId && !editing && <div>
      <div className={styles.directoryBar}>
        <h2>Khóa học của tôi</h2>
        <label>Trạng thái khóa học<select value={filter} onChange={e=>{setFilter(e.target.value);setPageNumber(0);}}>
          <option value="">Tất cả</option>{Object.entries(states).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <button className="ui-button ui-button-primary" disabled={busy||blocked||denied} onClick={()=>void run(async()=>{await loadCategories();setSelected(null);setEditing(true);})}>Tạo khóa học</button>
      </div>
      {lastCourseId && page?.items.some(item=>item.id===lastCourseId) && <button className="ui-button ui-button-secondary" onClick={()=>router.push(`/teacher/courses/${lastCourseId}`)}>Tiếp tục khóa học đã chọn</button>}
      {directory.isPending && <p role="status">Đang tải khóa học…</p>}
      {directory.isError && <p role="alert">{safeMessage(directory.error)} <button disabled={directory.isFetching} onClick={()=>void directory.refetch()}>Thử lại</button></p>}
      {page && <>
        {page.items.length ? <ul className={styles.list}>{page.items.map(c=><li key={c.id}>
          <div><strong>{c.name}</strong><p>{c.category.name} · {states[c.status]} · {tuitionLabel(c.tuition.amount)} · {c.sessionCount} buổi dự kiến</p></div>
          <button className="ui-button ui-button-secondary" disabled={busy} onClick={()=>router.push(`/teacher/courses/${c.id}`)}>Xem chi tiết</button>
        </li>)}</ul> : <p className={styles.empty}>{filter || pageNumber ? "Không có khóa học trên trang này." : "Bạn chưa có khóa học nào."}</p>}
        {(page.page>0 || page.hasNext) && <nav aria-label="Phân trang khóa học" className={styles.toolbar}>
          <button disabled={page.page===0} onClick={()=>setPageNumber(page.page-1)}>Trang trước</button><span>Trang {page.page+1}</span>
          <button disabled={!page.hasNext} onClick={()=>setPageNumber(page.page+1)}>Trang sau</button>
        </nav>}
      </>}
    </div>}
    {blocked && <button className="ui-button ui-button-secondary" disabled={busy} onClick={()=>void run(async()=>{
      if(courseId)await detail(courseId);
      else {await directory.refetch({throwOnError:true});setEditing(false);}
      setBlocked(false);
    })}>Kiểm tra lại khóa học</button>}
    {courseId && selected?.id !== courseId && !blocked && <p role="status">Đang tải chi tiết khóa học…</p>}
    {selected&&selected.id===courseId&&!editing&&<article className={styles.courseDetail}><header><h3>{selected.name}</h3><p>{selected.category.name} · {states[selected.status]}</p><div className={styles.toolbar}>{selected.status==="DRAFT"&&<button disabled={busy||blocked} onClick={()=>void run(async()=>{await loadCategories();setEditing(true);})}>Chỉnh sửa bản nháp</button>}<button disabled={busy||blocked} onClick={onSchedule}>Quản lý lịch & buổi học</button></div></header><div hidden={tab==="settings"}><dl className={styles.courseFacts}>{Object.entries({"Trạng thái":states[selected.status],"Danh mục":selected.category.name+(selected.category.active?"":" (ngừng hoạt động)"),"Mô tả":selected.description,"Học phí":tuitionLabel(selected.tuition.amount),"Số học viên":`${selected.minStudents}–${selected.maxStudents}`,"Ngày bắt đầu dự kiến":courseDate(selected.plannedStartDate),"Múi giờ":selected.timezone,"Số buổi dự kiến":selected.sessionCount,"Giảm giá":selected.discount?`${selected.discount.percent}% · ${selected.discount.startAt} → ${selected.discount.endAt}`:"Không"}).map(([label,text])=><div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
      {selected.status==="DRAFT"&&selected.plannedStartDate<today&&<p role="alert">Ngày bắt đầu dự kiến đã qua. Kiểm tra lịch: tất cả buổi học phải còn ở tương lai trước khi xuất bản.</p>}
      {selected.status==="DRAFT"&&tab==="overview"&&!blocked&&<CourseCoverUpload key={selected.id} id={selected.id} session={session}/>}
      <section className={styles.meetEditor} aria-label="Phòng học Google Meet"><h4>Phòng học Google Meet</h4>
      {!blocked && <TeacherMeetingStatus key={`${session.accessToken}:${selected.id}:${selected.status}`} id={selected.id} session={session} draft={selected.status==="DRAFT"} onSaved={setSavedMeet} />}

      {selected.status==="DRAFT" && <details><summary>Xuất bản khóa học</summary><p>Xác nhận liên kết phòng học trước khi xuất bản.</p><form onSubmit={event=>{
        event.preventDefault();
        const meetUrl=savedMeet;
        void run(async()=>{
          const published=await authorized<Course>(session.accessToken,`${root}/${selected.id}/publish`,{meetUrl},"POST");
          if(!valid(published)||published.id!==selected.id||published.status!=="PUBLISHED")throw new Error("Invalid publication response");
          setSelected(published);void client.invalidateQueries({queryKey:listKey});setMessage("Đã xuất bản khóa học.");
        },true);
      }}><p>{savedMeet?"Sử dụng liên kết phòng học đã lưu.":"Lưu liên kết Google Meet ở trên trước khi xuất bản."}</p>
        <button className="ui-button ui-button-primary" disabled={busy||blocked||!savedMeet}>Xuất bản khóa học</button>
      </form></details>}
      </section></div><div hidden={tab!=="settings"}>
      {selected.status==="DRAFT"&&tab==="settings"&&<details key={selected.id}><summary>Giới thiệu và lộ trình học</summary><OutlineEditor id={selected.id} session={session}/></details>}
      {selected.status!=="DRAFT"&&<p>Chỉ khóa học ở trạng thái bản nháp mới có thể chỉnh sửa thông tin tại đây.</p>}</div></article>}
    {editing&&(!courseId||selected?.id===courseId)&&<form key={selected?.id??"new"} onSubmit={submit}><h3>{selected?"Chỉnh sửa bản nháp":"Bản nháp mới"}</h3><fieldset disabled={busy||blocked||(!courseId&&denied)}><legend>Thông tin bản nháp</legend>
<section className={styles.formSection}><h4>1. Thông tin cơ bản</h4><div className={styles.grid}>
      <label>Danh mục<select name="categoryId" required defaultValue={selected?.category.id??""}><option value="">Chọn danh mục</option>{selected&&!categories.some(c=>c.id===selected.category.id)&&<option value={selected.category.id}>{selected.category.name} (giữ danh mục hiện tại)</option>}{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <div className={styles.toolbar}><button type="button" onClick={()=>void run(()=>loadCategories())}>Tải lại danh mục</button>{more&&<button type="button" onClick={()=>void run(()=>loadCategories(categoryPage+1))}>Thêm danh mục</button>}</div>
      <label>Tên khóa học<input name="name" required defaultValue={selected?.name}/></label>
      <label className={styles.wide}>Mô tả<textarea name="description" required rows={4} defaultValue={selected?.description}/></label>
</div></section>
<section className={styles.formSection}><h4>2. Học phí & sĩ số</h4><div className={styles.grid}>
      <label>Học phí (VND)<input name="amount" inputMode="decimal" required pattern="[0-9]+(\.[0-9]{1,2})?" defaultValue={selected?.tuition.amount??"0.00"}/></label>
      {([['minStudents','Số học viên tối thiểu',selected?.minStudents??1],['maxStudents','Số học viên tối đa',selected?.maxStudents??1]] as const).map(([name,label,value])=><label key={name}>{label}<input name={name} type="number" min={1} max={2147483647} step={1} required defaultValue={value}/></label>)}
      <label>Giảm giá (%) — không bắt buộc<input name="percent" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" defaultValue={selected?.discount?.percent}/></label>
      <label>Bắt đầu giảm giá (ISO 8601)<input name="startAt" placeholder="2026-12-01T00:00:00+07:00" defaultValue={selected?.discount?.startAt}/></label>
      <label>Kết thúc giảm giá (ISO 8601)<input name="endAt" placeholder="2026-12-10T00:00:00+07:00" defaultValue={selected?.discount?.endAt}/></label>
</div></section>
<section className={styles.formSection}><h4>3. Lịch giảng dạy dự kiến</h4><div className={styles.grid}>
      <label>Số buổi dự kiến<input name="sessionCount" type="number" min={1} max={2147483647} step={1} required defaultValue={selected?.sessionCount??1}/></label>
      <label>Ngày bắt đầu dự kiến<input name="plannedStartDate" type="date" required defaultValue={selected?.plannedStartDate}/></label>
      <label>Múi giờ<input name="timezone" required defaultValue={selected?.timezone??"Asia/Ho_Chi_Minh"}/></label>
</div></section>
<p>Để bỏ giảm giá, xóa cả ba trường giảm giá. Sau khi lưu bản nháp, cấu hình lịch tuần rồi tạo buổi học. Khi đã có buổi học, ngày bắt đầu, múi giờ và số buổi không thể thay đổi.</p>
      <div className={`${styles.toolbar} ${styles.wide}`}><button className="ui-button ui-button-primary">Lưu bản nháp</button><button type="button" className="ui-button ui-button-secondary" onClick={()=>setEditing(false)}>Hủy</button></div>
    </fieldset></form>}
    </div>
    <div hidden={!schedulePanel || preview}>
    <button className="ui-button ui-button-secondary" onClick={()=>{setSessionsFor("");router.replace(`/teacher/courses/${courseId}`);}}>Thông tin khóa học</button>
    <h3>{selected?.name ?? "Chưa chọn khóa học"}</h3>
    {(!selected||editing||blocked)&&<p>Chọn một khóa học trong mục Khóa học của tôi và tải chi tiết trước khi quản lý lịch.</p>}
    {selected&&selected.id===openedSessionCourse&&!editing&&!blocked&&<Activity mode={selected.id===courseId&&schedulePanel&&!preview ? "visible" : "hidden"}>
      <TeacherSessions key={selected.id} session={session} course={selected}/>
    </Activity>}
    </div>
  </section>;
}
