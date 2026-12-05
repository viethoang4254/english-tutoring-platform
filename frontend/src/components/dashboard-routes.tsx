"use client";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { useSession } from "../features/auth/session-provider";
import { TeacherDashboard } from "../features/teacher/teacher-dashboard";
import { StudentDashboard } from "../features/student/student-dashboard";
import { StudentEnrollments } from "../features/enrollment/student-enrollments";
import { enrollmentFilter } from "../features/enrollment/enrollment";
import { AccountWorkspace } from "../features/auth/account-workspace";
import { AdminDashboard } from "../features/admin/admin-dashboard";
export function DashboardRoutes({children}:{children:ReactNode}) {
 const path=usePathname(),query=useSearchParams();const {session}=useSession();
 if (session?.account.role === "STUDENT" && (path === "/account" || path === "/student/enrollments")) {
   const id = query.get("id"), status = enrollmentFilter(query.get("status"));
   return <StudentDashboard>{path === "/account"
     ? <AccountWorkspace embeddedPanel="settings" dashboardPanel="password"/>
     : <StudentEnrollments key={`${session.accessToken}:${id ?? status ?? "list"}`} session={session} enrollmentId={id} status={status}/>}
   </StudentDashboard>;
 }
 if(session?.account.role==="ADMIN"&&path==="/account")return <AdminDashboard sectionName="account"/>;
 return <TeacherDashboard>{children}</TeacherDashboard>;
}
