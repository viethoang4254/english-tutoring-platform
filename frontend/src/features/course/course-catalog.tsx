"use client";
import Link from 'next/link';
import {usePublicCategories} from './public-categories';
import { useEffect, useState } from 'react';
import { Icon } from '../../components/site-shell';
import { apiUrl, apiRequest } from '../../lib/api';
import { type PublicCoursePage, courseDate, enrollmentStatus, tuitionLabel } from './public-courses';
import styles from './discovery.module.css';

export function CourseCatalog({basePath="/courses",discovery=false,initialFilters=""}:{basePath?:string;discovery?:boolean;initialFilters?:string}) {
  const categoryDirectory=usePublicCategories();
  const internal = basePath !== "/courses";
  // The Student catalog mounts after the session/profile check, including on refresh.
  const [initial] = useState(() => new URLSearchParams(internal && typeof window !== "undefined" ? window.location.search : initialFilters));
  const requestedPage = Number(initial.get("page"));
  const [page, setPage] = useState(Number.isSafeInteger(requestedPage) && requestedPage >= 0 ? requestedPage : 0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setAttempt(value => value + 1); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);
  const [result, setResult] = useState<{key: string; data?: PublicCoursePage; error?: boolean}>();
  const [query, setQuery] = useState(() => (initial.get('q') ?? '').slice(0, 160));
  const [search, setSearch] = useState(query.trim());
  const pendingSearch = query.trim() !== search;
  useEffect(() => {
    if (!pendingSearch) return;
    const timer = window.setTimeout(() => setSearch(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [pendingSearch, query]);
  const [category, setCategory] = useState(initial.get('category') ?? '');
  useEffect(() => {
    if ((!internal && !discovery) || window.location.pathname !== basePath) return;
    const filters = new URLSearchParams();
    if (page) filters.set("page",String(page));
    if (search) filters.set("q",search);
    if (category) filters.set("category",category);
    const url = filters.size ? basePath + "?" + filters : basePath;
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null,"",url);
  },[internal,discovery,basePath,page,search,category]);
  const key = JSON.stringify([page, attempt, category, search]);
  useEffect(() => {
    if (pendingSearch) return;
    const controller = new AbortController();
    // An immediately unmounted effect should not start an HTTP request.
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      const filters = new URLSearchParams({ page: String(page), size: "20" });
      if (category) filters.set("categoryId", category);
      if (search) filters.set("q", search);
      apiRequest<PublicCoursePage>(`/public/courses?${filters}`, {credentials:'omit', cache:'no-store', signal:controller.signal})
      .then(data => { if (!data) throw new Error('Missing response'); if (!controller.signal.aborted) setResult({key,data}); })
      .catch(() => { if (!controller.signal.aborted) setResult({key,error:true}); });
    });
    return () => controller.abort();
  }, [page, key, category, search, pendingSearch]);
  const loading = pendingSearch || result?.key !== key;
  const data = loading ? undefined : result.data;
  const courses = data?.items ?? [];
  const categories = categoryDirectory.items;
  function resetFilters() { setQuery(''); setSearch(''); setCategory(''); setPage(0); }
  function changePage(next: number) { setPage(next); }
  return <>
    {discovery && <header className={styles.directoryHeader}><h1>{categories.find(item=>item.id===category)?.name ?? "Tìm khóa học"}</h1><p>Chọn lớp tiếng Anh phù hợp với mục tiêu và lịch học của bạn.</p></header>}
    <section className={styles.filters} aria-label="Tìm kiếm và lọc khóa học">
      <label>Tìm khóa học<input type="search" value={query} maxLength={160} onChange={event => {setQuery(event.target.value);setPage(0);}} placeholder="Tên khóa học, gia sư, danh mục…" /></label>
      <label>Danh mục<select aria-label="Danh mục" value={category} disabled={categoryDirectory.loading||!!categoryDirectory.error} onChange={event => {setCategory(event.target.value);setPage(0);}}><option value="">Tất cả danh mục</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    </section>
    {categoryDirectory.loading&&<p role="status">Đang tải danh mục…</p>}{categoryDirectory.error&&<p role="alert">Chưa thể tải danh mục.</p>}
    {loading ? <p role="status">Đang tải khóa học…</p> : !data ? <section className={styles.empty}><p role="alert">Chưa thể tải khóa học. Vui lòng thử lại.</p><button className="ui-button ui-button-primary" onClick={() => setAttempt(value => value + 1)}>Thử lại</button></section> : <>
    {courses.length > 0 && (query || category) && <div className={styles.results}><button className="ui-button ui-button-secondary" onClick={resetFilters}>Xóa bộ lọc</button></div>}
    {courses.length ? <div className={styles.grid}>{courses.map(course => <article className={styles.card} key={course.id}>
      {course.hasCover ? <img className={styles.coverImage} src={apiUrl(`/public/courses/${course.id}/cover`)} alt={`Ảnh bìa: ${course.name}`}/> : <div className={styles.coverFallback}><Icon kind="book" /><span>{course.category.name}</span></div>}
      <div className={styles.cardBody}><span className={styles.tag}>{course.category.name}</span><h2><Link href={`${basePath}/${course.id}`}>{course.name}</Link></h2><p className={styles.teacher}><Icon kind="person" />{course.teacher.fullName}</p><p>{course.description}</p>
        <div className={styles.schedule}><Icon kind={course.enrollmentOpen ? "check" : "book"} /><div>{enrollmentStatus(course.enrollmentOpen)}<small>Dự kiến bắt đầu: {courseDate(course.plannedStartDate)} · {course.sessionCount} buổi</small></div></div>
        <div className={styles.cardBottom}><div><small>Học phí gốc / cả khóa</small><strong>{tuitionLabel(course.tuition.amount)}</strong></div><Link href={`${basePath}/${course.id}`} aria-label={`Xem chi tiết ${course.name}`}>Xem chi tiết →</Link></div>
      </div>
    </article>)}</div> : <section className={styles.empty}><Icon kind="book" /><h2>{query ? "Không tìm thấy khóa học phù hợp" : category ? "Chưa có khóa học trong danh mục này." : "Chưa có khóa học được công khai."}</h2>
      <p>{query ? "Hãy thử từ khóa khác hoặc bỏ bộ lọc." : "Bạn có thể xem các danh mục khác trong khi chờ lớp mới."}</p>
      <div className={styles.emptyActions}><Link className="ui-button ui-button-secondary" href="/#public-category-title">Khám phá danh mục khác</Link>
      {(query || category) && <button className="ui-button ui-button-secondary" onClick={resetFilters}>{query ? "Đặt lại tìm kiếm" : "Tất cả khóa học"}</button>}</div></section>}
    {(page > 0 || data.hasNext) && <nav className={styles.results} aria-label="Phân trang khóa học"><button className="ui-button ui-button-secondary" disabled={page === 0} onClick={() => changePage(page - 1)}>Trang trước</button><span>Trang {data.page + 1}</span><button className="ui-button ui-button-secondary" disabled={!data.hasNext} onClick={() => changePage(page + 1)}>Trang sau</button></nav>}
    </>}
  </>;
}
