package com.englishlearning.features.assignment.repository;

import com.englishlearning.common.api.ApiId;
import com.englishlearning.features.assignment.document.AssignmentDocument;
import com.englishlearning.features.assignment.dto.AssignmentDto;
import com.englishlearning.features.assignment.dto.AssignmentInput;
import com.englishlearning.features.assignment.dto.StudentAssignmentDto;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AssignmentRepository {
    private static final String FIELDS = "id, course_id, session_id, title, description, due_at, max_score, status";
    private static final String SELECT = "SELECT " + FIELDS + " FROM public.assignments WHERE course_id=?";
    private static final String STUDENT_FIELDS = """
            a.id,a.course_id,a.session_id,a.title,a.description,a.due_at,a.max_score,a.status,
            l.session_number,COALESCE(s.status,'NONE') AS submission_status
            """;
    private static final String STUDENT_FROM = """
            FROM public.assignments a
            LEFT JOIN public.sessions l ON l.id=a.session_id AND l.course_id=a.course_id
            LEFT JOIN public.submissions s ON s.assignment_id=a.id AND s.student_id=?
            WHERE a.course_id=? AND a.status='ACTIVE'
            """;
    private final ObjectProvider<JdbcTemplate> jdbc;
    public AssignmentRepository(ObjectProvider<JdbcTemplate> jdbc) { this.jdbc = jdbc; }

    public List<AssignmentDto> list(long course, boolean publishedOnly, int page, int size) {
        return jdbc.getObject().query(SELECT + (publishedOnly ? " AND status='ACTIVE'" : "")
                + " ORDER BY due_at,id LIMIT ? OFFSET ?", this::row, course, size + 1, (long) page * size);
    }

    public Optional<AssignmentDto> find(long course, long id) {
        return jdbc.getObject().query(SELECT + " AND id=?", this::row, course, id).stream().findFirst();
    }

    public List<StudentAssignmentDto> studentList(long course, long student, int page, int size, Instant now) {
        return jdbc.getObject().query("SELECT " + STUDENT_FIELDS + STUDENT_FROM + " ORDER BY a.due_at,a.id LIMIT ? OFFSET ?",
                (r, n) -> studentRow(r, now), student, course, size + 1, (long) page * size);
    }

    public Optional<StudentAssignmentDto.Detail> studentDetail(long course, long assignment, long student, Instant now, boolean lock) {
        return jdbc.getObject().query("SELECT " + STUDENT_FIELDS + ",s.content,s.submitted_at,s.score,s.teacher_feedback,s.graded_at " + STUDENT_FROM
                + " AND a.id=?" + (lock ? " FOR SHARE OF a" : ""), (r, n) -> {
            Timestamp submitted = r.getTimestamp("submitted_at");
            return new StudentAssignmentDto.Detail(studentRow(r, now), r.getString("content"),
                    submitted == null ? null : submitted.toInstant(), grade(r));
        }, student, course, assignment).stream().findFirst();
    }

    public boolean saveAnswer(long assignment, long student, String answer, boolean submit, Instant now) {
        Timestamp time = Timestamp.from(now);
        return jdbc.getObject().update("""
                INSERT INTO public.submissions AS current_answer
                    (assignment_id,student_id,status,content,submitted_at,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?)
                ON CONFLICT (assignment_id,student_id) DO UPDATE
                   SET status=EXCLUDED.status,content=EXCLUDED.content,
                       submitted_at=EXCLUDED.submitted_at,updated_at=EXCLUDED.updated_at
                 WHERE current_answer.status='DRAFT'
                """, assignment, student, submit ? "SUBMITTED" : "DRAFT", answer, submit ? time : null, time, time) == 1;
    }

    public List<StudentAssignmentDto.SubmittedWork> submittedWork(long course, long assignment, int page, int size) {
        return jdbc.getObject().query("""
                SELECT s.student_id,u.full_name,s.content,s.submitted_at,s.status AS submission_status,s.score,s.teacher_feedback,s.graded_at
                FROM public.submissions s JOIN public.assignments a ON a.id=s.assignment_id
                JOIN public.users u ON u.id=s.student_id
                WHERE a.course_id=? AND a.id=? AND s.status IN ('SUBMITTED','GRADED')
                ORDER BY s.submitted_at,s.id LIMIT ? OFFSET ?
                """, (r, n) -> new StudentAssignmentDto.SubmittedWork(new ApiId(r.getLong("student_id")),
                r.getString("full_name"), r.getString("content"),
                r.getTimestamp("submitted_at").toInstant(), grade(r)), course, assignment, size + 1, (long)page * size);
    }

    private static StudentAssignmentDto.Grade grade(ResultSet row) throws SQLException {
        if (!"GRADED".equals(row.getString("submission_status"))) return null;
        return new StudentAssignmentDto.Grade(row.getBigDecimal("score"), row.getString("teacher_feedback"),
                row.getTimestamp("graded_at").toInstant());
    }

    public record GradeTarget(long id, StudentAssignmentDto.Grade grade) {}

    public Optional<GradeTarget> lockSubmitted(long course, long assignment, long student) {
        return jdbc.getObject().query("""
                SELECT s.id,s.status AS submission_status,s.score,s.teacher_feedback,s.graded_at
                FROM public.submissions s JOIN public.assignments a ON a.id=s.assignment_id
                WHERE a.course_id=? AND a.id=? AND s.student_id=? AND s.status IN ('SUBMITTED','GRADED')
                FOR UPDATE OF s
                """, (r,n) -> new GradeTarget(r.getLong("id"), grade(r)), course, assignment, student).stream().findFirst();
    }

    public StudentAssignmentDto.Grade saveGrade(long id, long teacher, java.math.BigDecimal score, String feedback) {
        // Advance the optimistic edit token even when the database clock repeats or moves backwards.
        return jdbc.getObject().queryForObject("""
                UPDATE public.submissions SET score=?, teacher_feedback=?, graded_by=?, status='GRADED',
                    graded_at=greatest(clock_timestamp(),graded_at + interval '1 microsecond'), updated_at=clock_timestamp()
                WHERE id=? AND status IN ('SUBMITTED','GRADED')
                RETURNING status AS submission_status,score,teacher_feedback,graded_at
                """, (r,n) -> grade(r), score, feedback, teacher, id);
    }

    private StudentAssignmentDto studentRow(ResultSet r, Instant now) throws SQLException {
        AssignmentDto a = row(r, 0);
        String submission = r.getString("submission_status");
        boolean overdue = !a.dueAt().isAfter(now) && (submission.equals("NONE") || submission.equals("DRAFT"));
        return new StudentAssignmentDto(a.id(), a.courseId(), a.sessionId(), a.title(), a.instructions(), a.dueAt(),
                a.maxScore(), a.status(), r.getObject("session_number", Integer.class), submission, overdue);
    }

    public Optional<AssignmentDto> byRequest(long course, UUID key) {
        return jdbc.getObject().query(SELECT + " AND request_id=?", this::row, course, key).stream().findFirst();
    }

    public AssignmentDto insert(long course, AssignmentInput in) {
        return jdbc.getObject().queryForObject("""
            INSERT INTO public.assignments (course_id,session_id,title,description,due_at,max_score,request_id,status,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,'DRAFT',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING
            """ + FIELDS, this::row, course, session(in), in.title(), in.instructions(), Timestamp.from(in.dueAt()),
                in.maxScore(), in.requestId());
    }

    public AssignmentDto update(long course, long id, AssignmentInput in) {
        return jdbc.getObject().queryForObject("""
            UPDATE public.assignments SET session_id=?,title=?,description=?,due_at=?,max_score=?,updated_at=CURRENT_TIMESTAMP
            WHERE course_id=? AND id=? AND status='DRAFT' RETURNING
            """ + FIELDS, this::row, session(in), in.title(), in.instructions(), Timestamp.from(in.dueAt()), in.maxScore(), course, id);
    }

    public AssignmentDto publish(long course, long id) {
        return jdbc.getObject().queryForObject("""
            UPDATE public.assignments SET status='ACTIVE',updated_at=CURRENT_TIMESTAMP
            WHERE course_id=? AND id=? AND status='DRAFT' RETURNING
            """ + FIELDS, this::row, course, id);
    }

    public boolean deleteDraft(long course, long id) {
        return jdbc.getObject().update("""
            DELETE FROM public.assignments AS a WHERE course_id=? AND id=? AND status='DRAFT'
              AND NOT EXISTS (SELECT 1 FROM public.submissions s WHERE s.assignment_id=a.id)
            """, course, id) == 1;
    }

    private static Long session(AssignmentInput in) { return in.sessionId() == null ? null : in.sessionId().value(); }

    public List<AssignmentDocument.Stored> documents(long assignment) {
        return jdbc.getObject().query("""
                SELECT id,file_name,content_type,file_size,storage_path FROM public.assignment_attachments
                WHERE assignment_id=? ORDER BY id
                """, (r, n) -> new AssignmentDocument.Stored(new AssignmentDocument(new ApiId(r.getLong("id")),
                r.getString("file_name"), r.getString("content_type"), r.getLong("file_size")), r.getString("storage_path")), assignment);
    }

    public AssignmentDocument attach(long assignment, Long replace, String name, String type, long size, String object) {
        Long id = replace == null ? jdbc.getObject().queryForObject("""
                INSERT INTO public.assignment_attachments (assignment_id,file_name,content_type,file_size,storage_path,created_at)
                VALUES (?,?,?,?,?,CURRENT_TIMESTAMP) RETURNING id
                """, Long.class, assignment, name, type, size, object)
                : jdbc.getObject().queryForObject("""
                UPDATE public.assignment_attachments SET file_name=?,content_type=?,file_size=?,storage_path=?
                WHERE assignment_id=? AND id=? RETURNING id
                """, Long.class, name, type, size, object, assignment, replace);
        return new AssignmentDocument(new ApiId(id), name, type, size);
    }
    private AssignmentDto row(ResultSet r, int rowNumber) throws SQLException {
        Long session = r.getObject("session_id", Long.class);
        String status = r.getString("status");
        return new AssignmentDto(new ApiId(r.getLong("id")), new ApiId(r.getLong("course_id")),
                session == null ? null : new ApiId(session), r.getString("title"), r.getString("description"),
                r.getTimestamp("due_at").toInstant(), r.getBigDecimal("max_score"), status.equals("ACTIVE") ? "PUBLISHED" : status);
    }
}
