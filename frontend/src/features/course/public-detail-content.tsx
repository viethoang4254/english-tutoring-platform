import { useState } from "react";
import { Icon } from "../../components/site-shell";
import { apiUrl } from "../../lib/api";
import { outlineFields, type Stage } from "./course-outline";
import { CourseRegistration } from "./course-registration";
import { courseDate, courseTimeZoneLabel, tuitionLabel, type PublicCourseDetail } from "./public-courses";
import cards from "./discovery.module.css";
import styles from "./public-detail.module.css";

const sections = [["tong-quan", "Tổng quan"], ["lo-trinh", "Lộ trình"], ["chi-tiet", "Chi tiết"], ["dang-ky", "Đăng ký"]] as const;
type Rule = PublicCourseDetail["rules"][number];

function weekday(rule: Rule) {
  return rule.dayOfWeek === 7 ? "Chủ nhật" : `Thứ ${rule.dayOfWeek + 1}`;
}
function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function PublicDetailContent({detail, section}: {detail: PublicCourseDetail; section: string}) {
  const {course, outline, rules} = detail;
  const [coverFailed,setCoverFailed] = useState(false);
  const showImage = course.hasCover && !coverFailed;
  const introduction = outline?.introduction.trim();
  const stages = outline?.stages ?? [];
  const days = [...new Set(rules.map(weekday))].join(", ");
  return <div className={styles.layout}>
    <div className={styles.content}>
      <header>
        <span className={styles.category}>{course.category.name}</span>
        <h1 className={styles.title}>{course.name}</h1>
        <p className={styles.byline}><Icon kind="person" />{course.teacher.fullName}<span>·</span>{course.sessionCount} buổi học</p>
      </header>
      <nav className={styles.nav} aria-label="Nội dung khóa học">
        {sections.map(([id,label])=><a key={id} href={`#${id}`} aria-current={section===id?"location":undefined}>{label}</a>)}
      </nav>
      <section className={styles.section} id="tong-quan">
        <h2>Tổng quan</h2>
        <p>{introduction || course.description}</p>
        {introduction && course.description.trim() !== introduction && <p>{course.description}</p>}
        {outline && <div className={styles.goals}>
          {(["objectives","requirements","outcomes","audience"] as const).map(field=>outline[field]?.trim() &&
            <div key={field}><h3>{outlineFields[field]}</h3><p>{outline[field]}</p></div>)}
        </div>}
      </section>
      <section className={styles.section} id="lo-trinh" aria-labelledby="roadmap-heading">
        <h2 id="roadmap-heading">Lộ trình khóa học</h2>
        <CourseRoadmap stages={stages}/>
      </section>
      <section className={styles.section} id="chi-tiet">
        <h2>Chi tiết lớp học</h2>
        <dl className={styles.facts}>
          <div><dt>Gia sư</dt><dd>{course.teacher.fullName}</dd></div>
          <div><dt>Ngày bắt đầu dự kiến</dt><dd>{courseDate(course.plannedStartDate)}</dd></div>
          <div><dt>Số buổi dự kiến</dt><dd>{course.sessionCount}</dd></div>
          <div><dt>Hình thức</dt><dd>Trực tuyến qua Google Meet</dd></div>
        </dl>
        <h3>Lịch học hằng tuần</h3>
        {rules.length ? <><p className={styles.meta}>{courseTimeZoneLabel(course.timezone)}</p><ul className={styles.schedule}>
          {rules.map(rule=><li key={rule.id}><strong>{weekday(rule)} · {rule.startTime}–{rule.endTime}</strong>
            <span>{minutes(rule.endTime)-minutes(rule.startTime)} phút/buổi</span></li>)}
        </ul></> : <p>Chưa có lịch học hằng tuần.</p>}
      </section>
      <section className={styles.section} id="dang-ky">
        <h2>Đăng ký</h2>
        <p>Học phí áp dụng cho cả khóa. Đăng nhập bằng tài khoản học viên để xem thông tin ghi danh và hướng dẫn thanh toán cho gia sư.</p>
        <p>Bạn có thể tham gia lớp sau khi thanh toán được xác nhận và ghi danh có hiệu lực.</p>
        <a href="#hoc-phi">Xem học phí và đăng ký ↑</a>
      </section>
    </div>
    <aside className={styles.sidebar} id="hoc-phi" aria-label="Học phí và đăng ký">
      {showImage ? <img className={cards.coverImage} onError={()=>setCoverFailed(true)} src={apiUrl(`/public/courses/${course.id}/cover`)} alt={`Ảnh bìa: ${course.name}`}/> :
        <div className={`${cards.courseCover} ${styles.cover}`} aria-hidden="true"><Icon kind="book"/><span>{course.category.name}</span><strong>{course.name}</strong></div>}
      <div className={styles.summary}>
        {showImage && <><span className={styles.category}>{course.category.name}</span><h2 className={styles.title}>{course.name}</h2></>}
        <span className={styles.meta}>Học phí cả khóa</span>
        <strong className={styles.tuition}>{tuitionLabel(course.tuition.amount,true)}</strong>
        <CourseRegistration courseId={course.id} enrollmentOpen={course.enrollmentOpen} compact/>
        <dl className={styles.facts}>
          <div><dt>Gia sư</dt><dd>{course.teacher.fullName}</dd></div>
          <div><dt>Bắt đầu dự kiến</dt><dd>{courseDate(course.plannedStartDate)}</dd></div>
          <div><dt>Thời lượng</dt><dd>{course.sessionCount} buổi</dd></div>
          {days && <div><dt>Lịch học</dt><dd>{days}</dd></div>}
        </dl>
      </div>
    </aside>
  </div>;
}

export function CourseRoadmap({stages}: {stages: Stage[]}) {
  return stages.length ? stages.map((stage,i)=><div className={styles.stageGroup} key={i}>
    <h3>{stage.title}</h3>
    {stage.topics.length === 0 && <p className={styles.meta}>Chưa có chủ đề cho giai đoạn này.</p>}
    {stage.topics.map((topic,j)=><details className={styles.lesson} key={j}>
      <summary>{topic.title}</summary><p>{topic.description || "Chưa có mô tả cho chủ đề này."}</p>
    </details>)}
  </div>) : <p className={styles.meta}>Chưa có đề cương công khai.</p>;
}
