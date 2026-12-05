package com.englishlearning.features.enrollment.repository;

import com.englishlearning.common.api.ApiId;
import com.englishlearning.features.enrollment.dto.EnrollmentDto;
import com.englishlearning.features.enrollment.dto.StudentCalendarSessionDto;
import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Repository;

@Repository
public class EnrollmentRepository {
    private final EntityManager em;
    public EnrollmentRepository(EntityManager em) { this.em = em; }
    public record Course(long teacherId, String status, BigDecimal tuition, int capacity) {}
    public record RosterRow(ApiId enrollmentId, ApiId studentId, String studentDisplayName, String studentEmail,
                            String status, Instant enrolledAt, String paymentStatus, boolean attendanceEligible) {}
    public static final String FIRST_START = "SELECT min(scheduled_start_at) FROM public.sessions WHERE course_id=";
    public static final String OCCUPIED = "SELECT count(*) FROM public.enrollments WHERE course_id=";
    public static final String OCCUPIES_SEAT = " AND (status='ACTIVE' OR (status='PENDING' AND seat_reserved_until>:now))";
    private static final String PAID_ENROLLMENT = """
            e.student_id=:student AND e.status='ACTIVE' AND c.status='PUBLISHED'
            AND EXISTS (SELECT 1 FROM public.payments p WHERE p.enrollment_id=e.id AND p.status='CONFIRMED')
            """;
    public List<StudentCalendarSessionDto> calendar(long student, Instant from, Instant to, int page, int size) {
        List<?> rows = em.createNativeQuery("""
            SELECT s.id,c.id,c.name,u.full_name,s.session_number,s.title,
                   s.scheduled_start_at,s.scheduled_end_at,c.timezone,s.status,
                   EXISTS (SELECT 1 FROM public.session_schedule_changes h WHERE h.session_id=s.id)
            FROM public.sessions s JOIN public.courses c ON c.id=s.course_id
            JOIN public.users u ON u.id=c.teacher_id
            WHERE s.scheduled_start_at<:to AND s.scheduled_end_at>:from
              AND EXISTS (SELECT 1 FROM public.enrollments e
                  WHERE e.course_id=c.id AND
            """ + PAID_ENROLLMENT + ") ORDER BY s.scheduled_start_at,s.id").setParameter("student",student).setParameter("from",from).setParameter("to",to)
                .setFirstResult(page*size).setMaxResults(size+1).getResultList();
        return rows.stream().map(value -> {
            Object[] r=(Object[])value;
            return new StudentCalendarSessionDto(new ApiId(((Number)r[0]).longValue()),new ApiId(((Number)r[1]).longValue()),
                    (String)r[2],(String)r[3],((Number)r[4]).intValue(),(String)r[5],instant(r[6]),instant(r[7]),
                    (String)r[8],(String)r[9],(Boolean)r[10]);
        }).toList();
    }
    public Optional<Course> course(long id, boolean lock) {
        var rows = em.createNativeQuery("SELECT teacher_id,status,tuition,max_students FROM public.courses WHERE id=:id" + (lock ? " FOR UPDATE" : ""))
                .setParameter("id", id).getResultList();
        if (rows.isEmpty()) return Optional.empty();
        Object[] r = (Object[]) rows.get(0);
        return Optional.of(new Course(((Number)r[0]).longValue(), (String)r[1], (BigDecimal)r[2], ((Number)r[3]).intValue()));
    }
    public Instant firstStart(long course) {
        return instant(em.createNativeQuery(FIRST_START+":course")
                .setParameter("course", course).getSingleResult());
    }
    public long occupied(long course, Instant now) {
        return ((Number)em.createNativeQuery(OCCUPIED+":course"+OCCUPIES_SEAT)
                .setParameter("course",course).setParameter("now",now).getSingleResult()).longValue();
    }
    private static final String SELECT = "SELECT e.id,e.course_id,c.name,e.status,e.enrolled_at,e.seat_reserved_until,e.cancelled_at,e.cancellation_reason,e.created_at,e.updated_at FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id WHERE e.student_id=:actor";
    public Optional<EnrollmentDto> own(long actor,long id,Instant now) {
        var rows=em.createNativeQuery(SELECT+" AND e.id=:id").setParameter("actor",actor).setParameter("id",id).getResultList();
        return rows.isEmpty()?Optional.empty():Optional.of(dto(rows.get(0),now));
    }
    public Optional<Long> paidCourseId(long student, long enrollment) {
        return paidCourseId(student, enrollment, false);
    }
    public Optional<Long> lockPaidCourseId(long student, long enrollment) {
        return paidCourseId(student, enrollment, true);
    }
    private Optional<Long> paidCourseId(long student, long enrollment, boolean lock) {
        var rows = em.createNativeQuery("""
            SELECT c.id FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id
            JOIN public.users u ON u.id=e.student_id
            WHERE e.id=:enrollment AND u.role='STUDENT' AND u.locked=FALSE AND
            """ + PAID_ENROLLMENT + (lock ? " FOR UPDATE OF e FOR SHARE OF c,u" : ""), Long.class)
                .setParameter("enrollment", enrollment).setParameter("student", student).getResultList();
        return rows.stream().findFirst().map(value -> ((Number)value).longValue());
    }
    public Optional<String> sessionMeeting(long student,long session) {
        List<?> rows=em.createNativeQuery("""
            SELECT c.meet_url FROM public.sessions s JOIN public.courses c ON c.id=s.course_id
            JOIN public.enrollments e ON e.course_id=c.id
            WHERE s.id=:session AND s.status='SCHEDULED' AND c.meet_url IS NOT NULL AND
            """ + PAID_ENROLLMENT).setParameter("session",session).setParameter("student",student).getResultList();
        return rows.stream().findFirst().map(String.class::cast);
    }
    public Optional<String> accessibleMeetUrl(long student,long enrollment) {
        List<?> rows=em.createNativeQuery("""
            SELECT c.meet_url FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id
            WHERE e.id=:enrollment AND c.meet_url IS NOT NULL AND
            """ + PAID_ENROLLMENT).setParameter("student",student).setParameter("enrollment",enrollment).getResultList();
        return rows.stream().findFirst().map(String.class::cast);
    }
    public Optional<EnrollmentDto> readForCourse(long actor,long course,Instant now) {
        var rows=em.createNativeQuery(SELECT+" AND e.course_id=:course").setParameter("actor",actor).setParameter("course",course).getResultList();
        return rows.isEmpty()?Optional.empty():Optional.of(dto(rows.get(0),now));
    }
    public Optional<EnrollmentDto> forCourse(long actor,long course,Instant now) {
        var rows=em.createNativeQuery(SELECT+" AND e.course_id=:course FOR UPDATE OF e").setParameter("actor",actor).setParameter("course",course).getResultList();
        return rows.isEmpty()?Optional.empty():Optional.of(dto(rows.get(0),now));
    }
    public List<EnrollmentDto> list(long actor,int page,int size,String status,Instant now) {
        var q=em.createNativeQuery(SELECT+(status==null?"":" AND e.status=:status")+" ORDER BY e.id DESC").setParameter("actor",actor);
        if(status!=null) q.setParameter("status",status);
        return ((List<?>)q.setFirstResult(Math.multiplyExact(page,size)).setMaxResults(size+1).getResultList()).stream().map(r->dto(r,now)).toList();
    }
    public List<RosterRow> roster(long actor,long course,int page,int size,String status) {
        var q=em.createNativeQuery("""
            SELECT e.id,e.student_id,u.full_name,u.email,e.status,e.enrolled_at,p.status,
                   (u.role='STUDENT' AND NOT u.locked AND e.status='ACTIVE'
                    AND c.status='PUBLISHED' AND COALESCE(p.status='CONFIRMED',false))
            FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id
            JOIN public.users u ON u.id=e.student_id
            LEFT JOIN LATERAL (SELECT status FROM public.payments WHERE enrollment_id=e.id
                ORDER BY (status='CONFIRMED') DESC,id DESC LIMIT 1) p ON true
            WHERE c.teacher_id=:actor AND c.id=:course
            """+(status==null?"":" AND e.status=:status")+" ORDER BY e.id DESC")
                .setParameter("actor",actor).setParameter("course",course);
        if(status!=null) q.setParameter("status",status);
        return ((List<?>)q.setFirstResult(Math.multiplyExact(page,size)).setMaxResults(size+1).getResultList())
                .stream().map(value -> {
                    Object[] row = (Object[]) value;
                    return new RosterRow(new ApiId(((Number) row[0]).longValue()),
                            new ApiId(((Number) row[1]).longValue()), (String) row[2], (String) row[3],
                            (String) row[4], instant(row[5]), (String) row[6], (Boolean) row[7]);
                }).toList();
    }

    public long create(long actor,long course,Instant deadline,Instant now) {
        return ((Number)em.createNativeQuery("INSERT INTO public.enrollments(student_id,course_id,status,seat_reserved_until,created_at,updated_at) VALUES (:actor,:course,'PENDING',:deadline,:now,:now) RETURNING id")
                .setParameter("actor",actor).setParameter("course",course).setParameter("deadline",deadline).setParameter("now",now).getSingleResult()).longValue();
    }
    public void renew(long actor,long id,Instant deadline,Instant now) {
        int count=em.createNativeQuery("UPDATE public.enrollments SET seat_reserved_until=:deadline,updated_at=:now WHERE id=:id AND student_id=:actor AND status='PENDING'")
                .setParameter("actor",actor).setParameter("id",id).setParameter("deadline",deadline).setParameter("now",now).executeUpdate();
        if(count!=1) throw new IllegalStateException("Locked enrollment update failed.");
    }
    public void cancel(long actor,long id,Instant now) {
        int count=em.createNativeQuery("UPDATE public.enrollments SET status='CANCELLED',seat_reserved_until=NULL,cancelled_at=:now,updated_at=:now WHERE id=:id AND student_id=:actor AND status='PENDING'")
                .setParameter("actor",actor).setParameter("id",id).setParameter("now",now).executeUpdate();
        if(count!=1) throw new IllegalStateException("Locked enrollment cancellation failed.");
    }
    public void expirePayments(long enrollment,Instant now) {
        em.createNativeQuery("UPDATE public.payments SET status='EXPIRED',updated_at=:now WHERE enrollment_id=:id AND status='PENDING' AND expires_at<=:now")
            .setParameter("id",enrollment).setParameter("now",now).executeUpdate();
    }
    public boolean pendingPayment(long enrollment) {
        return (Boolean)em.createNativeQuery("SELECT EXISTS(SELECT 1 FROM public.payments WHERE enrollment_id=:id AND status='PENDING')").setParameter("id",enrollment).getSingleResult();
    }
    private EnrollmentDto dto(Object value,Instant now) {
        Object[] r=(Object[])value; Instant deadline=instant(r[5]);String status=(String)r[3];
        return new EnrollmentDto(new ApiId(((Number)r[0]).longValue()),new ApiId(((Number)r[1]).longValue()),(String)r[2],status,instant(r[4]),deadline,
                status.equals("PENDING")&&(deadline==null||!deadline.isAfter(now)),instant(r[6]),(String)r[7],instant(r[8]),instant(r[9]));
    }
    private static Instant instant(Object value) {
        if(value==null)return null;
        if(value instanceof Instant i)return i;
        if(value instanceof OffsetDateTime d)return d.toInstant();
        return ((java.sql.Timestamp)value).toInstant();
    }
}
