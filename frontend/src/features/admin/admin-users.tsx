"use client";
import { useEffect,useMemo,useRef,useState } from "react";
import { useRouter,useSearchParams } from "next/navigation";
import { authorized,safeMessage,type Session } from "../auth/browser-api";
import { useSession } from "../auth/session-provider";
import { ApiRequestError } from "../../lib/api";
import { adminMutation } from "./admin-api";
import { CreateUser, UserDialog } from "./create-user";
import { AdminUserProfile, type AdminUser as User } from "./admin-user-profile";
import styles from "./admin-users.module.css";
type Page={items:User[];page:number;size:number;hasNext:boolean};
export function AdminUsers({session}:{session:Session}) {
 const {clearSession}=useSession();
 const router=useRouter(), params=useSearchParams();
 const pageText=params.get("page")??"0", search=params.get("search")??"", role=params.get("role")??"", locked=params.get("locked")??"";
 const page=Number(pageText);
 const valid=/^\d+$/.test(pageText)&&Number.isSafeInteger(page)&&page<=Math.floor(2147483647/20)
   &&search.length<=100&&Array.from(search).every(c=>c.charCodeAt(0)>=32&&(c.charCodeAt(0)<127||c.charCodeAt(0)>159))
   &&["","STUDENT","TEACHER","ADMIN"].includes(role)&&["","true","false"].includes(locked);
 const query=useMemo(()=>({page,search,role,locked}),[page,search,role,locked]);
 const [attempt,reload]=useState(0);
 const [loaded,setResult]=useState<{query:typeof query;value:Page}>(),[error,setError]=useState(""),[profile,setProfile]=useState<{id:string;edit:boolean}>(),[confirm,setConfirm]=useState<User>();
 const result=valid&&loaded?.query===query?loaded.value:undefined;
 const [creating,setCreating]=useState(false),[deleting,setDeleting]=useState<User>();
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");const flight=useRef(false);
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(""),6000);return()=>clearTimeout(timer);},[notice]);
 useEffect(()=>{if(!valid)return;let active=true;const params=new URLSearchParams({page:String(query.page),size:"20",search:query.search});if(query.role)params.set("role",query.role);if(query.locked)params.set("locked",query.locked);
  authorized<Page>(session.accessToken,`/admin/users?${params}`).then(data=>{if(!data||!Array.isArray(data.items)||data.page!==query.page)throw new Error("Invalid directory");if(active){setResult({query,value:data});setError("");}}).catch(e=>{if(active){setError(safeMessage(e));if(e instanceof ApiRequestError&&e.status===401)clearSession();}});return()=>{active=false;};
 },[session.accessToken,query,attempt,valid,clearSession]);
 function load(next=query,keepNotice=false){
  if(!keepNotice)setNotice("");setResult(undefined);setError("");setConfirm(undefined);
  if(valid&&next.page===query.page&&next.search===query.search&&next.role===query.role&&next.locked===query.locked){reload(value=>value+1);return;}
  const params=new URLSearchParams({section:"users",page:String(next.page)});
  if(next.search)params.set("search",next.search);
  if(next.role)params.set("role",next.role);
  if(next.locked)params.set("locked",next.locked);
  router.push(`/admin/dashboard?${params}`,{scroll:false});
 }
 async function changeLock(user:User){if(flight.current)return;flight.current=true;setBusy(true);setError("");setNotice("");try{
  const saved=await adminMutation<User>(session.accessToken,`/admin/users/${user.id}/lock`,{locked:!user.locked},"PATCH");if(!saved||saved.id!==user.id||saved.locked===user.locked)throw new Error("Unconfirmed status");setNotice(saved.locked?"Đã khóa tài khoản.":"Đã mở khóa tài khoản.");load(query,true);
 }catch(e){setError(safeMessage(e));setConfirm(undefined);if(e instanceof ApiRequestError&&e.status===401)clearSession();}finally{flight.current=false;setBusy(false);}}
 async function deleteUser(user:User){if(flight.current)return;flight.current=true;setBusy(true);setError("");setNotice("");try{
 const response=await adminMutation(session.accessToken,`/admin/users/${user.id}`,undefined,"DELETE");
 if(response!==undefined)throw new Error("Unconfirmed deletion");
 setDeleting(undefined);setNotice("Đã xóa vĩnh viễn tài khoản.");load({...query,page:0},true);
 }catch(e){setError(e instanceof ApiRequestError&&e.status===409?"Tài khoản có dữ liệu liên quan và không thể xóa.":safeMessage(e));if(e instanceof ApiRequestError&&e.status===401)clearSession();}finally{flight.current=false;setBusy(false);}}
 return <section aria-label="Danh sách người dùng" className={`${styles.panel} ${styles.directory}`}>
 <header className={styles.heading}><div><h2>Quản lý người dùng</h2><p>Tra cứu tài khoản và quản lý quyền truy cập.</p></div><button className={styles.primary} disabled={busy} onClick={()=>{setNotice("");setCreating(true);}}>Thêm người dùng</button></header>
 {creating&&<CreateUser session={session} close={()=>setCreating(false)} created={message=>{setCreating(false);setNotice(message);load(query,true);}}/>}
 {profile&&<AdminUserProfile key={profile.id} id={profile.id} initialEdit={profile.edit} session={session} close={()=>setProfile(undefined)} onSaved={()=>load()}/>}
 {deleting&&<UserDialog title="Xóa vĩnh viễn người dùng" busy={busy} close={()=>setDeleting(undefined)}><p>Xóa tài khoản {deleting.fullName}? Không thể hoàn tác. Tài khoản có dữ liệu nghiệp vụ sẽ không được xóa.</p>{error&&<p role="alert">{error}</p>}<button disabled={busy} onClick={()=>void deleteUser(deleting)}>Xác nhận xóa vĩnh viễn</button><button disabled={busy} onClick={()=>setDeleting(undefined)}>Hủy</button></UserDialog>}
 <form key={JSON.stringify([search,role,locked])} className={styles.filters} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);load({page:0,search:String(f.get("search")??"").trim(),role:String(f.get("role")??""),locked:String(f.get("locked")??"")});}}>
 <label>Tìm theo tên hoặc email<input name="search" maxLength={100} defaultValue={search}/></label>
 <label>Vai trò<select name="role" aria-label="Vai trò" defaultValue={role}><option value="">Tất cả</option>{["STUDENT","TEACHER","ADMIN"].map(r=><option key={r}>{r}</option>)}</select></label>
 <label>Trạng thái tài khoản<select name="locked" aria-label="Trạng thái tài khoản" defaultValue={locked}><option value="">Tất cả</option><option value="false">Hoạt động</option><option value="true">Đã khóa</option></select></label>
 <div className={styles.toolbarActions}><button className={styles.primary} disabled={busy}>Tìm kiếm</button><button type="button" disabled={busy} onClick={()=>load()}>Tải lại người dùng</button></div></form>
 {!valid&&<p role="alert">Bộ lọc hoặc số trang không hợp lệ. Hãy chọn lại và tìm kiếm.</p>}
 {error&&<p role="alert">{error}</p>}{notice&&<div className={styles.notice}><p role="status" aria-live="polite">{notice}</p><button aria-label="Đóng thông báo" onClick={()=>setNotice("")}>×</button></div>}{valid&&!result&&!error&&<p role="status" className={styles.loading}>Đang tải người dùng…</p>}
 {confirm&&<UserDialog title="Xác nhận trạng thái tài khoản" busy={busy} close={()=>setConfirm(undefined)}><p>{confirm.locked?"Mở khóa":"Khóa"} tài khoản {confirm.fullName}?</p><button disabled={busy} onClick={()=>void changeLock(confirm)}>Xác nhận</button><button disabled={busy} onClick={()=>setConfirm(undefined)}>Hủy</button></UserDialog>}
 {result&&<>{result.items.length===0?<div className={styles.empty}><h3>Không tìm thấy người dùng.</h3><p>Thử đổi từ khóa hoặc bộ lọc tài khoản.</p></div>:<table><caption>Danh sách tài khoản</caption><thead><tr><th>Họ tên / Email</th><th>Vai trò</th><th>Trạng thái</th><th>Xác minh email</th><th>Thao tác</th></tr></thead><tbody>{result.items.map(u=><tr key={u.id}>
 <td><strong>{u.fullName}</strong><div>{u.email}</div></td><td data-label="Vai trò">{u.role}</td><td data-label="Trạng thái">{u.locked?"Đã khóa":"Hoạt động"}</td><td data-label="Email">{u.emailVerified?"Đã xác minh":"Chưa xác minh"}</td><td><div className={styles.rowActions}><button disabled={busy} onClick={()=>{setNotice("");setProfile({id:u.id,edit:false});}}>Chi tiết</button>{u.role!=="ADMIN"&&u.id!==session.account.id&&<><button disabled={busy} onClick={()=>setConfirm(u)}>{u.locked?"Mở khóa":"Khóa"}</button><button disabled={busy} onClick={()=>{setNotice("");setProfile({id:u.id,edit:true});}}>Chỉnh sửa</button><button className={styles.danger} disabled={busy} onClick={()=>{setNotice("");setError("");setDeleting(u);}}>Xóa vĩnh viễn</button></>}</div></td></tr>)}</tbody></table>}
 <nav aria-label="Phân trang người dùng"><button disabled={busy||query.page===0} onClick={()=>load({...query,page:query.page-1})}>Trang trước</button><span>Trang {query.page+1}</span><button disabled={busy||!result.hasNext} onClick={()=>load({...query,page:query.page+1})}>Trang sau</button></nav></>}
 </section>;
}
