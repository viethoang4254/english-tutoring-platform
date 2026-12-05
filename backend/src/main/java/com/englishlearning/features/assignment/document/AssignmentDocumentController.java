package com.englishlearning.features.assignment.document;

import com.englishlearning.features.auth.security.AccountPrincipal;
import com.englishlearning.features.course.service.CourseFailure;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import static com.englishlearning.features.course.service.CourseInput.id;

@RestController
@RequestMapping("/api/v1")
public class AssignmentDocumentController {
    public static final String TEACHER = "/teacher/courses/{courseId}/assignments/{assignmentId}/documents";
    public static final String STUDENT = "/student/enrollments/{enrollmentId}/assignments/{assignmentId}/documents";
    private final AssignmentDocumentService service;
    private final AssignmentDocumentStorage storage;

    public AssignmentDocumentController(AssignmentDocumentService service, AssignmentDocumentStorage storage) {
        this.service = service;
        this.storage = storage;
    }
    @GetMapping(TEACHER)
    public ResponseEntity<List<AssignmentDocument>> teacherList(@AuthenticationPrincipal AccountPrincipal actor,
            @PathVariable String courseId, @PathVariable String assignmentId) {
        return list(service.teacher(actor.id(),id(courseId),id(assignmentId)));
    }
    @GetMapping(STUDENT)
    public ResponseEntity<List<AssignmentDocument>> studentList(@AuthenticationPrincipal AccountPrincipal actor,
            @PathVariable String enrollmentId, @PathVariable String assignmentId) {
        return list(service.student(actor.id(),id(enrollmentId),id(assignmentId)));
    }
    private static ResponseEntity<List<AssignmentDocument>> list(List<AssignmentDocument.Stored> docs) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(docs.stream().map(AssignmentDocument.Stored::metadata).toList());
    }
    @GetMapping(TEACHER + "/{documentId}")
    public ResponseEntity<byte[]> teacherFile(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable String courseId,
            @PathVariable String assignmentId, @PathVariable String documentId) {
        return download(AssignmentDocumentService.select(service.teacher(actor.id(),id(courseId),id(assignmentId)),id(documentId)));
    }
    @GetMapping(STUDENT + "/{documentId}")
    public ResponseEntity<byte[]> studentFile(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable String enrollmentId,
            @PathVariable String assignmentId, @PathVariable String documentId) {
        return download(AssignmentDocumentService.select(service.student(actor.id(),id(enrollmentId),id(assignmentId)),id(documentId)));
    }
    private ResponseEntity<byte[]> download(AssignmentDocument.Stored row) {
        var meta = row.metadata();
        byte[] bytes = storage.read(row.object());
        if (bytes.length != meta.fileSize()) throw new CourseFailure(CourseFailure.Reason.DOCUMENT_STORAGE_UNAVAILABLE);
        String name = meta.fileName().replaceAll("[\\p{Cntrl}/\\\\]", "_");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(bytes);
    }
    @PostMapping(value={TEACHER, TEACHER + "/{documentId}"}, consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<AssignmentDocument> upload(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable String courseId,
            @PathVariable String assignmentId, @PathVariable(required=false) String documentId, @RequestPart("file") MultipartFile file) {
        long course = id(courseId), assignment = id(assignmentId);
        Long replace = documentId == null ? null : id(documentId);
        service.checkUpload(actor.id(),course,assignment,replace);
        var data = AssignmentDocumentFile.parse(file);
        var saved = service.recordUpload(actor.id(),course,assignment,replace,data);
        return ResponseEntity.status(replace == null ? 201 : 200).cacheControl(CacheControl.noStore()).body(saved);
    }
}
