package com.englishlearning.features.auth.security;

import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.englishlearning.common.api.*;
import com.englishlearning.features.category.dto.CategoryDto;
import com.englishlearning.features.course.CourseInputTests;
import com.englishlearning.features.course.dto.CourseDto;
import com.englishlearning.features.teacher.service.TeacherReviewFailure;
import com.englishlearning.features.user.entity.User.Role;
import com.englishlearning.features.user.service.AccountSnapshot;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

@org.springframework.boot.test.context.SpringBootTest(properties={
    "spring.autoconfigure.exclude=org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
    "spring.flyway.enabled=false","app.security.browser.local-http=false","app.security.browser.allowed-origins=https://frontend.example"})
class CourseHttpTests extends AuthenticationHttpTestSupport {
    String origin() { return "https://frontend.example"; }
    String api() { return "https://backend.example"; }
    boolean secure() { return true; }
    void account(Role role, boolean verified, boolean locked) {
        when(decoder.decode("access")).thenReturn(Jwt.withTokenValue("access").header("alg","RS256").subject("1").build());
        var a = new AccountSnapshot(1L, role, locked, verified, false, role == Role.TEACHER && verified);
        when(accounts.findById(1L)).thenReturn(Optional.of(a));
        when(credentials.lockAccountById(1L)).thenReturn(Optional.of(a));
    }
    CourseDto row(String status) {
        return new CourseDto(new ApiId(9007199254740993L), "English", status,
                new CourseDto.Category(new ApiId(1), "Category", false), new ApiMoney("0.00","VND"),
                LocalDate.of(2026,1,1), "Asia/Ho_Chi_Minh", 200, 1, 150, now, now, "Description", null);
    }
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.englishlearning.features.course.service.CourseCoverStorage coverStorage;

    @Test void meetingEditRequiresOwnedDraftAndValidUrl() throws Exception {
        String path="/api/v1/teacher/courses/2/meeting";
        String body="{\"meetUrl\":\"https://meet.google.com/abc-defg-hij\"}";
        account(Role.STUDENT,true,false);
        mvc.perform(put(path).header("Authorization","Bearer access").contentType("application/json").content(body)).andExpect(status().isForbidden());
        account(Role.TEACHER,true,false);
        mvc.perform(put(path).header("Authorization","Bearer access").contentType("application/json").content(body)).andExpect(status().isNotFound());
        when(courseRepository.find(1,2,true)).thenReturn(Optional.of(row("DRAFT")));
        mvc.perform(put(path).header("Authorization","Bearer access").contentType("application/json").content("{\"meetUrl\":\"https://example.invalid\"}")).andExpect(status().isBadRequest());
        mvc.perform(put(path).header("Authorization","Bearer access").contentType("application/json").content(body)).andExpect(status().isOk()).andExpect(jsonPath("$.meetUrl").value("https://meet.google.com/abc-defg-hij"));
        verify(courseRepository).updateMeeting(eq(1L),eq(2L),eq("https://meet.google.com/abc-defg-hij"),any());
        when(courseRepository.find(1,2,true)).thenReturn(Optional.of(row("PUBLISHED")));
        mvc.perform(put(path).header("Authorization","Bearer access").contentType("application/json").content(body)).andExpect(status().isConflict());
    }
    @Test void coverRequiresAnOwnedDraftAndPublishedReadsOnly() throws Exception {
        var image = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(6,4,1),"png",image);
        var file = new org.springframework.mock.web.MockMultipartFile("image","cover.png","image/png",image.toByteArray());
        String path="/api/v1/teacher/courses/2/cover";
        account(Role.STUDENT,true,false);
        mvc.perform(multipart(org.springframework.http.HttpMethod.PUT,path).file(file).header("Authorization","Bearer access"))
                .andExpect(status().isForbidden());
        account(Role.TEACHER,true,false);
        mvc.perform(multipart(org.springframework.http.HttpMethod.PUT,path).file(file).header("Authorization","Bearer access"))
                .andExpect(status().isNotFound());
        verifyNoInteractions(coverStorage);
        when(courseRepository.find(1,2,false)).thenReturn(Optional.of(row("DRAFT")));
        when(courseRepository.find(1,2,true)).thenReturn(Optional.of(row("DRAFT")));
        when(courseRepository.cover(2,false)).thenReturn("previous.png");
        mvc.perform(multipart(org.springframework.http.HttpMethod.PUT,path).file(file).header("Authorization","Bearer access"))
                .andExpect(status().isNoContent());
        var key=org.mockito.ArgumentCaptor.forClass(String.class);
        verify(coverStorage).put(key.capture(),any(byte[].class));
        verify(courseRepository).setCover(2,key.getValue());
        verify(coverStorage).delete("previous.png");
        mvc.perform(get("/api/v1/public/courses/2/cover")).andExpect(status().isNotFound());
        when(courseRepository.cover(2,true)).thenReturn(key.getValue());
        when(coverStorage.read(key.getValue())).thenReturn(image.toByteArray());
        mvc.perform(get("/api/v1/public/courses/2/cover")).andExpect(status().isOk())
                .andExpect(content().contentType("image/png")).andExpect(content().bytes(image.toByteArray()));
    }
    @Test void createAndListUseSafeDtosAndPrincipal() throws Exception {
        account(Role.TEACHER,true,false);
        when(categoryRepository.find(1,true)).thenReturn(Optional.of(new CategoryDto(new ApiId(1),"Category",true,now,now)));
        when(courseRepository.create(eq(1L),any(),eq(now))).thenReturn(row("DRAFT"));
        mvc.perform(post("/api/v1/teacher/courses").header("Authorization","Bearer access").contentType("application/json")
                .content(mapper.writeValueAsString(CourseInputTests.fields())))
            .andExpect(status().isCreated()).andExpect(header().string("Location","/api/v1/teacher/courses/9007199254740993"))
            .andExpect(jsonPath("$.id").value("9007199254740993")).andExpect(jsonPath("$.meetUrl").doesNotExist());
        when(courseRepository.list(1,0,1,"DRAFT")).thenReturn(List.of(row("DRAFT"), row("DRAFT")));
        mvc.perform(get("/api/v1/teacher/courses?size=1&status=DRAFT").header("Authorization","Bearer access"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.hasNext").value(true))
            .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].description").doesNotExist())
            .andExpect(header().string("Cache-Control","no-store"));
        verify(teacherEligibility, times(2)).requireEligible(1L);
    }
    @Test void foreignOrMissingCourseAndNonDraftAreSafe() throws Exception {
        account(Role.TEACHER,true,false);
        mvc.perform(get("/api/v1/teacher/courses/2").header("Authorization","Bearer access"))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("COURSE_NOT_FOUND"));
        for (String state : List.of("PUBLISHED","COMPLETED","CANCELLED","ARCHIVED")) {
            when(courseRepository.find(1,2,true)).thenReturn(Optional.of(row(state)));
            mvc.perform(patch("/api/v1/teacher/courses/2").header("Authorization","Bearer access")
                    .contentType("application/json").content("{\"name\":\"New\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("COURSE_NOT_DRAFT"));
        }
    }
    @Test void publishRequiresOwnedDraftAndReturnsOnlyTeacherCourseDto() throws Exception {
        account(Role.TEACHER,true,false);
        var endpoint="/api/v1/teacher/courses/2/publish";
        String body="{\"meetUrl\":\"https://meet.google.com/abc-defg-hij\"}";
        mvc.perform(post(endpoint).header("Authorization","Bearer access").contentType("application/json").content(body))
            .andExpect(status().isNotFound());
        var draft=row("DRAFT");
        var priced=new CourseDto(new ApiId(2), draft.name(), "DRAFT", draft.category(),new ApiMoney("100000.00","VND"),
            draft.plannedStartDate(),draft.timezone(),2,1,10,now,now,draft.description(),null);
        when(courseRepository.find(1,2,true)).thenReturn(Optional.of(priced));
        when(categoryRepository.find(1,true)).thenReturn(Optional.of(new CategoryDto(new ApiId(1),"Category",true,now,now)));
        mvc.perform(post(endpoint).header("Authorization","Bearer access").contentType("application/json").content(body))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("COURSE_RECEIVING_ACCOUNT_REQUIRED"));
        verify(courseRepository, never()).publishDraft(anyLong(),anyLong(),anyString(),any());
        when(paymentRepository.destination(1)).thenReturn(Optional.of(new com.englishlearning.features.payment.repository.PaymentRepository.Destination(1,"970436","Bank","123","Teacher")));
        mvc.perform(post(endpoint).header("Authorization","Bearer access").contentType("application/json").content(body))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("COURSE_PUBLICATION_SESSIONS"));
        when(courseRepository.rules(2)).thenReturn(List.of(new com.englishlearning.features.course.dto.ScheduleDto.Rule(new ApiId(1),2,"09:00","10:00")));
        when(courseRepository.publishDraft(1,2,"https://meet.google.com/abc-defg-hij",now)).thenReturn(true);
        when(courseRepository.find(1,2,false)).thenReturn(Optional.of(row("PUBLISHED")));
        mvc.perform(post(endpoint).header("Authorization","Bearer access").contentType("application/json").content(body))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PUBLISHED")).andExpect(jsonPath("$.meetUrl").doesNotExist());
    }
    @Test void inactiveRetentionAndMergedValidation() throws Exception {
        account(Role.TEACHER,true,false);
        when(courseRepository.find(1,2,true)).thenReturn(Optional.of(row("DRAFT")));
        when(courseRepository.update(eq(1L),eq(2L),any(),eq(now))).thenReturn(row("DRAFT"));
        mvc.perform(patch("/api/v1/teacher/courses/2").header("Authorization","Bearer access")
                .contentType("application/json").content("{\"categoryId\":\"1\",\"name\":\"New\"}"))
            .andExpect(status().isOk());
        verifyNoInteractions(categoryRepository);
        mvc.perform(patch("/api/v1/teacher/courses/2").header("Authorization","Bearer access")
                .contentType("application/json").content("{\"minStudents\":151}"))
            .andExpect(status().isBadRequest());
        verify(courseRepository,times(1)).update(eq(1L),eq(2L),any(),eq(now));
    }
    @Test void categoryErrorsAndUnknownFields() throws Exception {
        account(Role.TEACHER,true,false);
        var fields = CourseInputTests.fields();
        mvc.perform(post("/api/v1/teacher/courses").header("Authorization","Bearer access")
                .contentType("application/json").content(mapper.writeValueAsString(fields)))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("CATEGORY_NOT_FOUND"));
        when(categoryRepository.find(1,true)).thenReturn(Optional.of(new CategoryDto(new ApiId(1),"C",false,now,now)));
        mvc.perform(post("/api/v1/teacher/courses").header("Authorization","Bearer access")
                .contentType("application/json").content(mapper.writeValueAsString(fields)))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CATEGORY_INACTIVE"));
        fields.put("teacherId", "2");
        mvc.perform(post("/api/v1/teacher/courses").header("Authorization","Bearer access")
                .contentType("application/json").content(mapper.writeValueAsString(fields))).andExpect(status().isBadRequest());
        verifyNoInteractions(courseRepository);
    }
    @Test void authAndEligibilityForAllEndpoints() throws Exception {
        for (var request : List.of(get("/api/v1/teacher/courses"),get("/api/v1/teacher/courses/1"),
                post("/api/v1/teacher/courses"),patch("/api/v1/teacher/courses/1")))
            mvc.perform(request.cookie(new jakarta.servlet.http.Cookie("refresh_token",refresh))).andExpect(status().isUnauthorized());
        for (Role role : List.of(Role.ADMIN,Role.STUDENT)) {
            account(role,true,false);
            mvc.perform(post("/api/v1/teacher/courses").header("Authorization","Bearer access")).andExpect(status().isForbidden());
        }
        account(Role.TEACHER,false,false);
        mvc.perform(get("/api/v1/teacher/courses").header("Authorization","Bearer access")).andExpect(status().isForbidden());
        account(Role.TEACHER,true,true);
        mvc.perform(get("/api/v1/teacher/courses").header("Authorization","Bearer access")).andExpect(status().isUnauthorized());
        account(Role.TEACHER,true,false);
        doThrow(new TeacherReviewFailure(TeacherReviewFailure.Reason.DENIED)).when(teacherEligibility).requireEligible(1L);
        mvc.perform(get("/api/v1/teacher/courses").header("Authorization","Bearer access")).andExpect(status().isForbidden());
        verifyNoInteractions(courseRepository);
    }
    @Test void queryValidationAndNoDelete() throws Exception {
        account(Role.TEACHER,true,false);
        for (String q : List.of("?page=-1","?size=101","?size=0","?page=2147483647&size=100",
                "?status=BAD","?page=0&page=1","?teacherId=2"))
            mvc.perform(get("/api/v1/teacher/courses"+q).header("Authorization","Bearer access")).andExpect(status().isBadRequest());
        mvc.perform(delete("/api/v1/teacher/courses/1").header("Authorization","Bearer access")).andExpect(status().isForbidden());
        verifyNoInteractions(courseRepository);
    }
    @Test void databaseFailureIsSanitized() throws Exception {
        account(Role.TEACHER,true,false);
        when(courseRepository.list(1,0,20,null)).thenThrow(new org.springframework.dao.DataAccessResourceFailureException("PRIVATE_SQL"));
        mvc.perform(get("/api/v1/teacher/courses").header("Authorization","Bearer access"))
            .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("COURSE_UNAVAILABLE"))
            .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("PRIVATE_SQL"))));
    }
    @Test void scheduleDtosGenerationAndPlanningLock() throws Exception {
        account(Role.TEACHER,true,false);
        var c=row("DRAFT");
        var future=new CourseDto(c.id(),c.name(),c.status(),c.category(),c.tuition(),LocalDate.of(2030,1,1),c.timezone(),2,c.minStudents(),c.maxStudents(),now,now,c.description(),null);
        long id=c.id().value();String path="/api/v1/teacher/courses/"+id;
        when(courseRepository.find(1,id,true)).thenReturn(Optional.of(future));
        when(courseRepository.rules(id)).thenReturn(List.of(new com.englishlearning.features.course.dto.ScheduleDto.Rule(new ApiId(id),2,"19:00","20:00")));
        mvc.perform(get(path+"/schedule").header("Authorization","Bearer access"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.courseId").value(Long.toString(id)))
            .andExpect(jsonPath("$.rules[0].id").value(Long.toString(id))).andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(put(path+"/schedule").header("Authorization","Bearer access").contentType("application/json")
                .content("{\"rules\":[{\"dayOfWeek\":2,\"startTime\":\"19:00\",\"endTime\":\"20:00\"}]}"))
            .andExpect(status().isOk());
        verify(courseRepository,never()).replaceRules(anyLong(),any(),any());
        mvc.perform(post(path+"/sessions/generate").header("Authorization","Bearer access"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.generatedSessionCount").value(2))
            .andExpect(header().string("Location",path+"/sessions")).andExpect(header().string("Cache-Control","no-store"));
        when(courseRepository.sessionCount(id)).thenReturn(2L);
        mvc.perform(post(path+"/sessions/generate").header("Authorization","Bearer access"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SESSIONS_ALREADY_GENERATED"));
        mvc.perform(patch(path).header("Authorization","Bearer access").contentType("application/json").content("{\"sessionCount\":3}"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("COURSE_SCHEDULE_LOCKED"));
    }
    @Test void scheduleRejectsBodiesQueriesAndMalformedRules() throws Exception {
        account(Role.TEACHER,true,false);when(courseRepository.find(1,2,true)).thenReturn(Optional.of(row("DRAFT")));
        String path="/api/v1/teacher/courses/2";
        for(String body:List.of("{}","null"," ","{\"teacherId\":1}"))
            mvc.perform(post(path+"/sessions/generate").header("Authorization","Bearer access").contentType("application/json").content(body)).andExpect(status().isBadRequest());
        mvc.perform(post(path+"/sessions/generate?count=1").header("Authorization","Bearer access")).andExpect(status().isBadRequest());
        for(String body:List.of("{}","{\"rules\":[null]}","{\"rules\":[]}","{\"rules\":[{\"dayOfWeek\":1.0,\"startTime\":\"09:00\",\"endTime\":\"10:00\"}]}"))
            mvc.perform(put(path+"/schedule").header("Authorization","Bearer access").contentType("application/json").content(body)).andExpect(status().isBadRequest());
        verify(courseRepository,never()).insertSessions(anyLong(),any(),any());
    }
    @Test void scheduleAuthenticationEligibilityAndCors() throws Exception {
        String path="/api/v1/teacher/courses/2";
        for(var request:List.of(get(path+"/schedule"),put(path+"/schedule"),post(path+"/sessions/generate")))
            mvc.perform(request.cookie(new jakarta.servlet.http.Cookie("refresh_token",refresh))).andExpect(status().isUnauthorized());
        for(Role role:List.of(Role.STUDENT,Role.ADMIN)) {
            account(role,true,false);
            for(var request:List.of(get(path+"/schedule"),put(path+"/schedule"),post(path+"/sessions/generate")))
                mvc.perform(request.header("Authorization","Bearer access")).andExpect(status().isForbidden());
        }
        account(Role.TEACHER,true,false);
        doThrow(new TeacherReviewFailure(TeacherReviewFailure.Reason.DENIED)).when(teacherEligibility).requireEligible(1L);
        mvc.perform(get(path+"/schedule").header("Authorization","Bearer access")).andExpect(status().isForbidden());
        mvc.perform(options(path+"/schedule").header("Origin",origin()).header("Access-Control-Request-Method","PUT")
                .header("Access-Control-Request-Headers","authorization,content-type"))
            .andExpect(status().isOk()).andExpect(header().string("Access-Control-Allow-Origin",origin()));
        verifyNoInteractions(courseRepository);
    }
}
