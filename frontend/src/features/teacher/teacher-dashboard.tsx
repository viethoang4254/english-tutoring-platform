"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Activity, useEffect, useState, type ReactNode } from "react";
import { useSession } from "../auth/session-provider";
import { studentLoginReturn } from "../auth/login-return";
import { authorized, safeMessage, type Account, type Onboarding } from "../auth/browser-api";
import { ApiRequestError } from "../../lib/api";
import { AccountWorkspace } from "../auth/account-workspace";
import { AuthLayout } from "../auth/auth-page";
import { StudentEnrollments } from "../enrollment/student-enrollments";
import { TeacherAccounts } from "../receiving/teacher-accounts";
import { TeacherAccountSettings } from "./teacher-account-settings";
import { TeacherOverview } from "./teacher-overview";
import { TeacherCalendar } from "./teacher-calendar";
import { TeacherSessionManagement } from "./teacher-session-management";
import { TeacherCourses } from "./teacher-courses";
import styles from "../admin/admin-dashboard.module.css";
import { DashboardLayout } from "../../components/dashboard-layout";

export function TeacherDashboard({ children }: { children: ReactNode }) {
  const { session, clearSession, logout, loggingOut, logoutNotice } = useSession();
  const path = usePathname(), search = useSearchParams(), router = useRouter();
  const [eligible, setEligible] = useState(false), [checkedToken, setCheckedToken] = useState("");
  const [attempt, setAttempt] = useState(0), [message, setMessage] = useState("");
  const [selectedCourse, setSelectedCourse] = useState<string>();
  const [visitedCourses, setVisitedCourses] = useState(false);
  const [hadSession, setHadSession] = useState(false);
  if (session && !hadSession) setHadSession(true);
  const courseId = /^\/teacher\/courses\/([1-9][0-9]*)$/.exec(path)?.[1];
  if (courseId && courseId !== selectedCourse) setSelectedCourse(courseId);
  const checked = !!session && checkedToken === session.accessToken;
  useEffect(() => {
    if (session || logoutNotice) return;
    if (path.startsWith("/teacher") || path === "/student/enrollments") {
      const query = search.toString();
      const destination = path === "/student/enrollments" && query ? studentLoginReturn(`${path}?${query}`) ?? path : path;
      router.replace(`/login?next=${encodeURIComponent(destination)}`);
    }
  }, [session, path, search, router, logoutNotice]);
  useEffect(() => {
    if (!session) return;
    let active = true;
    async function check() {
      try {
        const account = await authorized<Account>(session!.accessToken, "/users/me");
        if (account?.id !== session!.account.id || account.role !== session!.account.role) throw new ApiRequestError(403,"ACCESS_DENIED","Denied");
        let allowed = false;
        if(account.role === "TEACHER") {
          const onboarding = await authorized<Onboarding>(session!.accessToken,"/teacher/onboarding");
          allowed = onboarding?.status === "APPROVED";
        }
        if(active) {setEligible(allowed); setMessage("");}
      } catch(error) {
        if(active) {setEligible(false);setMessage(safeMessage(error)); if(error instanceof ApiRequestError && error.status===401)clearSession();}
      } finally {if(active)setCheckedToken(session!.accessToken);}
    }
    void check(); return () => {active=false;};
  }, [session, attempt, clearSession]); // Eligibility is session-scoped; every protected API still rechecks current authority.
  if(!session && path !== "/account") return <main className={styles.gate} role="status">Đang chuyển đến trang đăng nhập…</main>;
  if(!session) return <AuthLayout view="login"><AccountWorkspace dedicatedLogin
    initialMessage={message || (hadSession ? "Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại." : "")} /></AuthLayout>;
  if(session.account.role!=="TEACHER" && path.startsWith("/teacher"))return <main className={styles.gate}><h1>Chưa thể mở không gian gia sư</h1><p role="alert">Tài khoản này không có quyền truy cập trang gia sư.</p><Link href={session.account.role==="ADMIN"?"/admin/dashboard":"/student/dashboard"}>Về bảng điều khiển</Link></main>;
  const section=search.get("section");
  const enrollmentPage = path === "/student/enrollments";
  const items = [
    {href:"/teacher",label:"Tổng quan",key:"overview"},
    ...(session.account.role==="STUDENT" ? [{href:"/student/enrollments",label:"Đăng ký của tôi",key:"enrollments"}] : []),
    ...(eligible && checked ? [
      {href:"/teacher/courses",label:"Quản lý khóa học",key:"courses"},
      {href:"/teacher/calendar",label:"Lịch dạy",key:"calendar"},
      {href:"/teacher/courses?section=sessions",label:"Buổi học",key:"sessions"},
      {href:"/teacher/payment-accounts",label:"Tài khoản nhận tiền",key:"receiving"},
    ] : []),

    ...(!eligible ? [{href:"/account",label:"Trạng thái hồ sơ đăng ký",key:"account"}] : []),
    {href:"/teacher/settings",label:"Cài đặt tài khoản",key:"settings"},
  ];
  const active = path==="/teacher/payment-accounts" ? "receiving" : enrollmentPage ? "enrollments" : path==="/teacher/calendar" ? "calendar" : path==="/account" ? "account" : path==="/teacher/settings" ? "settings" : path==="/teacher/profile" ? "teacher" : path.startsWith("/teacher/courses") ? section==="schedule"?"schedule":section==="sessions"?"sessions":"courses" : "overview";
  const teachingPage=["courses","schedule","sessions","calendar","receiving"].includes(active);
  const showCourses = active === "courses" || active === "schedule" || (active === "sessions" && !!courseId);
  if (eligible && checked && showCourses && !visitedCourses) setVisitedCourses(true);
  const title=items.find(i=>i.key===active)?.label ?? (active==="account"?"Hồ sơ đăng ký":"Không gian tài khoản");
  return <DashboardLayout title={title} roleLabel="Không gian gia sư" accountHref="/teacher/settings" navigationLabel="Điều hướng Dashboard" busy={loggingOut} onLogout={()=>void logout()} navigation={<>{items.map(item=><Link key={item.key} href={item.href} aria-current={active===item.key?"page":undefined}>{item.label}</Link>)}</>}>
        {message&&<p role="alert">{message}</p>}
        {teachingPage&&!checked&&<p role="status">Đang kiểm tra quyền giảng dạy…</p>}
        {teachingPage&&checked&&!eligible&&<section><h2>Chưa thể mở không gian gia sư</h2><p>Quyền giảng dạy yêu cầu hồ sơ được phê duyệt và tài khoản đủ điều kiện.</p><button onClick={()=>setAttempt(attempt+1)}>Kiểm tra lại</button><Link href="/account">Xem hồ sơ đăng ký và tài khoản</Link></section>}
        {eligible&&checked&&active==="calendar"&&<TeacherCalendar session={session}/>}
        {eligible&&checked&&active==="receiving"&&<TeacherAccounts key={session.accessToken} session={session}/>}
        {eligible&&checked&&active==="sessions"&&!courseId&&<TeacherSessionManagement key={session.account.id} session={session}/>}
        {eligible&&checked&&visitedCourses&&<Activity mode={showCourses ? "visible" : "hidden"}>
          <TeacherCourses key={session.accessToken} session={session} courseId={courseId} lastCourseId={selectedCourse}
            section={section === "schedule" || section === "sessions" ? section : undefined}/>
        </Activity>}
        {enrollmentPage && (session.account.role === "STUDENT" ? <StudentEnrollments key={`${session.accessToken}:${search.get("id") ?? "list"}`} session={session} enrollmentId={search.get("id")} /> : <p role="alert">Trang đăng ký chỉ dành cho học viên.</p>)}
        {active==="overview"&&eligible&&checked&&<TeacherOverview key={session.accessToken} session={session}/>}
        <div hidden={teachingPage || enrollmentPage || (active==="overview"&&eligible&&checked)}>
          {eligible&&checked&&(active==="settings"||active==="account") ? <TeacherAccountSettings session={session}/> : <AccountWorkspace embeddedPanel="dashboard" dashboardPanel={active==="teacher"?"teacher":active==="settings"?"password":active==="account"?(session.account.role==="TEACHER"?"teacher":session.account.role==="ADMIN"?"reviews":"profile"):"overview"}/>}
          {active==="account"&&session.account.role==="STUDENT"&&<p>Đăng ký gia sư sử dụng tài khoản riêng; tài khoản học viên không được chuyển vai trò.</p>}
        </div>
        <div hidden>{children}</div>
  </DashboardLayout>;
}
