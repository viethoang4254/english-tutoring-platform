package com.englishlearning.features.googlecalendar;

import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** A live acceptance run must fail closed if its approved organizer, lesson or guest changes. */
@Component
@Profile("calendar-recipient-review")
public final class LessonDeliveryReview {
    public final long teacherId, courseId, sessionId, studentId;
    private final String organizer, recipient;

    public LessonDeliveryReview(@Value("${APP_REVIEW_TEACHER_ID}") long teacherId,
            @Value("${APP_REVIEW_COURSE_ID}") long courseId, @Value("${APP_REVIEW_SESSION_ID}") long sessionId,
            @Value("${APP_REVIEW_STUDENT_ID}") long studentId,
            @Value("${APP_REVIEW_ORGANIZER_EMAIL}") String organizer, @Value("${APP_REVIEW_RECIPIENT_EMAIL}") String recipient) {
        if (teacherId <= 0 || courseId <= 0 || sessionId <= 0 || studentId <= 0 || teacherId == studentId)
            throw new IllegalArgumentException("Invalid lesson delivery review scope");
        this.teacherId = teacherId;
        this.courseId = courseId;
        this.sessionId = sessionId;
        this.studentId = studentId;
        this.organizer = address(organizer);
        this.recipient = address(recipient);
    }

    private static String address(String value) {
        if (value == null || value.length() > 254 || !value.matches("[^\\s@,;<>\\p{Cntrl}]+@[^\\s@,;<>\\p{Cntrl}]+[.][^\\s@,;<>\\p{Cntrl}]+"))
            throw new IllegalArgumentException("Invalid lesson delivery review address");
        return value.toLowerCase(Locale.ROOT);
    }

    public boolean allowsRecipient(String email) {
        return recipient.equalsIgnoreCase(email);
    }

    public boolean eligible(JdbcTemplate db) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT count(*)=1 AND coalesce(bool_and(t.student_id=? AND lower(t.email)=?),false)
            FROM student_reminder_targets t
            JOIN sessions s ON s.id=t.session_id
            JOIN courses c ON c.id=s.course_id
            JOIN users u ON u.id=c.teacher_id AND u.role='TEACHER' AND NOT u.locked
            JOIN google_calendar_connections g ON g.user_id=u.id AND g.status='CONNECTED'
            WHERE s.id=? AND c.id=? AND s.scheduled_start_at>now() AND u.id=? AND lower(g.google_email)=?
              AND EXISTS(SELECT FROM teacher_applications a WHERE a.teacher_id=u.id AND a.status='APPROVED')
            """, Boolean.class, studentId, recipient, sessionId, courseId, teacherId, organizer));
    }

    public boolean allowsEvent(JsonNode desired, JsonNode remote) {
        if (desired == null || !desired.path("course").isIntegralNumber() || desired.path("course").asLong() != courseId
                || !desired.path("attendees").isArray() || desired.path("attendees").size() != 1
                || !allowsRecipient(desired.path("attendees").get(0).asText(""))) return false;
        if (remote == null || !remote.isObject() || (remote.has("attendeesOmitted")
                && (!remote.path("attendeesOmitted").isBoolean() || remote.path("attendeesOmitted").asBoolean()))) return false;
        if (!remote.has("attendees")) return true;
        if (!remote.path("attendees").isArray()) return false;
        for (var attendee : remote.path("attendees"))
            if (!allowsRecipient(attendee.path("email").asText("")) ||
                    (attendee.has("additionalGuests") && attendee.path("additionalGuests").asInt(-1) != 0)) return false;
        return true;
    }
}
