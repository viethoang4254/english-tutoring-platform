"use client";
import {useEffect,useState,useRef} from "react";
import {authorized,safeMessage,type Session} from "../auth/browser-api";
export function TeacherMeetingStatus({id,session,draft,onSaved}:{id:string;session:Session;draft:boolean;onSaved:(url:string)=>void}){
 const flight=useRef(false);const [busy,setBusy]=useState(false),[editing,setEditing]=useState(false),[error,setError]=useState("");
 const [result,setResult]=useState<{url?:string;error?:string}>();
 useEffect(()=>{let active=true;authorized<{meetUrl?:string}>(session.accessToken,`/teacher/courses/${id}/meeting`).then(data=>{if(!data||data.meetUrl&&!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(data.meetUrl))throw new Error("Invalid room");if(active){setResult({url:data.meetUrl});onSaved(data.meetUrl??"");}}).catch(e=>{if(active)setResult({error:safeMessage(e)});});return()=>{active=false;};},[id,session.accessToken,onSaved]);
 async function save(event:React.FormEvent<HTMLFormElement>){event.preventDefault();if(flight.current)return;flight.current=true;setBusy(true);setError("");
 const meetUrl=String(new FormData(event.currentTarget).get("meetUrl")??"").trim();
 try{const saved=await authorized<{meetUrl:string}>(session.accessToken,`/teacher/courses/${id}/meeting`,{meetUrl},"PUT");if(saved?.meetUrl!==meetUrl)throw new Error("Unconfirmed save");setResult({url:saved.meetUrl});onSaved(saved.meetUrl);setEditing(false);}catch(e){setError(safeMessage(e));}finally{flight.current=false;setBusy(false);}}
 const status=!result?<p role="status">Đang tải phòng học…</p>:result.error?<p role="alert">{result.error}</p>:result.url?<><p>Đã thiết lập liên kết</p><a href={result.url} target="_blank" rel="noreferrer">{result.url}</a></>:<p>Chưa thiết lập liên kết</p>;
 return <>{status}{draft&&result&&!result.error&&<button type="button" disabled={busy} onClick={()=>setEditing(!editing)}>{result.url?"Chỉnh sửa liên kết":"Thêm liên kết Google Meet"}</button>}{editing&&<form onSubmit={save}><label>Liên kết phòng học<input name="meetUrl" type="url" required defaultValue={result?.url} pattern="https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}"/></label><button disabled={busy}>{busy?"Đang lưu…":"Lưu liên kết"}</button></form>}{error&&<p role="alert">{error}</p>}</>;
}
