import { authorized } from "../auth/browser-api";

export type ReviewPayment = {
  id: string;
  enrollmentId: string;
  status: "PENDING" | "EXPIRED";
  expiresAt: string;
  finalAmount: string;
  currency: string;
  transferReference: string;
  bankName: string;
  maskedAccount: string;
};

type Payment = Omit<ReviewPayment, "status" | "maskedAccount" | "bankName"> & {
  status: string;
  bankName: string | null;
  bankBin: string | null;
  accountNumber: string | null;
};
type Page<T> = { items: T[]; page: number; size: number; hasNext: boolean };

async function readPage<T>(token: string, path: string, page: number) {
  const data = await authorized<Page<T>>(token, `${path}?page=${page}&size=100`);
  if (!data || data.page !== page || data.size !== 100 || !Array.isArray(data.items)
      || typeof data.hasNext !== "boolean" || (data.hasNext && !data.items.length)) {
    throw new Error("Invalid page");
  }
  return data;
}

export async function readRosterPayments(
  token: string, courseId: string,
  rows: readonly { enrollmentId: string; paymentStatus: string | null }[],
): Promise<{ payments: Record<string, ReviewPayment>; firstStart: string | null }> {
  const root = `/teacher/courses/${encodeURIComponent(courseId)}`;
  const pending = new Map(rows.map(row => [row.enrollmentId, row.paymentStatus]));
  const payments: Record<string, ReviewPayment> = {};
  for (let page = 0; pending.size; page++) {
    const data = await readPage<Payment>(token, root + "/payments", page);
    for (const payment of data.items) {
      const { id, enrollmentId, status, bankBin, accountNumber, transferReference, finalAmount, currency, expiresAt } = payment;
      const expected = pending.get(enrollmentId);
      // The queue is newest first. Never fall back to an older attempt after a mismatch.
      if (!pending.delete(enrollmentId) || status !== expected || (status !== "PENDING" && status !== "EXPIRED")) continue;
      if (!bankBin || !/^\d{6}$/.test(bankBin) || !accountNumber || !/^\d{6,19}$/.test(accountNumber)) continue;
      if (!/^[1-9]\d*$/.test(id) || currency !== "VND" || typeof finalAmount !== "string"
          || !/^\d+(?:\.\d+)?$/.test(finalAmount) || !transferReference?.trim() || !Number.isFinite(Date.parse(expiresAt))) {
        throw new Error("Invalid payment");
      }
      payments[enrollmentId] = {
        id, enrollmentId, status, expiresAt, finalAmount, currency, transferReference,
        bankName: payment.bankName || bankBin, maskedAccount: "****" + accountNumber.slice(-4),
      };
    }
    if (!data.hasNext) break;
  }

  let firstStart: string | null = null;
  if (Object.keys(payments).length) {
    for (let page = 0; ; page++) {
      const data = await readPage<{ courseId: string; scheduledStartAt: string }>(token, root + "/sessions", page);
      for (const session of data.items) {
        const time = Date.parse(session.scheduledStartAt);
        if (session.courseId !== courseId || !Number.isFinite(time)) throw new Error("Invalid session");
        if (firstStart === null || time < Date.parse(firstStart)) firstStart = session.scheduledStartAt;
      }
      if (!data.hasNext) break;
    }
  }
  return { payments, firstStart };
}
