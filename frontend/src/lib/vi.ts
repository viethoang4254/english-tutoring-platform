export const roleLabels = { STUDENT: "học viên", TEACHER: "gia sư", ADMIN: "quản trị viên" } as const;
export const statusLabels = { PENDING: "Chờ xét duyệt", APPROVED: "Đã phê duyệt", REJECTED: "Bị từ chối" } as const;

export const vietnamTimeZone = "Asia/Ho_Chi_Minh";
export const vietnamDateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: vietnamTimeZone, day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatVietnamDateTime(instant: string): string {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) return "Không xác định";
  const parts = Object.fromEntries(vietnamDateTime.formatToParts(date).map(({type, value}) => [type, value]));
  return `${parts.day}/${parts.month}/${parts.year} · ${parts.hour}:${parts.minute}`;
}

// Display in the browser's timezone; keep the API timestamp unchanged.
export function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Không xác định" : date.toLocaleString("vi-VN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
  });
}
