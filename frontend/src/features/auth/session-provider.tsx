"use client";

import { createContext, useCallback, useContext, useState, useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { restoreGoogleReturn } from "../google-calendar/google-return";
import { rememberLogin, restoreRememberedSession } from "./remember-session";
import { authMutation, type Session } from "./browser-api";

const Context = createContext<{
  session: Session | null;
  setSession: (session: Session | null) => void;
  clearSession: () => void;
  logout: () => Promise<void>;
  loggingOut: boolean;
  logoutNotice: string;
  dismissLogoutNotice: () => void;
  googleOutcome: string | null;
  dismissGoogleOutcome: () => void;
} | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const queryClient = useQueryClient();
  const router = useRouter();
  const logoutPending = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutNotice, setLogoutNotice] = useState("");
  const dismissLogoutNotice = useCallback(() => setLogoutNotice(""), []);
  const [restoring, setRestoring] = useState(true);
  const [googleOutcome, setGoogleOutcome] = useState<string | null>(null);
  const dismissGoogleOutcome = useCallback(() => setGoogleOutcome(null), []);
  const [returnFailed, setReturnFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const callback = restoreGoogleReturn();
    if (callback) void callback.then(result => {
      if (!active) return;
      if (result && (result.session.account.role === "STUDENT" || result.session.account.role === "TEACHER")) {
        setSession(result.session);
        setGoogleOutcome(result.outcome);
        router.replace(result.session.account.role === "STUDENT" ? "/student/dashboard/schedule" : "/teacher");
      }
      else setReturnFailed(true);
      setRestoring(false);
    });
    else void restoreRememberedSession().then(value => {
      if (active) { setSession(value); setRestoring(false); }
    });
    return () => { active = false; };
  }, [router]);
  const clearSession = useCallback(() => { rememberLogin(false); setGoogleOutcome(null); setSession(null); queryClient.clear(); }, [queryClient]);
  async function logout() {
    if (logoutPending.current) return;
    logoutPending.current = true;
    setLoggingOut(true);
    try {
      await authMutation("/auth/logout");
      setLogoutNotice("Đã đăng xuất và kết thúc phiên đăng nhập hiện tại.");
    } catch {
      setLogoutNotice("Đã xóa phiên đăng nhập trên trình duyệt; chưa xác nhận được việc đăng xuất trên máy chủ.");
    } finally {
      clearSession();
      router.replace("/login");
      logoutPending.current = false;
      setLoggingOut(false);
    }
  }
  return <Context.Provider value={{ session, setSession, clearSession, logout, loggingOut, logoutNotice, dismissLogoutNotice, googleOutcome, dismissGoogleOutcome }}>{restoring ? <p role="status">Đang kiểm tra phiên đăng nhập…</p> : returnFailed ? <main><p role="alert">Không thể xác minh phiên kết nối Google cho tài khoản ban đầu. Vui lòng đăng nhập lại.</p><a href="/login">Đăng nhập</a></main> : children}</Context.Provider>;
}

export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error("SessionProvider is required");
  return value;
}
