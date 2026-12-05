import type { ReactNode } from "react";
import Link from "next/link";
import { AccountControl } from "../features/auth/account-control";
import { BrandLogo } from "./brand-logo";
import styles from "../app/landing.module.css";

export function Icon({ kind }: { kind: "book" | "person" | "video" | "check" }) {
  return <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "book" && <><path d="M24 12C17 7 10 8 5 10v28c7-3 13-2 19 2 6-4 12-5 19-2V10c-5-2-12-3-19 2v28"/><path d="M11 17l7 1m-7 7 7 1m12-8 7-1m-7 9 7-1"/></>}
    {kind === "person" && <><circle cx="24" cy="15" r="8"/><path d="M9 41v-5a15 15 0 0 1 30 0v5M34 12l3 3 6-7"/></>}
    {kind === "video" && <><rect x="4" y="11" width="27" height="26" rx="5"/><path d="m31 19 12-6v22l-12-6"/><circle cx="17" cy="21" r="4"/><path d="M10 31a7 7 0 0 1 14 0"/></>}
    {kind === "check" && <><rect x="9" y="7" width="30" height="36" rx="4"/><path d="M18 7V4h12v3M16 24l5 5 11-12M17 36h14"/></>}
  </svg>;
}

function Brand({ compactOnMobile = false }: { compactOnMobile?: boolean }) {
  return <Link className={styles.brand} href="/" aria-label="Nền tảng gia sư tiếng Anh — Trang chủ">
    <BrandLogo decorative className={compactOnMobile ? styles.fullLogo : undefined} />
    {compactOnMobile && <BrandLogo compact decorative className={styles.compactLogo} />}
  </Link>;
}

type PublicNavProps = { home?: boolean; currentPage?: "about" | "contact" };

function Navigation({ home, currentPage }: PublicNavProps) {
  return <>
    <Link href={home ? "#trang-chu" : "/#trang-chu"} aria-current={home ? "page" : undefined}>Trang chủ</Link>
    <Link href="/courses">Khóa học</Link>
    <Link href="/about" aria-current={currentPage === "about" ? "page" : undefined}>Giới thiệu</Link>
    <Link href="/contact" aria-current={currentPage === "contact" ? "page" : undefined}>Liên hệ</Link>
  </>;
}

export function SiteHeader(props: PublicNavProps) {
  return <header className={`${styles.landing} ${styles.header}`}><div className={styles.headerInner}>
      <Brand compactOnMobile />
      <nav className={styles.desktopNav} aria-label="Điều hướng chính"><Navigation {...props} /></nav>
      <AccountControl />
      <details className={styles.mobileNav}><summary>Điều hướng <span aria-hidden="true">☰</span></summary><nav aria-label="Điều hướng di động"><Navigation {...props} /></nav></details>
    </div></header>;
}

export function SiteFooter({showTeacherRegistration=true}:{showTeacherRegistration?:boolean}) {
  return <footer className={`${styles.landing} ${styles.footer}`} id="lien-he"><div className={styles.container}>
      <div className={styles.footerGrid}><div><h2>THÔNG TIN</h2><Brand /><p>Nền tảng kết nối học viên với gia sư tiếng Anh qua các khóa học trực tuyến.</p>{showTeacherRegistration && <Link className={styles.teacherLink} href="/become-a-teacher">Đăng ký giảng viên <span aria-hidden="true">↗</span></Link>}</div>
        <div><h2>Khám phá</h2><Link href="/#trang-chu">Trang chủ</Link><Link href="/courses">Khóa học</Link><Link href="/about">Giới thiệu</Link></div>
        <div><h2>Tài khoản</h2><Link href="/login">Đăng nhập</Link><Link href="/register">Đăng ký học viên</Link></div>
        <div><h2>Liên hệ</h2><Link href="/contact">Gửi lời nhắn</Link></div>
      </div><div className={styles.footerBottom}>Nền tảng gia sư tiếng Anh<span>Kết nối để cùng tiến bộ.</span></div>
    </div></footer>;
}

export function PublicLayout({children,showTeacherRegistration=true,...nav}:PublicNavProps & {children:ReactNode;showTeacherRegistration?:boolean}) { return <><SiteHeader {...nav}/>{children}<SiteFooter showTeacherRegistration={showTeacherRegistration}/></>; }
