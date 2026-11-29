"use client";
import {Fragment,useEffect,useState} from "react";
import {authorized,safeMessage,type Session} from "../auth/browser-api";
import {useSession} from "../auth/session-provider";
import {ApiRequestError} from "../../lib/api";
import ui from "./admin-users.module.css";
type Course={id:string;name:string;description:string|null;teacher:{id:string;fullName:string};category:{id:string;name:string};tuition:{amount:string;currency:string};status:string;timezone:string;enrollmentCount:number;activeEnrollmentCount:number;plannedSessions:number;recordedSessions:number;scheduledSessions:number;firstSessionAt:string|null;lastSessionAt:string|null};
type Page={items:Course[];page:number;size:number;hasNext:boolean};
const statuses:Record<string,string>={DRAFT:"Bản nháp",PUBLISHED:"Đã xuất bản",COMPLETED:"Đã hoàn thành",CANCELLED:"Đã hủy",ARCHIVED:"Đã lưu trữ"};
export function AdminCourses({session}:{session:Session}){
 const {clearSession}=useSession();
 const [query,setQuery]=useState({page:0,search:"",teacherId:"",categoryId:"",status:"",attempt:0});
 const [selected,setSelected]=useState("");
 const [options,setOptions]=useState<{teachers:Record<string,string>;categories:Record<string,string>}>({teachers:{},categories:{}});
 const [optionError,setOptionError]=useState(""),[optionAttempt,setOptionAttempt]=useState(0);
 const [optionsReady,setOptionsReady]=useState(false);
 useEffect(()=>{let active=true;
  async function directory(path:string,nameKey:"fullName"|"name"){
   const values:Record<string,string>={};
   for(let page=0;active;page++){
    const data=await authorized<{items:{id:string;fullName?:string;name?:string}[];page:number;hasNext:boolean}>(session.accessToken,`${path}&size=100&page=${page}`);
    if(!data||!Array.isArray(data.items)||data.page!==page||typeof data.hasNext!=="boolean"||(data.hasNext&&!data.items.length))throw new Error("Invalid options");
    for(const item of data.items){const name=item[nameKey];if(typeof name!=="string"||!item.id)throw new Error("Invalid option");values[item.id]=name;}
    if(!data.hasNext)return values;
   }
   return values;
  }
  Promise.all([directory("/admin/users?role=TEACHER","fullName"),directory("/admin/categories?","name")]).then(([teachers,categories])=>{if(active){setOptions({teachers,categories});setOptionsReady(true);}}).catch(e=>{if(active){setOptionError(safeMessage(e));if(e instanceof ApiRequestError&&e.status===401)clearSession();}});
  return()=>{active=false;};
 },[session.accessToken,optionAttempt,clearSession]);
 const [result,setResult]=useState<Page>(),[detail,setDetail]=useState<Course>(),[error,setError]=useState("");
 useEffect(()=>{let active=true;const params=new URLSearchParams({page:String(query.page),size:"20"});
  for(const key of ["search","teacherId","categoryId","status"] as const)if(query[key])params.set(key,query[key]);
  const path=selected?`/admin/courses/${selected}`:`/admin/courses?${params}`;
  authorized<Page|Course>(session.accessToken,path).then(value=>{if(!active)return;if(!value)throw new Error("Missing response");if(selected)setDetail(value as Course);else {
    const page=value as Page;
    if(!Array.isArray(page.items)||page.page!==query.page||typeof page.hasNext!=="boolean")throw new Error("Invalid page");
    setResult(page);
   }})
   .catch(e=>{if(active){setError(safeMessage(e));if(e instanceof ApiRequestError&&e.status===401)clearSession();}});
  return()=>{active=false;};
 },[session.accessToken,query,selected,clearSession]);
 function load(next=query,id=""){setError("");setDetail(undefined);setResult(undefined);setSelected(id);setQuery({...next,attempt:query.attempt+1});}
 const money=(c:Course)=>new Intl.NumberFormat("vi-VN",{style:"currency",currency:c.tuition.currency}).format(Number(c.tuition.amount));
 const date=(value:string|null,zone:string)=>value?new Intl.DateTimeFormat("vi-VN",{dateStyle:"medium",timeStyle:"short",timeZone:zone}).format(new Date(value)):"Chưa có lịch";
 return <section className={`${ui.panel} ${ui.directory}`} aria-label="Danh sách khóa học">
 <header className={ui.heading}><h2>Tổng quan khóa học</h2><p>Theo dõi khóa học, gia sư và tình trạng đăng ký.</p></header>
 {selected?<button onClick={()=>load()}>Về danh sách khóa học</button>:<form key={`${query.search}-${query.teacherId}-${query.categoryId}-${query.status}`} className={ui.filters} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);load({page:0,attempt:0,search:String(f.get("search")??"").trim(),teacherId:String(f.get("teacherId")??""),categoryId:String(f.get("categoryId")??""),status:String(f.get("status")??"")});}}>
 <label>Tên khóa học<input name="search" maxLength={100} defaultValue={query.search}/></label>
 <label>Gia sư<select disabled={!optionsReady} name="teacherId" aria-label="Gia sư" defaultValue={query.teacherId}><option value="">Tất cả gia sư</option>{Object.entries(options.teachers).sort((a,b)=>a[1].localeCompare(b[1],"vi")).map(([id,name])=><option key={id} value={id}>{name} (#{id})</option>)}</select></label>
 <label>Danh mục<select disabled={!optionsReady} name="categoryId" aria-label="Danh mục" defaultValue={query.categoryId}><option value="">Tất cả danh mục</option>{Object.entries(options.categories).sort((a,b)=>a[1].localeCompare(b[1],"vi")).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
 <label>Trạng thái<select name="status" aria-label="Trạng thái khóa học" defaultValue={query.status}><option value="">Tất cả</option>{Object.entries(statuses).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><div className={ui.toolbarActions}><button className={ui.primary}>Tìm khóa học</button><button type="button" onClick={()=>load(query,selected)}>{error?"Thử lại":"Tải lại khóa học"}</button></div>
 </form>}
 {!selected&&!optionsReady&&(optionError?<div role="alert">Không tải được bộ lọc. <button onClick={()=>{setOptionError("");setOptionAttempt(n=>n+1);}}>Thử lại bộ lọc</button></div>:<p role="status">Đang tải bộ lọc…</p>)}
 {selected&&<button onClick={()=>load(query,selected)}>{error?"Thử lại":"Tải lại khóa học"}</button>}
 {error?<p role="alert">{error}</p>:!result&&!detail?<p role="status">Đang tải khóa học…</p>:null}
 {result&&<>{!result.items.length?<div className={ui.empty}><h3>Không tìm thấy khóa học.</h3><p>Thử đổi tên hoặc chọn tất cả trong các bộ lọc.</p><button onClick={()=>load({...query,page:0,search:"",teacherId:"",categoryId:"",status:""})}>Xóa bộ lọc</button></div>:<table><caption>Khóa học của các gia sư</caption><thead><tr><th>Khóa học / Gia sư</th><th>Danh mục</th><th>Học phí</th><th>Đăng ký / Trạng thái</th><th>Chi tiết</th></tr></thead><tbody>{result.items.map(c=><tr key={c.id}>
 <td><strong>{c.name}</strong><p>{c.teacher.fullName} · Mã {c.teacher.id}</p></td><td data-label="Danh mục">{c.category.name}</td><td data-label="Học phí">{money(c)}</td><td data-label="Đăng ký / Trạng thái">{c.enrollmentCount} lượt đăng ký <span className={ui.badge}>{statuses[c.status]}</span></td><td><button onClick={()=>load(query,c.id)}>Xem khóa học {c.id}</button></td>
 </tr>)}</tbody></table>}<nav aria-label="Phân trang khóa học"><button disabled={query.page===0} onClick={()=>load({...query,page:query.page-1})}>Trang trước</button><span>Trang {query.page+1}</span><button disabled={!result.hasNext} onClick={()=>load({...query,page:query.page+1})}>Trang sau</button></nav></>}
 {detail&&<article aria-label="Chi tiết khóa học"><h2>{detail.name}</h2><dl className={ui.details}>{Object.entries({"Mô tả":detail.description??"Chưa có mô tả","Gia sư":detail.teacher.fullName,"Danh mục":detail.category.name,"Học phí":money(detail),"Trạng thái":statuses[detail.status],"Tổng đăng ký đã ghi nhận":detail.enrollmentCount,"Đăng ký đang hoạt động":detail.activeEnrollmentCount,"Buổi học dự kiến":detail.plannedSessions,"Buổi học đã tạo":detail.recordedSessions,"Buổi học đã lên lịch":detail.scheduledSessions,"Buổi lên lịch đầu tiên":date(detail.firstSessionAt,detail.timezone),"Kết thúc buổi lên lịch cuối":date(detail.lastSessionAt,detail.timezone),"Múi giờ":detail.timezone}).map(([label,value])=><Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl><p>Tổng đăng ký bao gồm mọi trạng thái; không phải số học viên được cấp quyền tham gia.</p></article>}
 </section>;
}
