"use client";

import {useEffect, useId, useRef, type ReactNode} from "react";
import {Icon} from "../../components/site-shell";
import styles from "./admin-review.module.css";

const filters = [["PENDING", "Chờ duyệt"], ["APPROVED", "Đã duyệt"], ["REJECTED", "Đã từ chối"]] as const;
type ReviewStatus = typeof filters[number][0];

export function ReviewFilters({label, status, onChange, busy}: {
  label: string; status: ReviewStatus; onChange: (status: ReviewStatus) => void; busy?: boolean;
}) {
  return <nav className={styles.filters} aria-label={label}>
    {filters.map(([value, text]) => <button key={value} type="button" aria-pressed={status === value}
      disabled={busy} onClick={() => onChange(value)}>{text}</button>)}
  </nav>;
}

export function ReviewStatusBadge({status, children}: {status: string; children: ReactNode}) {
  return <span className={styles.badge} data-status={status}>{children}</span>;
}

export function ReviewPagination({page, hasNext, onChange, busy}: {
  page: number; hasNext: boolean; onChange: (page: number) => void; busy?: boolean;
}) {
  return <nav className={styles.pagination} aria-label="Phân trang hồ sơ">
    <span>Trang {page + 1}</span>
    <div>
      <button type="button" disabled={busy || page === 0} onClick={() => onChange(page - 1)}>Trang trước</button>
      <button type="button" disabled={busy || !hasNext} onClick={() => onChange(page + 1)}>Trang sau</button>
    </div>
  </nav>;
}

export function ReviewDialog({title, heading, note, avatar, children, footer, onClose, busy, status, returnFocus}: {
  title: string; heading?: string; note?: string; avatar?: boolean; children: ReactNode; footer?: ReactNode;
  onClose: () => void; busy?: boolean; status?: ReactNode;
  returnFocus?: HTMLElement | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [returnFocus]);
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId}
    onCancel={event => {event.preventDefault(); if (!busy) onClose();}}>
    <header className={styles.dialogHead}>
      {avatar && <span className={styles.avatar} aria-hidden="true"><Icon kind="person"/></span>}
      <div className={styles.dialogIdentity}>
        {heading && <p id={titleId} className={styles.eyebrow}>{title}</p>}
        <h2 id={heading ? undefined : titleId}>{heading ?? title}</h2>
        {(note || status) && <div className={styles.dialogMeta}>{note && <span>{note}</span>}{status}</div>}
      </div>
      <button type="button" className={styles.close} disabled={busy} onClick={onClose} aria-label="Đóng chi tiết">
        <span aria-hidden="true">×</span>
      </button>
    </header>
    <div className={styles.dialogBody}>{children}</div>
    {footer && <footer className={styles.dialogFooter}>{footer}</footer>}
  </dialog>;
}

export function ReviewSection({title, children, wide}: {title: string; children: ReactNode; wide?: boolean}) {
  const id = useId();
  return <section className={styles.detailSection} data-wide={wide || undefined} aria-labelledby={id}>
    <h3 id={id}>{title}</h3>
    {children}
  </section>;
}

export function ReviewFields({fields}: {fields: ReadonlyArray<readonly [string, ReactNode]>}) {
  return <dl className={styles.fields}>
    {fields.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}

const reviewDate = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  hourCycle: "h23", timeZone: "Asia/Ho_Chi_Minh",
});

export function formatReviewDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Không xác định" : reviewDate.format(date);
}
