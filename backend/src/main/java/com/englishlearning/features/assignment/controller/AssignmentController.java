package com.englishlearning.features.assignment.controller;

import com.englishlearning.features.assignment.dto.AssignmentDto;
import com.englishlearning.features.assignment.dto.AssignmentInput;
import com.englishlearning.features.assignment.dto.StudentAssignmentDto;
import com.englishlearning.features.assignment.service.AssignmentService;
import com.englishlearning.features.auth.security.AccountPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Set;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import static com.englishlearning.features.course.controller.CourseController.*;
import static com.englishlearning.features.course.service.CourseInput.id;
import static com.englishlearning.features.course.service.CourseInput.text;

@RestController
@RequestMapping("/api/v1")
public class AssignmentController {
    private static final String TEACHER = "/teacher/courses/{courseId}/assignments";
    private static final String STUDENT = "/student/enrollments/{enrollmentId}/assignments";
    private static final String SUBMISSION = STUDENT + "/{assignmentId}/submission";
    private final AssignmentService service;

    public AssignmentController(AssignmentService service) { this.service = service; }

    @GetMapping(TEACHER)
    public ResponseEntity<AssignmentService.Page<AssignmentDto>> list(@AuthenticationPrincipal AccountPrincipal actor,
            @PathVariable String courseId, HttpServletRequest request) throws IOException {
        query(request, Set.of("page","size")); noBody(request);
        return ok(service.teacherList(actor.id(), id(courseId), number(request,"page",0), number(request,"size",20)));
    }

    @GetMapping(STUDENT)
    public ResponseEntity<AssignmentService.Page<StudentAssignmentDto>> studentList(@AuthenticationPrincipal AccountPrincipal actor,
            @PathVariable String enrollmentId, HttpServletRequest request) throws IOException {
        query(request, Set.of("page","size")); noBody(request);
        return ok(service.studentList(actor.id(), id(enrollmentId), number(request,"page",0), number(request,"size",20)));
    }

    @GetMapping(STUDENT + "/{assignmentId}")
    public ResponseEntity<StudentAssignmentDto.Detail> studentDetail(@AuthenticationPrincipal AccountPrincipal actor,
            @PathVariable String enrollmentId, @PathVariable String assignmentId, HttpServletRequest request) throws IOException {
        query(request, Set.of()); noBody(request);
        return ok(service.studentDetail(actor.id(), id(enrollmentId), id(assignmentId)));
    }

    public record Answer(String answer) {}

    @GetMapping(TEACHER + "/{assignmentId}/submissions")
    public ResponseEntity<AssignmentService.Page<StudentAssignmentDto.SubmittedWork>> submittedWork(
            @AuthenticationPrincipal AccountPrincipal actor, @PathVariable String courseId, @PathVariable String assignmentId,
            HttpServletRequest request) throws IOException {
        query(request, Set.of("page","size")); noBody(request);
        return ok(service.submittedWork(actor.id(), id(courseId), id(assignmentId),
                number(request,"page",0), number(request,"size",20)));
    }

    @PutMapping(TEACHER + "/{assignmentId}/submissions/{studentId}/grade")
    public ResponseEntity<StudentAssignmentDto.Grade> grade(@AuthenticationPrincipal AccountPrincipal actor,
            @PathVariable String courseId, @PathVariable String assignmentId, @PathVariable String studentId,
            @RequestBody AssignmentService.GradeInput input, HttpServletRequest request) {
        query(request, Set.of());
        return ok(service.grade(actor.id(), id(courseId), id(assignmentId), id(studentId), input));
    }

    @RequestMapping(value=SUBMISSION, method={RequestMethod.PUT, RequestMethod.POST})
    public ResponseEntity<StudentAssignmentDto.Detail> saveAnswer(@AuthenticationPrincipal AccountPrincipal actor,
            @PathVariable String enrollmentId, @PathVariable String assignmentId, @RequestBody Answer body, HttpServletRequest request) {
        query(request, Set.of());
        return ok(service.saveAnswer(actor.id(), id(enrollmentId), id(assignmentId), text(body.answer(), 10_000, true),
                "POST".equals(request.getMethod())));
    }

    @PostMapping(TEACHER)
    public ResponseEntity<AssignmentDto> create(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable String courseId,
            @RequestBody AssignmentInput in, HttpServletRequest request) {
        query(request, Set.of());
        var result = service.create(actor.id(), id(courseId), in);
        return ResponseEntity.status(result.created() ? 201 : 200).cacheControl(CacheControl.noStore()).body(result.assignment());
    }

    @PutMapping(TEACHER + "/{assignmentId}")
    public ResponseEntity<AssignmentDto> edit(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable String courseId,
            @PathVariable String assignmentId, @RequestBody AssignmentInput in, HttpServletRequest request) {
        query(request, Set.of());
        return ok(service.edit(actor.id(), id(courseId), id(assignmentId), in));
    }

    @PostMapping(TEACHER + "/{assignmentId}/publish")
    public ResponseEntity<AssignmentDto> publish(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable String courseId,
            @PathVariable String assignmentId, HttpServletRequest request) throws IOException {
        query(request, Set.of()); noBody(request);
        return ok(service.publish(actor.id(), id(courseId), id(assignmentId)));
    }

    @DeleteMapping(TEACHER + "/{assignmentId}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal AccountPrincipal actor, @PathVariable String courseId,
            @PathVariable String assignmentId, HttpServletRequest request) throws IOException {
        query(request, Set.of()); noBody(request);
        service.delete(actor.id(), id(courseId), id(assignmentId));
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    private static <T> ResponseEntity<T> ok(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }
}
