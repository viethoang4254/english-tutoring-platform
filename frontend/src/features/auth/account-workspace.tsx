"use client";

import { StudentProfile } from "../user/student-profile";

import { ChangePassword } from "./change-password";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "./session-provider";
import { PasswordField } from "./password-field";
import { ApiRequestError } from "../../lib/api";
import { authMutation, authorized, safeMessage, loginMessage, loginValidation, signIn, validPassword, type Onboarding, type Session } from "./browser-api";
import { roleLabels, statusLabels, formatDate } from "../../lib/vi";
import { AdminApplications } from "../teacher/admin-applications";

import dashboard from "../admin/admin-dashboard.module.css";
import { rememberLogin } from "./remember-session";
import authStyle from "./auth-form.module.css";
import layout from "./account-layout.module.css";

type Panel = "overview" | "profile" | "teacher" | "password" | "reviews";
type View = "login" | "register" | "student" | "verify";
const applicationFields = ["specialization", "teachingExperience", "introduction"] as const;
const labels = { specialization: "Chuyên môn", teachingExperience: "Kinh nghiệm giảng dạy", introduction: "Giới thiệu" };

const subscribeToHydration = () => () => {};

function ApplicationFields() {
  return applicationFields.map(name => <label key={name}>{labels[name]}<textarea name={name} required rows={3} /></label>);
}

export function AccountWorkspace({ initialView = "login", modal = false, dedicatedLogin = false, initialMessage = "", embeddedPanel, dashboardPanel, onAuthenticated, stayOnPage = false }: {
  dashboardPanel?: Panel; embeddedPanel?: "teacher" | "settings" | "dashboard"; initialView?: View; modal?: boolean; dedicatedLogin?: boolean; initialMessage?: string; onAuthenticated?: () => void; stayOnPage?: boolean;
}) {
  const { session, setSession, logout, loggingOut, clearSession: clearSharedSession } = useSession();
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<View>(initialView);
  const [status, setStatus] = useState<Onboarding | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const inFlight = useRef(false);
  const [message, setMessage] = useState(initialMessage);

  const clearSession = useCallback(() => {
    clearSharedSession(); setStatus(null); setReady(false); setPanel("overview");
  }, [clearSharedSession]);
  const run = useCallback(async (work: () => Promise<void>, login = false) => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage("");
    try { await work(); }
    catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) clearSession();
      setMessage(login ? loginMessage(error) : safeMessage(error));
    } finally { inFlight.current = false; setBusy(false); }
  }, [clearSession]);
  async function loadStatus(current: Session) {
    setReady(false);
    const latest = await authorized<Onboarding>(current.accessToken, "/teacher/onboarding");
    if (!latest || !/^[1-9][0-9]*$/.test(latest.applicationId) || !["PENDING", "APPROVED", "REJECTED"].includes(latest.status)) throw new Error("Invalid status response");
    setStatus(latest); setReady(true);
  }
  async function authenticate(body?: Record<string, string | boolean>) {
    clearSession();
    const current = await signIn(body);
    rememberLogin(body?.rememberMe === true);
    setSession(current);
    onAuthenticated?.();
    if (stayOnPage) return;
    if (current.account.role === "STUDENT") router.replace("/student/dashboard");
    else if (current.account.role === "ADMIN") router.replace("/admin/dashboard");
  }
  useEffect(() => {
    if (modal || initialView === "verify" || !session || session.account.role !== "TEACHER") return;
    let active = true;
    authorized<Onboarding>(session.accessToken, "/teacher/onboarding").then(latest => {
      if (!latest || !/^[1-9][0-9]*$/.test(latest.applicationId) || !["PENDING", "APPROVED", "REJECTED"].includes(latest.status)) throw new Error("Invalid status response");
      if (active) { setStatus(latest); setReady(true); }
    }).catch(error => {
      if (!active) return;
      if (error instanceof ApiRequestError && error.status === 401) clearSharedSession();
      setMessage(safeMessage(error));
    });
    return () => { active = false; };
  }, [session, modal, initialView, clearSharedSession]);
  function values(event: FormEvent<HTMLFormElement>): [HTMLFormElement, Record<string, string>] {
    event.preventDefault();
    const form = event.currentTarget;
    return [form, Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, String(value)]))];
  }
  function validate(data: Record<string, string>) {
    if (Object.entries(data).some(([key, value]) => key !== "password" && (!value.trim() || value.includes("\0")))) throw new ApiRequestError(400, "INVALID_REQUEST", "Invalid input");
    if (data.password !== undefined && !validPassword(data.password)) throw new ApiRequestError(400, "INVALID_REQUEST", "Invalid input");
  }

  const teaching = session?.account.role === "TEACHER" && ready && status?.status === "APPROVED";
  const navigation: [Panel, string][] = [["overview", "Tổng quan"]];
  if (session?.account.role === "STUDENT" || session?.account.role === "TEACHER") navigation.push(["profile", "Hồ sơ cá nhân"]);
  if (session?.account.role === "TEACHER" && !teaching) navigation.push(["teacher", "Hồ sơ gia sư"]);
  if (session?.account.role === "ADMIN" && session.account.emailVerified) navigation.push(["reviews", "Xét duyệt gia sư"]);
  navigation.push(["password", "Đổi mật khẩu"]);
  const activePanel = dashboardPanel ?? (embeddedPanel === "teacher" ? "teacher" : navigation.some(([key]) => key === panel) ? panel : "overview");
  function selectPanel(next: Panel) { setPanel(next); setMenuOpen(false); panelHeading.current?.focus(); }

  const showAuthForm = !session || view === "verify";
  return <div className={`account-workspace auth-panel ${showAuthForm ? authStyle.form : ""} ${!session && view === "login" ? authStyle.login : ""} ${!showAuthForm && !modal ? layout.workspace : ""} ${modal ? "auth-modal-panel" : ""}`} onInvalid={event => {
    const field = event.target;
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.setCustomValidity(field.validity.valueMissing ? "Vui lòng điền thông tin này." :
        field.validity.typeMismatch ? "Vui lòng nhập địa chỉ email hợp lệ." : "Vui lòng kiểm tra thông tin đã nhập.");
    }
  }} onInput={event => {
    const field = event.target;
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.setCustomValidity("");
  }}>
    {!embeddedPanel && !modal && !dedicatedLogin && initialView === "login" && <h1>Tài khoản</h1>}
    {!embeddedPanel && !modal && !dedicatedLogin && session && initialView === "login" && <details key={session ? "signed-in" : "signed-out"} className="account-menu">
      <summary>Tài khoản</summary>
      {(
      <button disabled={busy || loggingOut} onClick={() => void logout()}>Đăng xuất</button>
      )}
    </details>}
    <p role="status" aria-live="polite">{message}</p>
    {showAuthForm ? <>
      {view === "login" && <section>
        <h2>Đăng nhập</h2>
        <p className={authStyle.intro}>Tiếp tục hành trình học tiếng Anh của bạn.</p>
        <form method="post" noValidate onSubmit={event => {
          const [form, data] = values(event);
          const error = loginValidation(data.email ?? "", data.password ?? "");
          if (error) { setMessage(error); return; }
          void run(async () => { await authenticate({email:data.email.trim(), password:data.password, rememberMe:data.rememberMe === "on"}); form.reset(); }, true);
        }}>
          <fieldset disabled={!hydrated || busy}><label>Email<input name="email" type="email" autoComplete="username" required /></label>
            <PasswordField clearable />
            <div className={authStyle.options}><label><input type="checkbox" name="rememberMe" />Ghi nhớ đăng nhập</label><Link className="recovery-note" href="/forgot-password">Quên mật khẩu?</Link></div>
            <button className="auth-primary" type="submit">{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button></fieldset>
        </form>
        <p className="auth-switch">Bạn chưa có tài khoản? <Link href="/register">Đăng ký ngay</Link></p>
      </section>}
      {(view === "register" || view === "student") && <section key={view}><h2>Đăng ký {view === "student" ? "học viên" : "gia sư"}</h2>
        <form method="post" onSubmit={event => { const [form, data] = values(event); void run(async () => {
          const { confirmPassword, ...request } = data;
          if (view === "student" && request.password !== confirmPassword) { setMessage("Mật khẩu xác nhận không khớp."); return; }
          if (view === "student" && !/^[A-Za-z][A-Za-z0-9_]{2,29}$/.test(request.username.replace(/^ +| +$/g, ""))) {
            setMessage("Tên người dùng không hợp lệ: 3–30 ký tự, bắt đầu bằng chữ cái; chỉ gồm chữ không dấu, số hoặc dấu gạch dưới."); return;
          }
          if (view === "student" && !/^(?:0|\+84)[35789][0-9]{8}$/.test(request.phone.replace(/^ +| +$/g, ""))) {
            setMessage("Số điện thoại không hợp lệ. Ví dụ: 0912345678 hoặc +84912345678."); return;
          }
          if (!validPassword(request.password)) { setMessage("Vui lòng kiểm tra thông tin đã nhập: mật khẩu cần 8–64 ký tự, tối đa 72 byte UTF-8."); return; }
          validate(request);
          await authMutation(view === "student" ? "/auth/register/student" : "/auth/register/teacher", request);
          form.reset(); router.push(view === "student" ? "/login?registered=1" : "/verify-email?registered=1");
        }); }}><fieldset className="registration-grid" disabled={!hydrated || busy}>
          <label>Họ và tên<input name="fullName" autoComplete="name" placeholder="Nguyễn Văn An" required /></label>
          {view === "student" && <div><label>Tên người dùng<input name="username" autoComplete="username" required placeholder="nguyenvanan" /></label></div>}
          <label>Email<input name="email" type="email" autoComplete="email" placeholder="ban@example.com" required /></label>
          {view === "student" && <div><label>Số điện thoại<input name="phone" type="tel" autoComplete="tel" required placeholder="0912345678" /></label></div>}
          <PasswordField registration />
          {view === "student" && <PasswordField registration confirm />}
          {view === "register" && <ApplicationFields />}<button className="auth-primary" type="submit">Tạo tài khoản {view === "student" ? "học viên" : "gia sư"}</button>
        </fieldset></form><p className="auth-switch">Bạn đã có tài khoản? <Link href="/login">Đăng nhập</Link></p></section>}
      {view === "verify" && <section><h2>Xác minh địa chỉ email</h2>
        <form onSubmit={event => { const [form, data] = values(event); void run(async () => {
          validate(data); await authMutation("/auth/email-verification", data); form.reset();
          if (!session) setView("login");
          setMessage("Email đã được xác minh.");
        }); }}><fieldset disabled={busy}><label>Mã xác minh<input name="token" autoComplete="off" required /></label><button type="submit">Xác minh mã</button></fieldset></form>
        <p>Nếu cần mã mới để đổi địa chỉ email, hãy liên hệ quản trị viên. Biểu mẫu bên dưới dùng để gửi lại mã đăng ký.</p>
        <form onSubmit={event => { const [, data] = values(event); void run(async () => {
          validate(data); await authMutation("/auth/email-verification/resend", data);
          setMessage("Nếu đủ điều kiện, email xác minh đã được gửi. Vui lòng chờ ít nhất 60 giây trước khi yêu cầu gửi lại.");
        }); }}><fieldset disabled={busy}><label>Địa chỉ email nhận lại mã<input name="email" type="email" autoComplete="email" placeholder="ban@example.com" required /></label><button type="submit">Gửi lại email xác minh</button></fieldset></form>
      </section>}
    </> : <div className={embeddedPanel ? undefined : dashboard.dashboard}>
      {!embeddedPanel && <aside className={`${dashboard.sidebar} ${layout.sidebar}`}>
        <div className={dashboard.identity}><span aria-hidden="true">TK</span><div><strong>Không gian tài khoản</strong><p>{roleLabels[session.account.role]}</p></div></div>
        <button className={dashboard.mobileToggle} aria-expanded={menuOpen} aria-controls="account-navigation" onClick={() => setMenuOpen(!menuOpen)}>Điều hướng tài khoản</button>
        <nav id="account-navigation" data-open={menuOpen} aria-label="Điều hướng tài khoản" className={menuOpen ? dashboard.open : dashboard.navigation}>
          {navigation.map(([key, label]) => <button key={key} aria-current={activePanel === key ? "page" : undefined} onClick={() => selectPanel(key)}>{label}</button>)}
          {teaching && <Link href="/teacher">Không gian gia sư</Link>}
          {session.account.role === "STUDENT" && <Link href="/student/dashboard">Bảng học tập</Link>}
          {session.account.role === "ADMIN" && <Link href="/admin/dashboard">Bảng quản trị</Link>}
        </nav>
      </aside>}
      <div className={dashboard.content}>
      {!embeddedPanel && <header className={dashboard.welcome}><p>KHÔNG GIAN TÀI KHOẢN</p><h2 ref={panelHeading} tabIndex={-1}>{navigation.find(([key]) => key === activePanel)?.[1]}</h2></header>}

      <section hidden={(!dashboardPanel && !!embeddedPanel) || activePanel !== "overview"} className={dashboard.card}><h3>Chào mừng bạn</h3><p>Chọn mục trong điều hướng để quản lý hồ sơ, khóa học và bảo mật tài khoản.</p>
      <p>Đã đăng nhập với vai trò {roleLabels[session.account.role]}.</p></section>
      {(session.account.role === "STUDENT" || session.account.role === "TEACHER") && <div hidden={embeddedPanel !== "settings" && activePanel !== "profile" && !(embeddedPanel === "dashboard" && (activePanel === "password" || activePanel === "teacher"))}><StudentProfile session={session} /></div>}
      <div hidden={embeddedPanel !== "settings" && activePanel !== "password"}><ChangePassword session={session} /></div>

      {session.account.role === "ADMIN" && session.account.emailVerified && activePanel === "reviews" &&
        <AdminApplications session={session} busy={busy} run={run} message={message} />}
      {session.account.role === "TEACHER" && !ready && activePanel === "teacher" && <p role="status">Đang kiểm tra hồ sơ gia sư. <button disabled={busy} onClick={() => void run(() => loadStatus(session))}>Kiểm tra lại</button></p>}
      {session.account.role === "TEACHER" && ready && !teaching && <section hidden={activePanel !== "teacher"} className={dashboard.card}>
        <h2>Hồ sơ đăng ký gia sư</h2>
        <button disabled={busy} onClick={() => void run(() => loadStatus(session))}>Cập nhật trạng thái hồ sơ</button>
        {!ready && <p>Vui lòng kiểm tra trạng thái mới nhất trước khi gửi. Chỉ có thể gửi lại sau khi kiểm tra thành công.</p>}
        {status && <>
          <p>Trạng thái hồ sơ: <strong>{statusLabels[status.status]}</strong>{!ready && " (lần cập nhật gần nhất)"}</p>
          <p>Ngày gửi: <time dateTime={status.submittedAt}>{formatDate(status.submittedAt)}</time></p>
          {status.status === "PENDING" && <p>Hồ sơ của bạn đang chờ xét duyệt.</p>}
          {status.status === "APPROVED" && <><p>Hồ sơ của bạn đã được phê duyệt. Quyền giảng dạy vẫn phụ thuộc vào điều kiện hiện tại của tài khoản.</p></>}
          {status.status === "REJECTED" && <>
            <p className="review-reason">Lý do từ chối: {status.rejectionReason ?? "Chưa có lý do."}</p>
            <form onSubmit={event => { const [form, data] = values(event);
              if (!ready) return;
              void run(async () => {
                validate(data); setReady(false);
                try {
                  const created = await authorized<Onboarding>(session.accessToken, `/teacher/applications/${status.applicationId}/resubmit`, data);
                  if (!created || created.status !== "PENDING") throw new Error("Invalid submission response");
                  setStatus(created); setReady(true); form.reset(); setMessage("Hồ sơ đã được gửi lại để xét duyệt.");
                } catch (error) {
                  // Never replay the mutation: reconcile against the authoritative latest snapshot.
                  if (error instanceof ApiRequestError && error.status === 401) throw error;
                  try { await loadStatus(session); } catch (lookupError) {
                    setReady(false);
                    if (lookupError instanceof ApiRequestError && lookupError.status === 401) { clearSession(); throw lookupError; }
                  }
                  setMessage(`${safeMessage(error)} Đã yêu cầu cập nhật trạng thái mới nhất; vui lòng kiểm tra trước khi thử lại.`);
                }
              });
            }}><fieldset disabled={busy || !ready}><legend>Gửi lại hồ sơ</legend><ApplicationFields /><button type="submit">Gửi lại hồ sơ</button></fieldset></form>
          </>}
        </>}
      </section>}
      </div>
    </div>}
  </div>;
}
