"use client";
import {useEffect,useState} from "react";
import { Icon } from "../../components/site-shell";
import Link from "next/link";
import {apiRequest} from "../../lib/api";
import styles from "./discovery.module.css";
type Category={id:string;name:string};
export function usePublicCategories(){
 const [result,setResult]=useState<{items:Category[];error?:boolean}>();
 useEffect(()=>{const controller=new AbortController();async function load(){const items:Category[]=[];
  for(let page=0;;page++){const data=await apiRequest<{items:Category[];page:number;hasNext:boolean}>(`/public/categories?page=${page}&size=100`,{credentials:"omit",cache:"no-store",signal:controller.signal});
   if(!data||data.page!==page||!Array.isArray(data.items)||typeof data.hasNext!=="boolean"||(data.hasNext&&!data.items.length))throw new Error("Invalid categories");
   items.push(...data.items);if(!data.hasNext)break;
  }if(!controller.signal.aborted)setResult({items});
 }load().catch(()=>{if(!controller.signal.aborted)setResult({items:[],error:true});});return()=>controller.abort();},[]);
 return {items:result?.items??[],loading:!result,error:result?.error};
}
export function PublicCategories(){const categories=usePublicCategories();return <section aria-labelledby="public-category-title"><h2 id="public-category-title">Danh mục khóa học</h2>{categories.loading?<p role="status">Đang tải danh mục…</p>:categories.error?<div role="alert">Chưa thể tải danh mục.</div>:categories.items.length?<div className={styles.categoryGrid}>{categories.items.map(c=><Link key={c.id} href={`/courses?category=${encodeURIComponent(c.id)}`}><Icon kind="book" />{c.name}<span aria-hidden="true"> →</span></Link>)}</div>:<p>Chưa có danh mục khả dụng.</p>}</section>;}
