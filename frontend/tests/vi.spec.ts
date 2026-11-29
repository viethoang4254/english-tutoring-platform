import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatVietnamDateTime, roleLabels, statusLabels } from "../src/lib/vi.ts";

test("payment and reservation timestamps share the Vietnamese date and 24-hour clock across midnight", () => {
  assert.equal(formatVietnamDateTime("2026-12-31T17:05:00Z"), "01/01/2027 · 00:05");
  assert.equal(formatVietnamDateTime("2026-02-04T21:07:00+07:00"), "04/02/2026 · 21:07");
  assert.equal(formatVietnamDateTime("invalid"), "Không xác định");
});

test("Vietnamese role and status labels do not change API enums", () => {
  assert.deepEqual(Object.keys(roleLabels), ["STUDENT", "TEACHER", "ADMIN"]);
  assert.deepEqual(Object.values(statusLabels), ["Chờ xét duyệt", "Đã phê duyệt", "Bị từ chối"]);
});

test("dates use Vietnamese formatting in the runtime timezone with a safe invalid fallback", () => {
  const value = "2026-10-13T12:34:56Z";
  assert.equal(formatDate(value), new Date(value).toLocaleString("vi-VN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
  }));
  assert.equal(formatDate("invalid"), "Không xác định");
});
