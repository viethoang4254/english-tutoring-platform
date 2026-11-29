package com.englishlearning.features.assignment.document;

import com.englishlearning.features.assignment.repository.AssignmentRepository;
import com.englishlearning.features.course.service.CourseFailure;
import com.englishlearning.features.course.service.CourseService;
import com.englishlearning.features.enrollment.repository.EnrollmentRepository;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.englishlearning.features.course.service.CourseFailure.Reason.*;
import static org.springframework.transaction.support.TransactionSynchronization.*;

@Service
public class AssignmentDocumentService {
    private final CourseService courses;
    private final AssignmentRepository assignments;
    private final EnrollmentRepository enrollments;
    private final AssignmentDocumentStorage storage;

    public AssignmentDocumentService(CourseService courses, AssignmentRepository assignments, EnrollmentRepository enrollments,
            AssignmentDocumentStorage storage) {
        this.courses = courses;
        this.assignments = assignments;
        this.enrollments = enrollments;
        this.storage = storage;
    }

    @Transactional(readOnly=true)
    public List<AssignmentDocument.Stored> teacher(long actor, long course, long assignment) {
        courses.ownedForTeaching(actor, course, false);
        assignments.find(course, assignment).orElseThrow(() -> new CourseFailure(ASSIGNMENT_MISSING));
        return assignments.documents(assignment);
    }

    @Transactional(readOnly=true, isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<AssignmentDocument.Stored> student(long actor, long enrollment, long assignment) {
        long course = enrollments.paidCourseId(actor, enrollment).orElseThrow(() -> new CourseFailure(DENIED));
        assignments.find(course, assignment).filter(item -> item.status().equals("PUBLISHED"))
                .orElseThrow(() -> new CourseFailure(ASSIGNMENT_MISSING));
        return assignments.documents(assignment);
    }

    static AssignmentDocument.Stored select(List<AssignmentDocument.Stored> docs, long id) {
        return docs.stream().filter(row -> row.metadata().id().value() == id).findFirst().orElseThrow(() -> new CourseFailure(DOCUMENT_MISSING));
    }

    private AssignmentDocument.Stored writable(long actor, long course, long assignment, Long replace, boolean lock) {
        String parent = courses.ownedForTeaching(actor,course,lock).status();
        var item = assignments.find(course, assignment).orElseThrow(() -> new CourseFailure(ASSIGNMENT_MISSING));
        if (!item.status().equals("DRAFT") || !(parent.equals("DRAFT") || parent.equals("PUBLISHED"))) throw new CourseFailure(ASSIGNMENT_NOT_EDITABLE);
        var docs = assignments.documents(assignment);
        if (replace != null) return select(docs,replace);
        if (!docs.isEmpty()) throw new CourseFailure(DOCUMENT_CONFLICT);
        return null;
    }

    @Transactional(readOnly=true)
    public void checkUpload(long actor, long course, long assignment, Long replace) {
        writable(actor,course,assignment,replace,false);
    }

    @Transactional
    public AssignmentDocument recordUpload(long actor, long course, long assignment, Long replace, AssignmentDocumentFile file) {
        // Start the metadata transaction before uploading, but acquire the course lock only after storage returns.
        String object = UUID.randomUUID() + "." + file.extension();
        storage.discardAfterTransaction(object, STATUS_ROLLED_BACK);
        storage.put(object, file.bytes());
        var previous = writable(actor,course,assignment,replace,true);
        var saved = assignments.attach(assignment,replace,file.name(),file.type(),file.bytes().length,object);
        if (previous != null) storage.discardAfterTransaction(previous.object(), STATUS_COMMITTED);
        return saved;
    }
}
