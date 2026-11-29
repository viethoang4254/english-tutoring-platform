import { checkoutReturnPath } from "../enrollment/checkout-path";

export function studentLoginReturn(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/^\/student\/enrollments(?:\?(?:id=[1-9]\d*|status=(?:PENDING|ACTIVE|COMPLETED|CANCELLED)))?$/.test(value)) return value;
  return checkoutReturnPath(value);
}

export function teacherLoginReturn(value: unknown): string | null {
  return typeof value === "string" && /^\/teacher\/(?:courses(?:\/[1-9]\d*)?|calendar|settings|payment-accounts)$/.test(value) ? value : null;
}
