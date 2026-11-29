"use client";
import { studentLoginReturn, teacherLoginReturn } from "./login-return";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "./session-provider";
import Link from "next/link";
import { Icon, PublicLayout } from "../../components/site-shell";
import { AccountWorkspace } from "./account-workspace";

export function AuthPage({ view, registered = false, reset = false, returnTo }: { view: "login" | "student" | "register" | "verify"; registered?: boolean; reset?: boolean; returnTo?: string }) {
  const { session, logoutNotice, dismissLogoutNotice } = useSession();
  useEffect(() => {
    if (view === "login" && logoutNotice) dismissLogoutNotice();
  }, [view, logoutNotice, dismissLogoutNotice]);
  const router = useRouter();
  const studentDestination = studentLoginReturn(returnTo) ?? "/student/dashboard";
  const teacherDestination = teacherLoginReturn(returnTo) ?? "/teacher";
  const redirectStudent = session?.account.role === "STUDENT" && (view === "login" || view === "student");
  const redirectAdmin = session?.account.role === "ADMIN" && view === "login";
  const redirectTeacher = session?.account.role === "TEACHER" && view === "login";
  useEffect(() => {
    if (redirectStudent) router.replace(studentDestination);
    else if (redirectAdmin) router.replace("/admin/dashboard");
    else if (redirectTeacher) router.replace(teacherDestination);
  }, [redirectStudent, redirectAdmin, redirectTeacher, router, studentDestination, teacherDestination]);
  if (redirectTeacher) return <main role="status">Đang mở Dashboard…</main>;
  if (redirectAdmin) return <main role="status">Đang mở trang quản trị…</main>;
  if (redirectStudent) return <main role="status">Đang mở bảng học tập…</main>;
  const title = view === "login" ? "Đăng nhập" : view === "student" ? "Đăng ký học viên" : view === "register" ? "Đăng ký gia sư" : "Xác minh email";
  return <div className="auth-page">
    <PublicLayout>
    <nav className="auth-breadcrumb" aria-label="Đường dẫn"><Link href="/">Trang chủ</Link><span aria-hidden="true">›</span><span aria-current="page">{title}</span></nav>
    <main className={view === "login" ? "public-login" : undefined}>
      {view === "login" && <section className="login-welcome"><Icon kind="book"/><p>Tiếng Anh Cùng Gia Sư</p><h1>Chào mừng bạn trở lại.</h1><Link href="/courses">Khám phá khóa học →</Link></section>}
      <AccountWorkspace stayOnPage={view === "login"} dedicatedLogin={view === "login"} initialView={view} initialMessage={reset ? "Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại." : registered && view === "login" ? "Đăng ký thành công. Bạn có thể đăng nhập bằng email và mật khẩu ngay bây giờ." : registered ? "Đã gửi hồ sơ gia sư. Nhập mã được gửi qua email để xác minh địa chỉ của bạn. Sau khi quản trị viên duyệt hồ sơ, bạn có thể đăng nhập và giảng dạy ngay cả khi chưa xác minh email." : logoutNotice} />
    </main>
    </PublicLayout>
  </div>;
}
