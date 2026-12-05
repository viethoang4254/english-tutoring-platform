import Image from "next/image";
import styles from "./landing.module.css";

const participants = [
  { label: "Gia sư", portrait: "classroom-tutor.svg" },
  { label: "Học viên", portrait: "classroom-student.svg" },
];

export function ClassroomPreview() {
  return (
    <div className={styles.heroArt} aria-hidden="true">
      <div className={styles.meetingTitle}>
        <span>Lớp tiếng Anh</span>
        <span className={styles.meetingStatus}>Trực tuyến</span>
      </div>
      <div className={styles.meetingParticipants}>
        {participants.map(({ label, portrait }) => (
          <div className={styles.meetingParticipant} key={portrait}>
            <Image src={`/illustrations/${portrait}`} width={288} height={246} alt="" unoptimized />
            <span>{label}</span>
          </div>
        ))}
      </div>
      <div className={styles.meetingControls}>
        <span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="3" width="6" height="12" rx="3" />
            <path d="M6 11v1a6 6 0 0 0 12 0v-1m-6 7v3m-3 0h6" />
          </svg>
        </span>
        <span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
            <rect x="3" y="6" width="12" height="12" rx="2" />
            <path d="m15 10 6-3v10l-6-3" />
          </svg>
        </span>
        <span className={styles.meetingHangup}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 15v-3c4.8-4 13.2-4 18 0v3l-5 1-1-3a12 12 0 0 0-6 0l-1 3-5-1Z" />
          </svg>
        </span>
      </div>
    </div>
  );
}
