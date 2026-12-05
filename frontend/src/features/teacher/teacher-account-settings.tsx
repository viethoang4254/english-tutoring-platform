"use client";
import type { Session } from "../auth/browser-api";
import { StudentProfile } from "../user/student-profile";
import { ChangePassword } from "../auth/change-password";
import styles from "./teacher-account-settings.module.css";

export function TeacherAccountSettings({session}:{session:Session}) {
  return <section className={styles.settings} aria-label="Cài đặt tài khoản gia sư">
    <header><h2>Cài đặt tài khoản</h2><p>Quản lý thông tin cá nhân và bảo mật tài khoản của bạn.</p></header>
    <StudentProfile session={session}/>
    <div className={styles.security}><ChangePassword session={session}/></div>
  </section>;
}
