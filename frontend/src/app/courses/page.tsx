import Link from 'next/link';
import { PublicLayout } from '../../components/site-shell';
import { CourseCatalog } from '../../features/course/course-catalog';
import styles from '../../features/course/discovery.module.css';
export default async function CoursesPage({searchParams}:{searchParams:Promise<{category?:string;q?:string;page?:string}>}) {
 const params=await searchParams;
 return <PublicLayout><main className={styles.page}>
  <nav className={styles.breadcrumb} aria-label="Đường dẫn"><Link href="/">Trang chủ</Link><span aria-hidden="true">/</span><span aria-current="page">Khám phá khóa học</span></nav>
  <CourseCatalog key={JSON.stringify(params)} discovery initialFilters={new URLSearchParams(Object.entries(params).filter((entry): entry is [string,string] => typeof entry[1] === "string")).toString()} />
 </main></PublicLayout>;
}
