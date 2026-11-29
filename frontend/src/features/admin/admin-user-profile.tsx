"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiRequestError } from "../../lib/api";
import { formatDate } from "../../lib/vi";
import { authorized, safeMessage, type Account, type Session } from "../auth/browser-api";
import { useSession } from "../auth/session-provider";
import { adminMutation } from "./admin-api";
import { UserDialog } from "./create-user";
import styles from "./admin-users.module.css";

export type AdminUser = Account & { fullName: string; email: string; locked: boolean };
type Detail = AdminUser & {
  username: string | null;
  phone: string | null;
  pendingEmail: string | null;
  address: string | null;
  dateOfBirth: string | null;
  createdAt: string;
  updatedAt: string;
  teacherProfile?: { specialization: string; teachingExperience: string; introduction: string } | null;
};

const roles = { STUDENT: "Học viên", TEACHER: "Gia sư", ADMIN: "Quản trị viên" };
type ProfileChanges = { fullName?: string; email?: string; phone?: string };
function profileError(error: unknown) {
  if (error instanceof ApiRequestError && error.code === "EMAIL_ALREADY_IN_USE") return "Địa chỉ email này đang được dùng cho tài khoản khác.";
  return error instanceof ApiRequestError && error.status === 404
    ? "Không tìm thấy tài khoản này. Hãy kiểm tra lại danh sách người dùng."
    : safeMessage(error);
}
function Field({ label, value }: { label: string; value: string | null | undefined }) {
  if (value === undefined) return null;
  return <div><dt>{label}</dt><dd>{value || "Chưa cung cấp"}</dd></div>;
}

export function AdminUserProfile({ session, id, initialEdit, close, onSaved }: {
  session: Session; id: string; initialEdit: boolean; close: () => void; onSaved: () => void;
}) {
  const { clearSession } = useSession();
  const [user, setUser] = useState<Detail>();
  const [edit, setEdit] = useState(initialEdit);
  const [readAttempt, setReadAttempt] = useState(0);
  const [readError, setReadError] = useState("");
  const [editError, setEditError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [needsRead, setNeedsRead] = useState(false);
  const pending = useRef(false);
  const path = `/admin/users/${id}`;
  const canEdit = !!user && user.role !== "ADMIN" && user.id !== session.account.id;
  const editing = edit && canEdit;
  useEffect(() => {
    let current = true;
    authorized<Detail>(session.accessToken, path).then(data => {
      if (!data || data.id !== id || !Object.hasOwn(roles, data.role)) throw new Error("Invalid user details");
      if (current) setUser(data);
    }).catch(error => {
      if (!current) return;
      setReadError(profileError(error));
      if (error instanceof ApiRequestError && error.status === 401) clearSession();
    });
    return () => { current = false; };
  }, [session.accessToken, path, id, readAttempt, clearSession]);

  function reload() {
    setUser(undefined);
    setReadError("");
    setReadAttempt(value => value + 1);
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !canEdit || pending.current || needsRead) return;
    const form = event.currentTarget;
    const input = form.elements.namedItem("fullName") as HTMLInputElement;
    const emailInput = form.elements.namedItem("email") as HTMLInputElement;
    const phoneInput = form.elements.namedItem("phone") as HTMLInputElement;
    const name = input.value.trim();
    const email = emailInput.value.trim().toLowerCase();
    const phone = phoneInput.value.trim();
    const changes: ProfileChanges = {};
    if (name !== user.fullName) changes.fullName = name;
    if (email !== user.email) changes.email = email;
    if (phone !== (user.phone ?? "")) changes.phone = phone;
    if (changes.fullName !== undefined && (!name || input.value.length > 200 || /\p{Cc}/u.test(input.value))) {
      setEditError("Nhập họ và tên từ 1 đến 200 ký tự, không chứa ký tự điều khiển.");
      input.focus();
      return;
    }
    if (changes.email !== undefined && (!emailInput.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      setEditError("Vui lòng nhập địa chỉ email hợp lệ."); emailInput.focus(); return;
    }
    if (changes.phone !== undefined && !/^(?:0|\+84)[35789][0-9]{8}$/.test(phone)) {
      setEditError("Số điện thoại không hợp lệ. Ví dụ: 0912345678 hoặc +84912345678."); phoneInput.focus(); return;
    }
    if (!Object.keys(changes).length) { setEdit(false); setEditError(""); return; }
    void update(changes);
  }
  async function update(changes: ProfileChanges) {
    if (!canEdit || pending.current || needsRead) return;
    pending.current = true;
    setSaving(true); setEditError(""); setNotice("");
    try {
      const saved = await adminMutation<Detail>(session.accessToken, path + "/profile", changes, "PATCH");
      if (saved?.id !== id || (changes.fullName !== undefined && saved.fullName !== changes.fullName)
          || (changes.phone !== undefined && saved.phone !== changes.phone.replace(/^0/, "+84"))
          || (changes.email !== undefined && saved.pendingEmail !== changes.email)) throw new Error("Unconfirmed profile update");
      setNotice(changes.email ? "Đã ghi nhận yêu cầu đổi email. Địa chỉ mới đang chờ xác minh." : "Đã cập nhật người dùng.");
      setEdit(false);
      onSaved();
      reload();
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "VERIFICATION_DELIVERY_UNAVAILABLE") {
        setEdit(false);
        setEditError("Yêu cầu đổi email đã được ghi nhận nhưng chưa gửi được mã. Bạn có thể gửi lại mã cho địa chỉ đang chờ xác minh.");
        onSaved(); reload();
        return;
      }
      setEditError(profileError(error));
      if (!(error instanceof ApiRequestError) || error.status >= 500 || error.code === "INVALID_RESPONSE") setNeedsRead(true);
      if (error instanceof ApiRequestError && error.status === 401) clearSession();
    } finally {
      pending.current = false; setSaving(false);
    }
  }
  return <UserDialog title={editing ? "Chỉnh sửa người dùng" : "Chi tiết người dùng"} close={close} busy={saving}>
    {notice && <p role="status" className={styles.profileNotice}>{notice}</p>}
    {readError ? <div><p role="alert">{readError}</p><button type="button" onClick={reload}>Thử lại</button></div>
      : !user ? <p role="status">Đang tải thông tin người dùng…</p>
      : editing ? <form className={styles.profileForm} noValidate onSubmit={save} onInput={() => setEditError("")}>
          <fieldset disabled={saving || needsRead}>
            <label>Họ và tên<input name="fullName" autoFocus required maxLength={200} defaultValue={user.fullName}
              aria-describedby={editError ? "profile-edit-error" : undefined}/></label>
            <label>Email<input name="email" type="email" required maxLength={254} defaultValue={user.email} autoComplete="off"
              aria-describedby="profile-email-help"/></label>
            <p id="profile-email-help" className={styles.profileHint}>{user.pendingEmail
              ? `Email chờ xác minh: ${user.pendingEmail}. ` : ""}Email đăng nhập chỉ thay đổi sau khi chủ tài khoản xác minh địa chỉ mới.</p>
            <label>Số điện thoại<input name="phone" type="tel" defaultValue={user.phone ?? ""} autoComplete="off"
              aria-describedby={editError ? "profile-edit-error" : undefined}/></label>
          </fieldset>
          {editError && <p id="profile-edit-error" role="alert">{editError}</p>}
          <div className={styles.profileActions}>
            {needsRead ? <button type="button" className={styles.primary} onClick={() => {
              setNeedsRead(false); setEditError(""); setEdit(false); reload();
            }}>Tải lại hồ sơ</button> : <button type="submit" className={styles.primary} disabled={saving}>{saving ? "Đang lưu…" : "Lưu thay đổi"}</button>}
            <button type="button" disabled={saving} onClick={() => {
              setEdit(false); setEditError("");
              if (needsRead) { setNeedsRead(false); reload(); }
            }}>Hủy</button>
          </div>
        </form>
      : <section aria-label="Chi tiết người dùng">
          <div className={styles.profileHeader}><h3>{user.fullName}</h3><span className={styles.badge}>Vai trò · {roles[user.role]}</span></div>
          <dl className={styles.profileFields}>
            <Field label="Email" value={user.email}/>
            {user.pendingEmail && <Field label="Email chờ xác minh" value={user.pendingEmail}/>}
            <Field label="Số điện thoại" value={user.phone}/>
            <Field label="Trạng thái tài khoản" value={user.locked ? "Đã khóa" : "Hoạt động"}/>
            <Field label="Xác minh email" value={user.emailVerified ? "Email đã xác minh" : "Email chưa xác minh"}/>
            <Field label="Tên người dùng" value={user.username}/>
            <Field label="Ngày đăng ký" value={user.createdAt && formatDate(user.createdAt)}/>
            <Field label="Ngày sinh" value={user.dateOfBirth && user.dateOfBirth.split("-").reverse().join("/")}/>
            <Field label="Địa chỉ" value={user.address}/>
            <Field label="Mã người dùng" value={user.id}/>
            <Field label="Cập nhật lần cuối" value={user.updatedAt && formatDate(user.updatedAt)}/>
          </dl>
          {user.createdAt === undefined && <p>Máy chủ hiện chỉ cung cấp thông tin tài khoản cơ bản.</p>}
          {user.teacherProfile && <><h3 className={styles.teachingHeading}>Hồ sơ giảng dạy</h3><dl className={styles.profileFields}>
            <Field label="Chuyên môn" value={user.teacherProfile.specialization}/>
            <Field label="Kinh nghiệm giảng dạy" value={user.teacherProfile.teachingExperience}/>
            <Field label="Giới thiệu" value={user.teacherProfile.introduction}/>
          </dl></>}
          {editError && <p role="alert">{editError}</p>}
          <div className={styles.profileActions}>
            {needsRead ? <button type="button" onClick={() => {setNeedsRead(false); setEditError(""); reload();}}>Tải lại hồ sơ</button>
              : canEdit && <>
                <button type="button" className={styles.primary} disabled={saving} onClick={() => { setNotice(""); setEditError(""); setEdit(true); }}>Chỉnh sửa</button>
                {user.pendingEmail && <button type="button" disabled={saving} onClick={() => void update({email:user.pendingEmail!})}>{saving ? "Đang gửi…" : "Gửi lại mã xác minh"}</button>}
              </>}
            <button type="button" disabled={saving} onClick={close}>Đóng chi tiết</button>
          </div>
        </section>}
    {!user && <button type="button" onClick={close}>Đóng chi tiết</button>}
  </UserDialog>;
}
