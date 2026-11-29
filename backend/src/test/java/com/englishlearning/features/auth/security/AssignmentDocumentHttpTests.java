package com.englishlearning.features.auth.security;

import com.englishlearning.common.api.ApiId;
import com.englishlearning.features.assignment.document.AssignmentDocument;
import com.englishlearning.features.assignment.document.AssignmentDocumentStorage;
import com.englishlearning.features.assignment.dto.AssignmentDto;
import com.englishlearning.features.assignment.repository.AssignmentRepository;
import com.englishlearning.features.course.dto.CourseDto;
import com.englishlearning.features.course.service.CourseFailure;
import com.englishlearning.features.user.entity.User.Role;
import com.englishlearning.features.user.service.AccountSnapshot;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.RequestBuilder;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.transaction.support.TransactionSynchronization.*;

@SpringBootTest(properties = {
        "spring.autoconfigure.exclude=org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
        "spring.flyway.enabled=false", "app.security.browser.local-http=false",
        "app.security.browser.allowed-origins=https://frontend.example"})
class AssignmentDocumentHttpTests extends AuthenticationHttpTestSupport {
    private static final String TEACHER = "/api/v1/teacher/courses/40/assignments/60/documents";
    private static final String STUDENT = "/api/v1/student/enrollments/80/assignments/60/documents";
    private static final byte[] PDF = "%PDF-1.7\nstartxref\n0\n%%EOF\n".getBytes(StandardCharsets.US_ASCII);
    private static final String OBJECT = "faca5bf1-56e5-48da-955d-e394156a1f0d.pdf";
    private final AssignmentDocument metadata = new AssignmentDocument(new ApiId(70), "Speaking.pdf", "application/pdf", PDF.length);
    private final AssignmentDocument.Stored stored = new AssignmentDocument.Stored(metadata, OBJECT);
    @MockitoBean AssignmentRepository assignments;
    @MockitoBean AssignmentDocumentStorage storage;

    String origin() { return "https://frontend.example"; }
    String api() { return "https://backend.example"; }
    boolean secure() { return true; }

    private void actor(Role role) {
        var account = new AccountSnapshot(51L, role, false, false, true, role == Role.TEACHER);
        when(decoder.decode("review")).thenReturn(Jwt.withTokenValue("review").header("alg","RS256").subject("51").build());
        when(accounts.findById(51L)).thenReturn(Optional.of(account));
        when(credentials.lockAccountById(51L)).thenReturn(Optional.of(account));
    }
    private void owned() {
        var course = mock(CourseDto.class);
        when(course.status()).thenReturn("PUBLISHED");
        when(courseRepository.find(eq(51L),eq(40L),anyBoolean())).thenReturn(Optional.of(course));
    }
    private AssignmentDto item(String state) {
        return new AssignmentDto(new ApiId(60),new ApiId(40),null,"Speaking",null,now.plusSeconds(3600), BigDecimal.TEN,state);
    }
    private RequestBuilder upload(String path) {
        return multipart(path).file(new MockMultipartFile("file","Speaking.pdf","application/pdf",PDF)).header("Authorization","Bearer review");
    }
    @Test void draftReceivesFirstDocumentAndReplacementKeepsItsId() throws Exception {
        actor(Role.TEACHER);
        owned();
        when(assignments.find(40,60)).thenReturn(Optional.of(item("DRAFT")));
        when(assignments.attach(eq(60L),nullable(Long.class),eq("Speaking.pdf"),eq("application/pdf"),eq((long) PDF.length),anyString())).thenReturn(metadata);
        mvc.perform(upload(TEACHER)).andExpect(status().isCreated()).andExpect(jsonPath("$.id").value("70"));
        when(assignments.documents(60)).thenReturn(List.of(stored));
        mvc.perform(upload(TEACHER)).andExpect(status().isConflict());
        mvc.perform(upload(TEACHER+"/70")).andExpect(status().isOk()).andExpect(jsonPath("$.fileName").value("Speaking.pdf"));
        verify(storage,times(2)).put(endsWith(".pdf"),eq(PDF));
        verify(storage,times(2)).discardAfterTransaction(endsWith(".pdf"),eq(STATUS_ROLLED_BACK));
        verify(storage).discardAfterTransaction(OBJECT,STATUS_COMMITTED);
    }
    @Test void publicationRaceLeavesEarlierMetadataAndRequestsRollbackCleanup() throws Exception {
        actor(Role.TEACHER);
        owned();
        when(assignments.find(40,60)).thenReturn(Optional.of(item("DRAFT")),Optional.of(item("PUBLISHED")));
        mvc.perform(upload(TEACHER)).andExpect(status().isConflict());
        verify(storage).discardAfterTransaction(endsWith(".pdf"),eq(STATUS_ROLLED_BACK));
        verify(assignments,never()).attach(anyLong(),any(),anyString(),anyString(),anyLong(),anyString());
    }
    @Test void uncertainStorageResponseRegistersRollbackCleanupBeforeUploading() throws Exception {
        actor(Role.TEACHER);
        owned();
        when(assignments.find(40,60)).thenReturn(Optional.of(item("DRAFT")));
        doThrow(new CourseFailure(CourseFailure.Reason.DOCUMENT_STORAGE_UNAVAILABLE)).when(storage).put(anyString(),any());
        mvc.perform(upload(TEACHER)).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("DOCUMENT_STORAGE_UNAVAILABLE"));
        var order = inOrder(storage);
        order.verify(storage).discardAfterTransaction(endsWith(".pdf"),eq(STATUS_ROLLED_BACK));
        order.verify(storage).put(endsWith(".pdf"),eq(PDF));
        verify(assignments,never()).attach(anyLong(),any(),anyString(),anyString(),anyLong(),anyString());
    }
    @Test void anonymousWrongRoleForeignTeacherAndPublishedWritesCannotTouchStorage() throws Exception {
        mvc.perform(get(STUDENT)).andExpect(status().isUnauthorized());
        actor(Role.STUDENT);
        mvc.perform(upload(TEACHER)).andExpect(status().isForbidden());
        actor(Role.TEACHER);
        mvc.perform(upload(TEACHER)).andExpect(status().isNotFound());
        owned();
        when(assignments.find(40,60)).thenReturn(Optional.of(item("PUBLISHED")));
        mvc.perform(upload(TEACHER)).andExpect(status().isConflict());
        verifyNoInteractions(storage);
    }
    @Test void onlyStudentsWithEligibleEnrollmentCanDownloadPublishedCourseDocument() throws Exception {
        actor(Role.STUDENT);
        mvc.perform(get(STUDENT+"/70").header("Authorization","Bearer review")).andExpect(status().isForbidden());
        when(enrollmentRepository.paidCourseId(51,80)).thenReturn(Optional.of(40L));
        when(assignments.find(40,60)).thenReturn(Optional.of(item("DRAFT")));
        mvc.perform(get(STUDENT+"/70").header("Authorization","Bearer review")).andExpect(status().isNotFound());
        when(assignments.find(40,60)).thenReturn(Optional.of(item("PUBLISHED")));
        when(assignments.documents(60)).thenReturn(List.of(stored));
        mvc.perform(get(STUDENT).header("Authorization","Bearer review")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value("70")).andExpect(jsonPath("$[0].object").doesNotExist())
                .andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(get(STUDENT+"/71").header("Authorization","Bearer review")).andExpect(status().isNotFound());
        verifyNoInteractions(storage);
        when(storage.read(OBJECT)).thenReturn(PDF);
        mvc.perform(get(STUDENT+"/70").header("Authorization","Bearer review")).andExpect(status().isOk())
                .andExpect(content().bytes(PDF)).andExpect(content().contentType("application/octet-stream"))
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(header().string("X-Content-Type-Options","nosniff"));
    }
    @Test void publishingDocumentOnlyAssignmentRequiresPersistedAttachment() throws Exception {
        actor(Role.TEACHER);
        owned();
        when(assignments.find(40,60)).thenReturn(Optional.of(item("DRAFT")));
        var publish = TEACHER.replace("/documents","/publish");
        mvc.perform(post(publish).header("Authorization","Bearer review")).andExpect(status().isConflict());
        when(assignments.documents(60)).thenReturn(List.of(stored));
        when(assignments.publish(40,60)).thenReturn(item("PUBLISHED"));
        mvc.perform(post(publish).header("Authorization","Bearer review")).andExpect(status().isOk());
    }
}
