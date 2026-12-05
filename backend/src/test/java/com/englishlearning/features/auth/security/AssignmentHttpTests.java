package com.englishlearning.features.auth.security;

import com.englishlearning.common.api.ApiId;
import com.englishlearning.features.assignment.dto.AssignmentDto;
import com.englishlearning.features.assignment.dto.StudentAssignmentDto;
import com.englishlearning.features.assignment.repository.AssignmentRepository;
import com.englishlearning.features.course.dto.CourseDto;
import com.englishlearning.features.course.dto.SessionDto;
import com.englishlearning.features.user.entity.User.Role;
import com.englishlearning.features.user.service.AccountSnapshot;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "spring.autoconfigure.exclude=org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
        "spring.flyway.enabled=false", "app.security.browser.local-http=false",
        "app.security.browser.allowed-origins=https://frontend.example"})
class AssignmentHttpTests extends AuthenticationHttpTestSupport {
    private static final String LIST = "/api/v1/teacher/courses/40/assignments";
    private static final String ITEM = LIST + "/60";
    private static final String STUDENT_LIST = "/api/v1/student/enrollments/80/assignments";
    private static final String STUDENT_ITEM = STUDENT_LIST + "/60";
    private static final String ANSWER = STUDENT_ITEM + "/submission";
    private static final String DRIVE = "https://drive.google.com/file/d/fixture-audio-1/view?usp=sharing";
    private static final String ANSWER_JSON = "{\"answer\":\"" + DRIVE + "\"}";
    private static final UUID REQUEST = UUID.fromString("d71edfe2-5593-4a13-8cb8-34d0dee79765");
    private static final Instant DUE = Instant.parse("2099-04-12T10:00:00Z");
    @MockitoBean AssignmentRepository assignments;

    String origin() { return "https://frontend.example"; }
    String api() { return "https://backend.example"; }
    boolean secure() { return true; }

    private void actor(Role role, boolean approved, boolean locked) {
        long id = 51;
        var account = new AccountSnapshot(id, role, locked, false, true, approved);
        when(decoder.decode("review")).thenReturn(Jwt.withTokenValue("review")
                .header("alg", "RS256").subject(Long.toString(id)).build());
        when(accounts.findById(id)).thenReturn(Optional.of(account));
        when(credentials.lockAccountById(id)).thenReturn(Optional.of(account));
    }
    private MockHttpServletRequestBuilder authorized(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer review").contentType(MediaType.APPLICATION_JSON);
    }
    private void ownedCourse(String status) {
        var course = mock(CourseDto.class);
        when(course.id()).thenReturn(new ApiId(40));
        when(course.status()).thenReturn(status);
        when(courseRepository.find(eq(51L), eq(40L), anyBoolean())).thenReturn(Optional.of(course));
    }
    private String fields(String title, String session, String due, String score) {
        return "{\"title\":\"" + title + "\",\"instructions\":\"Viết một đoạn hội thoại.\","
                + "\"sessionId\":" + session + ",\"dueAt\":\"" + due + "\",\"maxScore\":" + score + "}";
    }
    private String createBody(String fields) {
        return "{\"requestId\":\"" + REQUEST + "\"," + fields.substring(1);
    }
    private String validFields() { return fields("Hội thoại", "null", DUE.toString(), "10.50"); }
    private AssignmentDto row(String status) {
        return new AssignmentDto(new ApiId(60), new ApiId(40), null, "Hội thoại", "Viết một đoạn hội thoại.",
                DUE, new BigDecimal("10.50"), status);
    }

    private StudentAssignmentDto.Detail work(String status, String answer, Instant submittedAt, Instant due) {
        var item = new StudentAssignmentDto(new ApiId(60), new ApiId(40), new ApiId(90),
                "Hội thoại", "Viết một đoạn hội thoại.", due, BigDecimal.TEN, "PUBLISHED", 2, status,
                !due.isAfter(now) && (status.equals("DRAFT") || status.equals("NONE")));
        return new StudentAssignmentDto.Detail(item, answer, submittedAt, null);
    }

    @Test void approvedTeacherListsOwnedDraftsAndCanPage() throws Exception {
        actor(Role.TEACHER, true, false);
        ownedCourse("PUBLISHED");
        when(assignments.list(40, false, 0, 1)).thenReturn(List.of(row("DRAFT"),row("PUBLISHED")));
        mvc.perform(authorized(get(LIST + "?page=0&size=1"))).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value("60"))
                .andExpect(jsonPath("$.items[0].status").value("DRAFT"))
                .andExpect(jsonPath("$.hasNext").value(true));
        verify(courseRepository).find(51, 40, false);
        verify(assignments).list(40, false, 0, 1);
    }

    @Test void courseLevelDraftIsCreatedOnceAndRepeatedRequestReturnsItsId() throws Exception {
        actor(Role.TEACHER, true, false);
        ownedCourse("DRAFT");
        var draft = row("DRAFT");
        when(assignments.byRequest(40, REQUEST)).thenReturn(Optional.empty(), Optional.of(draft));
        when(assignments.insert(eq(40L), any())).thenReturn(draft);
        String body = createBody(validFields());
        mvc.perform(authorized(post(LIST)).content(body)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value("60")).andExpect(jsonPath("$.sessionId").isEmpty())
                .andExpect(jsonPath("$.status").value("DRAFT"));
        mvc.perform(authorized(post(LIST)).content(body)).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value("60"));
        verify(assignments, times(1)).insert(eq(40L),any());
        verify(courseRepository, never()).session(anyLong(), anyLong(), anyLong(), anyBoolean());
    }

    @Test void optionalSessionMustBelongToTheSameOwnedCourse() throws Exception {
        actor(Role.TEACHER, true, false);
        ownedCourse("PUBLISHED");
        String body = createBody(fields("Hội thoại", "\"90\"", DUE.toString(), "10"));
        mvc.perform(authorized(post(LIST)).content(body)).andExpect(status().isNotFound());
        verify(courseRepository).session(eq(51L), eq(40L), eq(90L), anyBoolean());
        verify(assignments, never()).insert(anyLong(), any());

        var session = new SessionDto(new ApiId(90), new ApiId(40), 1, "Chào hỏi",
                now, now.plusSeconds(5400), "SCHEDULED", null, null, now, now);
        when(courseRepository.session(eq(51L),eq(40L),eq(90L),anyBoolean())).thenReturn(Optional.of(session));
        when(assignments.insert(eq(40L),any())).thenReturn(new AssignmentDto(new ApiId(61),
                new ApiId(40), new ApiId(90), "Hội thoại", "Viết một đoạn hội thoại.", DUE, BigDecimal.TEN, "DRAFT"));
        mvc.perform(authorized(post(LIST)).content(body)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.sessionId").value("90"));
    }

    @Test void draftsCanBeEditedAndDeletedButPublishedWorkCannot() throws Exception {
        actor(Role.TEACHER, true, false);
        ownedCourse("PUBLISHED");
        when(assignments.find(40,60)).thenReturn(Optional.of(row("DRAFT")));
        when(assignments.update(eq(40L),eq(60L),any())).thenReturn(row("DRAFT"));
        when(assignments.deleteDraft(40,60)).thenReturn(true);
        mvc.perform(authorized(put(ITEM)).content(validFields())).andExpect(status().isOk());
        mvc.perform(authorized(delete(ITEM))).andExpect(status().isNoContent());
        when(assignments.find(40,60)).thenReturn(Optional.of(row("PUBLISHED")));
        mvc.perform(authorized(put(ITEM)).content(validFields())).andExpect(status().isConflict());
        mvc.perform(authorized(delete(ITEM))).andExpect(status().isConflict());
        verify(assignments).update(eq(40L),eq(60L),any());
        verify(assignments).deleteDraft(40,60);
    }

    @Test void publishingRequiresPublishedParentAndAnOpenDeadline() throws Exception {
        actor(Role.TEACHER, true, false);
        ownedCourse("DRAFT");
        when(assignments.find(40,60)).thenReturn(Optional.of(row("DRAFT")));
        mvc.perform(authorized(post(ITEM + "/publish"))).andExpect(status().isConflict());
        ownedCourse("PUBLISHED");
        var expired = new AssignmentDto(new ApiId(60), new ApiId(40), null, "Hội thoại", "Hướng dẫn",
                Instant.EPOCH, BigDecimal.TEN, "DRAFT");
        when(assignments.find(40,60)).thenReturn(Optional.of(expired));
        mvc.perform(authorized(post(ITEM + "/publish"))).andExpect(status().isConflict());
        verify(assignments,never()).publish(anyLong(),anyLong());
        when(assignments.find(40,60)).thenReturn(Optional.of(row("DRAFT")));
        when(assignments.publish(40,60)).thenReturn(row("PUBLISHED"));
        mvc.perform(authorized(post(ITEM + "/publish"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"));
    }

    @Test void inputsAndRouteBindingCannotSupplyPublicationOrIdentity() throws Exception {
        actor(Role.TEACHER, true, false);
        ownedCourse("PUBLISHED");
        for (String body : List.of(
                createBody(fields(" ", "null", DUE.toString(), "10")),
                createBody(fields("Hội thoại", "null", "not-an-instant", "10")),
                createBody(fields("Hội thoại", "null", DUE.toString(), "0")),
                createBody(fields("Hội thoại", "null", DUE.toString(), "10.555")),
                createBody(fields("Hội thoại", "\"0\"", DUE.toString(), "10")),
                createBody(validFields()).replace("{", "{\"status\":\"PUBLISHED\","),
                createBody(validFields()).replace("{", "{\"courseId\":\"100\","),
                validFields())) {
            mvc.perform(authorized(post(LIST)).content(body)).andExpect(status().isBadRequest());
        }
        verify(assignments,never()).insert(anyLong(),any());
    }

    @Test void anotherTeachersCourseAndForeignAssignmentAreUnavailable() throws Exception {
        actor(Role.TEACHER, true, false);
        mvc.perform(authorized(get(LIST))).andExpect(status().isNotFound());
        mvc.perform(authorized(post(LIST)).content(createBody(validFields()))).andExpect(status().isNotFound());
        mvc.perform(authorized(delete(ITEM))).andExpect(status().isNotFound());
        mvc.perform(authorized(post(ITEM + "/publish"))).andExpect(status().isNotFound());
        verifyNoInteractions(assignments);
        ownedCourse("PUBLISHED");
        mvc.perform(authorized(delete(ITEM))).andExpect(status().isNotFound());
        verify(assignments).find(40,60);
        verify(assignments,never()).deleteDraft(anyLong(),anyLong());
    }

    @Test void restrictedRolesAndCookieOnlyRequestsCannotManageAssignments() throws Exception {
        mvc.perform(post(LIST).cookie(new jakarta.servlet.http.Cookie("refresh_token",refresh))
                .contentType(MediaType.APPLICATION_JSON).content(createBody(validFields())))
                .andExpect(status().isUnauthorized());
        for (Role role : List.of(Role.STUDENT, Role.ADMIN, Role.TEACHER)) {
            actor(role, false, false);
            mvc.perform(authorized(get(LIST))).andExpect(status().isForbidden());
            mvc.perform(authorized(post(LIST)).content(createBody(validFields()))).andExpect(status().isForbidden());
            mvc.perform(authorized(put(ITEM)).content(validFields())).andExpect(status().isForbidden());
            mvc.perform(authorized(delete(ITEM))).andExpect(status().isForbidden());
            mvc.perform(authorized(post(ITEM + "/publish"))).andExpect(status().isForbidden());
        }
        actor(Role.TEACHER, true, true);
        mvc.perform(authorized(get(LIST))).andExpect(status().isUnauthorized());
        verifyNoInteractions(assignments);
    }

    @Test void deletePreflightAcceptsOnlyTheConfiguredFrontend() throws Exception {
        mvc.perform(options(api() + ITEM).secure(true).header("Origin",origin())
                        .header("Access-Control-Request-Method","DELETE")
                        .header("Access-Control-Request-Headers","authorization"))
                .andExpect(status().isOk()).andExpect(header().string("Access-Control-Allow-Origin",origin()));
        mvc.perform(options(api() + ITEM).secure(true).header("Origin","https://foreign.example")
                        .header("Access-Control-Request-Method","DELETE"))
                .andExpect(status().isForbidden()).andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
        verifyNoInteractions(assignments);
    }

    @Test void studentReadRequiresPersonalPaidEnrollmentAndOnlyQueriesPublishedWork() throws Exception {
        actor(Role.STUDENT, false, false);
        mvc.perform(authorized(get(STUDENT_LIST))).andExpect(status().isForbidden());
        verifyNoInteractions(assignments);
        when(enrollmentRepository.paidCourseId(51,80)).thenReturn(Optional.of(40L));
        var entry = work("DRAFT","My private draft.",null,DUE).assignment();
        when(assignments.studentList(40,51,0,1,now)).thenReturn(List.of(entry));
        mvc.perform(authorized(get(STUDENT_LIST + "?page=0&size=1"))).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].status").value("PUBLISHED"))
                .andExpect(jsonPath("$.items[0].sessionNumber").value(2))
                .andExpect(jsonPath("$.items[0].submissionStatus").value("DRAFT"))
                .andExpect(jsonPath("$.items[0].answer").doesNotExist());
        verify(assignments).studentList(40,51,0,1,now);
        verify(assignments,never()).list(anyLong(),eq(false),anyInt(),anyInt());
    }

    @Test void studentDetailReadsOnlyPersonalWorkAndHidesUnpublishedOrForeignAssignments() throws Exception {
        actor(Role.STUDENT, false, false);
        when(enrollmentRepository.paidCourseId(51,80)).thenReturn(Optional.of(40L));
        when(assignments.studentDetail(40,60,51,now,false))
                .thenReturn(Optional.of(work("DRAFT","My saved draft.",null,DUE)));
        mvc.perform(authorized(get(STUDENT_ITEM))).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.answer").value("My saved draft."))
                .andExpect(jsonPath("$.assignment.submissionStatus").value("DRAFT"))
                .andExpect(jsonPath("$.submittedAt").isEmpty());
        mvc.perform(authorized(get(STUDENT_LIST + "/61"))).andExpect(status().isNotFound());
        mvc.perform(authorized(get("/api/v1/student/enrollments/81/assignments/60"))).andExpect(status().isForbidden());
        mvc.perform(authorized(get(STUDENT_ITEM + "?studentId=52"))).andExpect(status().isBadRequest());
        verify(assignments).studentDetail(40,61,51,now,false);
        verify(assignments,never()).studentDetail(anyLong(),anyLong(),eq(52L),any(),anyBoolean());
    }

    @Test void studentCanSaveDraftAndFinalizeItOnceWithAnAuthoritativeTimestamp() throws Exception {
        actor(Role.STUDENT, false, false);
        when(enrollmentRepository.lockPaidCourseId(51,80)).thenReturn(Optional.of(40L));
        var blank = work("NONE",null,null,DUE);
        var draft = work("DRAFT",DRIVE,null,DUE);
        var submitted = work("SUBMITTED",DRIVE,now,DUE);
        when(assignments.studentDetail(40,60,51,now,true)).thenReturn(Optional.of(blank),Optional.of(draft),Optional.of(submitted));
        when(assignments.studentDetail(40,60,51,now,false)).thenReturn(Optional.of(draft),Optional.of(submitted));
        when(assignments.saveAnswer(eq(60L),eq(51L),eq(DRIVE),anyBoolean(),eq(now))).thenReturn(true);
        mvc.perform(authorized(put(ANSWER)).content(ANSWER_JSON)).andExpect(status().isOk())
                .andExpect(jsonPath("$.assignment.submissionStatus").value("DRAFT"))
                .andExpect(jsonPath("$.answer").value(DRIVE)).andExpect(jsonPath("$.driveUrl").value(DRIVE))
                .andExpect(jsonPath("$.submittedAt").isEmpty());
        for (int attempt=0; attempt<2; attempt++) {
            mvc.perform(authorized(post(ANSWER)).content(ANSWER_JSON)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.assignment.submissionStatus").value("SUBMITTED"))
                    .andExpect(jsonPath("$.submittedAt").value(now.toString()));
        }
        verify(assignments).saveAnswer(60,51,DRIVE,false,now);
        verify(assignments).saveAnswer(60,51,DRIVE,true,now);
    }

    @Test void deadlineBoundaryBlocksDraftAndFinalWritesButExactFinalReplayKeepsOriginalTimestamp() throws Exception {
        actor(Role.STUDENT, false, false);
        when(enrollmentRepository.lockPaidCourseId(51,80)).thenReturn(Optional.of(40L));
        var pastReceipt = now.minusSeconds(60);
        var draft = work("DRAFT","Original draft.",null,now);
        var submitted = work("SUBMITTED",DRIVE,pastReceipt,now.minusSeconds(30));
        when(assignments.studentDetail(40,60,51,now,true)).thenReturn(Optional.of(draft),Optional.of(draft),Optional.of(submitted));
        for (var request : List.of(put(ANSWER),post(ANSWER))) {
            mvc.perform(authorized(request).content(ANSWER_JSON)).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.code").value("SUBMISSION_DEADLINE_PASSED"));
        }
        mvc.perform(authorized(post(ANSWER)).content(ANSWER_JSON)).andExpect(status().isOk())
                .andExpect(jsonPath("$.submittedAt").value(pastReceipt.toString()));
        verify(assignments,never()).saveAnswer(anyLong(),anyLong(),anyString(),anyBoolean(),any());
    }

    @Test void submittedAndGradedAnswersCannotBeAlteredEvenBeforeDeadline() throws Exception {
        actor(Role.STUDENT, false, false);
        when(enrollmentRepository.lockPaidCourseId(51,80)).thenReturn(Optional.of(40L));
        for (String state : List.of("SUBMITTED","GRADED")) {
            when(assignments.studentDetail(40,60,51,now,true))
                    .thenReturn(Optional.of(work(state,"Submitted answer.",now.minusSeconds(60),DUE)));
            for (var request : List.of(put(ANSWER),post(ANSWER))) {
                mvc.perform(authorized(request).content(ANSWER_JSON)).andExpect(status().isConflict())
                        .andExpect(jsonPath("$.code").value("SUBMISSION_FINALIZED"));
            }
        }
        verify(assignments,never()).saveAnswer(anyLong(),anyLong(),anyString(),anyBoolean(),any());
    }

    @Test void writesRequirePersonalEligibleEnrollmentAndAPublishedAssignmentInThatCourse() throws Exception {
        actor(Role.STUDENT, false, false);
        for (var request : List.of(put(ANSWER),post(ANSWER)))
            mvc.perform(authorized(request).content(ANSWER_JSON)).andExpect(status().isForbidden());
        verifyNoInteractions(assignments);
        when(enrollmentRepository.lockPaidCourseId(51,80)).thenReturn(Optional.of(40L));
        for (var request : List.of(put(ANSWER),post(ANSWER)))
            mvc.perform(authorized(request).content(ANSWER_JSON)).andExpect(status().isNotFound());
        verify(assignments,never()).saveAnswer(anyLong(),anyLong(),anyString(),anyBoolean(),any());
    }

    @Test void answersCannotBindIdentityGradesOrTimestamps() throws Exception {
        actor(Role.STUDENT, false, false);
        for (String body : List.of("{}", "{\"answer\":\"   \"}", "{\"answer\":123}",
                "{\"answer\":\"Text\",\"studentId\":52}", "{\"answer\":\"Text\",\"score\":10}",
                "{\"answer\":\"Text\",\"submittedAt\":\"2099-01-01T00:00:00Z\"}")) {
            mvc.perform(authorized(post(ANSWER)).content(body)).andExpect(status().isBadRequest());
        }
        verify(assignments,never()).saveAnswer(anyLong(),anyLong(),anyString(),anyBoolean(),any());
    }

    @Test void invalidDriveLinksCannotReplaceEarlierTextAndOldFinalReceiptsRemainReadable() throws Exception {
        actor(Role.STUDENT, false, false);
        when(enrollmentRepository.lockPaidCourseId(51,80)).thenReturn(Optional.of(40L));
        var earlier = work("DRAFT","My earlier text.",null,DUE);
        when(assignments.studentDetail(40,60,51,now,true)).thenReturn(Optional.of(earlier));
        for (var request : List.of(put(ANSWER),post(ANSWER))) {
            mvc.perform(authorized(request).content("{\"answer\":\"https://example.invalid/recording\"}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_DRIVE_LINK"));
        }
        var oldTime = now.minusSeconds(500);
        when(assignments.studentDetail(40,60,51,now,true)).thenReturn(Optional.of(work("SUBMITTED","My earlier text.",oldTime,now)));
        mvc.perform(authorized(post(ANSWER)).content("{\"answer\":\"My earlier text.\"}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.driveUrl").isEmpty()).andExpect(jsonPath("$.answer").value("My earlier text."))
                .andExpect(jsonPath("$.submittedAt").value(oldTime.toString()));
        verify(assignments,never()).saveAnswer(anyLong(),anyLong(),anyString(),anyBoolean(),any());
    }

    @Test void onlyTheOwningTeacherCanListSubmittedLinksForAnAssignmentInTheirCourse() throws Exception {
        String list = ITEM + "/submissions";
        actor(Role.STUDENT, false, false);
        mvc.perform(authorized(get(list))).andExpect(status().isForbidden());
        actor(Role.TEACHER, true, false);
        mvc.perform(authorized(get(list))).andExpect(status().isNotFound());
        ownedCourse("PUBLISHED");
        mvc.perform(authorized(get(list))).andExpect(status().isNotFound());
        verify(assignments,never()).submittedWork(anyLong(),anyLong(),anyInt(),anyInt());
        when(assignments.find(40,60)).thenReturn(Optional.of(row("PUBLISHED")));
        var item = new StudentAssignmentDto.SubmittedWork(new ApiId(62),"Học viên minh họa",DRIVE,now,null);
        String previousAnswer = "My name is An.\nI am learning English.";
        var previous = new StudentAssignmentDto.SubmittedWork(new ApiId(63),"Học viên khác",previousAnswer,now,null);
        when(assignments.submittedWork(40,60,0,20)).thenReturn(List.of(item,previous));
        mvc.perform(authorized(get(list))).andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.items[0].studentName").value("Học viên minh họa"))
                .andExpect(jsonPath("$.items[0].driveUrl").value(DRIVE))
                .andExpect(jsonPath("$.items[0].submittedAt").value(now.toString()))
                .andExpect(jsonPath("$.items[1].answer").value(previousAnswer))
                .andExpect(jsonPath("$.items[1].driveUrl").isEmpty());
    }

    @Test void onlyApprovedOwnerCanGradeSubmittedWork() throws Exception {
        String path = ITEM + "/submissions/62/grade";
        String body = "{\"score\":0,\"feedback\":\"Try again\",\"expectedGradedAt\":null}";
        for (Role wrong : List.of(Role.STUDENT, Role.ADMIN)) {
            actor(wrong, false, false);
            mvc.perform(authorized(put(path)).content(body)).andExpect(status().isForbidden());
        }
        actor(Role.TEACHER, false, false);
        mvc.perform(authorized(put(path)).content(body)).andExpect(status().isForbidden());
        actor(Role.TEACHER, true, false);
        mvc.perform(authorized(put(path)).content(body)).andExpect(status().isNotFound());
        ownedCourse("PUBLISHED");
        when(assignments.find(40,60)).thenReturn(Optional.of(row("PUBLISHED")));
        mvc.perform(authorized(put(path)).content(body)).andExpect(status().isNotFound());
        verify(assignments,never()).saveGrade(anyLong(),anyLong(),any(),any());
        var receipt = new StudentAssignmentDto.Grade(BigDecimal.ZERO,"Try again",now);
        when(assignments.lockSubmitted(40,60,62)).thenReturn(Optional.of(new AssignmentRepository.GradeTarget(79,null)));
        when(assignments.saveGrade(79,51,BigDecimal.ZERO,"Try again")).thenReturn(receipt);
        mvc.perform(authorized(put(path)).content(body)).andExpect(status().isOk()).andExpect(jsonPath("$.score").value(0));
        when(assignments.lockSubmitted(40,60,62)).thenReturn(Optional.of(new AssignmentRepository.GradeTarget(79,receipt)));
        mvc.perform(authorized(put(path)).content(body)).andExpect(status().isOk());
        mvc.perform(authorized(put(path)).content("{\"feedback\":\"New comment\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("GRADE_CHANGED"));
        verify(assignments,times(1)).saveGrade(anyLong(),anyLong(),any(),any());
    }

    @Test void gradeRequiresFeedbackOrValidAssignmentSpecificScore() throws Exception {
        actor(Role.TEACHER,true,false); ownedCourse("PUBLISHED");
        when(assignments.find(40,60)).thenReturn(Optional.of(row("PUBLISHED")));
        for (String value : List.of("-0.01","10.51","1.005","null")) {
            mvc.perform(authorized(put(ITEM+"/submissions/62/grade")).content("{\"score\":"+value+"}"))
                    .andExpect(status().isBadRequest());
        }
        verify(assignments,never()).lockSubmitted(anyLong(),anyLong(),anyLong());
    }

    @Test void onlyAuthenticatedUnlockedStudentsFromPermittedOriginsCanSubmit() throws Exception {
        mvc.perform(post(ANSWER).cookie(new jakarta.servlet.http.Cookie("refresh_token",refresh))
                .contentType(MediaType.APPLICATION_JSON).content(ANSWER_JSON)).andExpect(status().isUnauthorized());
        for (Role role : List.of(Role.TEACHER,Role.ADMIN)) {
            actor(role,true,false);
            mvc.perform(authorized(get(STUDENT_ITEM))).andExpect(status().isForbidden());
            mvc.perform(authorized(put(ANSWER)).content(ANSWER_JSON)).andExpect(status().isForbidden());
            mvc.perform(authorized(post(ANSWER)).content(ANSWER_JSON)).andExpect(status().isForbidden());
        }
        actor(Role.STUDENT,false,false);
        mvc.perform(authorized(put(api()+ANSWER)).secure(true).header("Origin","https://foreign.example")
                .content(ANSWER_JSON)).andExpect(status().isForbidden());
        actor(Role.STUDENT,false,true);
        mvc.perform(authorized(post(ANSWER)).content(ANSWER_JSON)).andExpect(status().isUnauthorized());
        verifyNoInteractions(assignments);
    }
}
