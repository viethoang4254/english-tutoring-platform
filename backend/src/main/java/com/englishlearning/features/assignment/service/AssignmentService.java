package com.englishlearning.features.assignment.service;

import com.englishlearning.common.api.ApiId;
import com.englishlearning.features.assignment.document.AssignmentDocumentStorage;
import com.englishlearning.features.assignment.dto.AssignmentDto;
import com.englishlearning.features.assignment.dto.AssignmentInput;
import com.englishlearning.features.assignment.dto.StudentAssignmentDto;
import com.englishlearning.features.assignment.repository.AssignmentRepository;
import com.englishlearning.features.course.repository.CourseRepository;
import com.englishlearning.features.course.service.CourseFailure;
import com.englishlearning.features.course.service.CourseService;
import com.englishlearning.features.enrollment.repository.EnrollmentRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static com.englishlearning.features.course.service.CourseFailure.Reason.*;
import static com.englishlearning.features.course.service.CourseFailure.invalid;

@Service
public class AssignmentService {
    private final AssignmentRepository assignments;
    private final CourseService teacherCourses;
    private final CourseRepository courses;
    private final EnrollmentRepository enrollments;
    private final Clock clock;
    private final AssignmentDocumentStorage documentStorage;

    public AssignmentService(AssignmentRepository assignments, CourseService teacherCourses, CourseRepository courses,
                             EnrollmentRepository enrollments, @Qualifier("refreshSessionClock") Clock clock, AssignmentDocumentStorage documentStorage) {
        this.assignments = assignments;
        this.teacherCourses = teacherCourses;
        this.courses = courses;
        this.enrollments = enrollments;
        this.clock = clock;
        this.documentStorage = documentStorage;
    }

    public record Page<T>(List<T> items, int page, int size, boolean hasNext) {}
    public record Created(AssignmentDto assignment, boolean created) {}

    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Page<StudentAssignmentDto.SubmittedWork> submittedWork(long actor, long course, long assignment, int page, int size) {
        teacherCourses.ownedForTeaching(actor, course, false);
        checkPage(page, size);
        find(course, assignment);
        return page(assignments.submittedWork(course, assignment, page, size), page, size);
    }

    @Transactional(readOnly=true)
    public Page<AssignmentDto> teacherList(long actor, long course, int page, int size) {
        teacherCourses.ownedForTeaching(actor, course, false);
        checkPage(page, size);
        return page(assignments.list(course, false, page, size), page, size);
    }

    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Page<StudentAssignmentDto> studentList(long actor, long enrollment, int page, int size) {
        long course = enrollments.paidCourseId(actor, enrollment).orElseThrow(() -> new CourseFailure(DENIED));
        checkPage(page, size);
        return page(assignments.studentList(course, actor, page, size, clock.instant()), page, size);
    }

    public record GradeInput(java.math.BigDecimal score, String feedback, Instant expectedGradedAt) {}

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public StudentAssignmentDto.Grade grade(long teacher, long course, long assignment, long student, GradeInput input) {
        teacherCourses.ownedForTeaching(teacher, course, true);
        var task = find(course, assignment);
        var score = input.score();
        String feedback = input.feedback() == null || input.feedback().isBlank() ? null
                : com.englishlearning.features.course.service.CourseInput.text(input.feedback(), 4000, true);
        if (score == null && feedback == null) throw invalid();
        if (score != null && (score.signum() < 0 || score.scale() > 2 || score.compareTo(task.maxScore()) > 0)) throw invalid();

        var target = assignments.lockSubmitted(course, assignment, student).orElseThrow(() -> new CourseFailure(SUBMISSION_MISSING));
        var previous = target.grade();
        if (previous != null && Objects.equals(previous.feedback(), feedback)
                && (score == null ? previous.score() == null : previous.score() != null && score.compareTo(previous.score()) == 0))
            return previous;
        if (!Objects.equals(input.expectedGradedAt(), previous == null ? null : previous.gradedAt()))
            throw new CourseFailure(GRADE_CHANGED);
        return assignments.saveGrade(target.id(), teacher, score, feedback);
    }

    private static void checkPage(int page, int size) {
        if (page < 0 || size < 1 || size > 100 || (long) page * size > Integer.MAX_VALUE) throw invalid();
    }
    private static <T> Page<T> page(List<T> rows, int page, int size) {
        return new Page<>(List.copyOf(rows.subList(0, Math.min(rows.size(), size))), page, size, rows.size() > size);
    }

    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public StudentAssignmentDto.Detail studentDetail(long actor, long enrollment, long assignment) {
        long course = enrollments.paidCourseId(actor, enrollment).orElseThrow(() -> new CourseFailure(DENIED));
        return detail(course, assignment, actor, clock.instant(), false);
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public StudentAssignmentDto.Detail saveAnswer(long actor, long enrollment, long assignment, String answer, boolean submit) {
        // This enrollment lock serializes the Student's first save and concurrent final retries, even before a submission exists.
        long course = enrollments.lockPaidCourseId(actor, enrollment).orElseThrow(() -> new CourseFailure(DENIED));
        var current = detail(course, assignment, actor, clock.instant(), true);
        String status = current.assignment().submissionStatus();
        if (status.equals("SUBMITTED") || status.equals("GRADED")) {
            if (submit && answer.equals(current.answer())) return current;
            throw new CourseFailure(SUBMISSION_FINALIZED);
        }
        Instant now = clock.instant();
        if (!current.assignment().dueAt().isAfter(now)) throw new CourseFailure(SUBMISSION_DEADLINE_PASSED);
        if (GoogleDriveLink.sharingUrl(answer) == null) throw new CourseFailure(INVALID_DRIVE_LINK);
        if (!assignments.saveAnswer(assignment, actor, answer, submit, now)) throw new CourseFailure(SUBMISSION_FINALIZED);
        return detail(course, assignment, actor, now, false);
    }

    private StudentAssignmentDto.Detail detail(long course, long assignment, long actor, Instant now, boolean lock) {
        return assignments.studentDetail(course, assignment, actor, now, lock).orElseThrow(() -> new CourseFailure(ASSIGNMENT_MISSING));
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Created create(long actor, long course, AssignmentInput in) {
        if (in.requestId() == null) throw invalid();
        var parent = teacherCourses.ownedForTeaching(actor, course, true);
        var existing = assignments.byRequest(course, in.requestId());
        if (existing.isPresent()) {
            var saved = existing.get();
            if (!saved.title().equals(in.title()) || !Objects.equals(saved.instructions(), in.instructions())
                    || !Objects.equals(saved.sessionId(), in.sessionId()) || !saved.dueAt().equals(in.dueAt())
                    || saved.maxScore().compareTo(in.maxScore()) != 0) throw new CourseFailure(ASSIGNMENT_REQUEST_CONFLICT);
            return new Created(saved, false);
        }
        editableCourse(parent.status());
        checkSession(actor, course, in.sessionId());
        return new Created(assignments.insert(course, in), true);
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public AssignmentDto edit(long actor, long course, long assignment, AssignmentInput in) {
        if (in.requestId() != null) throw invalid();
        editableCourse(teacherCourses.ownedForTeaching(actor, course, true).status());
        requireDraft(find(course, assignment));
        checkSession(actor, course, in.sessionId());
        return assignments.update(course, assignment, in);
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public AssignmentDto publish(long actor, long course, long assignment) {
        var parent = teacherCourses.ownedForTeaching(actor, course, true);
        var saved = find(course, assignment);
        if (saved.status().equals("PUBLISHED")) return saved;
        requireDraft(saved);
        if (!parent.status().equals("PUBLISHED") || !saved.dueAt().isAfter(clock.instant())
                || ((saved.instructions() == null || saved.instructions().isBlank()) && assignments.documents(assignment).isEmpty()))
            throw new CourseFailure(ASSIGNMENT_PUBLISH_CONFLICT);
        checkSession(actor, course, saved.sessionId());
        return assignments.publish(course, assignment);
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void delete(long actor, long course, long assignment) {
        editableCourse(teacherCourses.ownedForTeaching(actor, course, true).status());
        requireDraft(find(course, assignment));
        var attachments = assignments.documents(assignment);
        if (!assignments.deleteDraft(course, assignment)) throw new CourseFailure(ASSIGNMENT_NOT_EDITABLE);
        for (var attachment : attachments) {
            documentStorage.discardAfterTransaction(attachment.object(), org.springframework.transaction.support.TransactionSynchronization.STATUS_COMMITTED);
        }
    }

    private AssignmentDto find(long course, long id) {
        return assignments.find(course, id).orElseThrow(() -> new CourseFailure(ASSIGNMENT_MISSING));
    }
    private void checkSession(long actor, long course, ApiId session) {
        if (session == null) return;
        var row = courses.session(actor, course, session.value(), true).orElseThrow(() -> new CourseFailure(SESSION_MISSING));
        if (!row.status().equals("SCHEDULED")) throw new CourseFailure(SESSION_NOT_EDITABLE);
    }
    private static void requireDraft(AssignmentDto assignment) {
        if (!assignment.status().equals("DRAFT")) throw new CourseFailure(ASSIGNMENT_NOT_EDITABLE);
    }
    private static void editableCourse(String status) {
        if (!status.equals("DRAFT") && !status.equals("PUBLISHED")) throw new CourseFailure(ASSIGNMENT_NOT_EDITABLE);
    }
}
