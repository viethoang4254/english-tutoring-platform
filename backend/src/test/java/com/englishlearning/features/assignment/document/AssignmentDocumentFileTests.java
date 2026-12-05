package com.englishlearning.features.assignment.document;

import com.englishlearning.features.course.service.CourseFailure;
import java.io.ByteArrayOutputStream;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.zip.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.transaction.support.TransactionSynchronization.*;

class AssignmentDocumentFileTests {
    private static final byte[] PDF = "%PDF-1.7\nstartxref\n0\n%%EOF\n".getBytes(StandardCharsets.US_ASCII);
    private static final String OBJECT = "faca5bf1-56e5-48da-955d-e394156a1f0d.pdf";
    private static final String CONTENT_TYPES = """
            <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
              <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
            </Types>""";
    private static final String DOC = """
            <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
              <w:body><w:p><w:r><w:t>Speaking</w:t></w:r></w:p></w:body>
            </w:document>""";

    private byte[] wordFile(boolean embedded) throws Exception {
        var out = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(out)) {
            var parts = new LinkedHashMap<>(Map.of("[Content_Types].xml",CONTENT_TYPES,"word/document.xml",DOC));
            if (embedded) parts.put("word/embeddings/embedded.bin","ignored");
            for (var part : parts.entrySet()) {
                zip.putNextEntry(new ZipEntry(part.getKey()));
                zip.write(part.getValue().getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return out.toByteArray();
    }
    private AssignmentDocumentFile parse(String name, String type, byte[] bytes) {
        return AssignmentDocumentFile.parse(new MockMultipartFile("file",name,type,bytes));
    }
    @Test void supportsRecognizedPdfAndWordPackagesWithVietnameseNames() throws Exception {
        assertArrayEquals(PDF,parse("Nói tiếng Anh.pdf",AssignmentDocumentFile.PDF,PDF).bytes());
        var docx = wordFile(false);
        assertArrayEquals(docx,parse("Speaking.docx",AssignmentDocumentFile.DOCX,docx).bytes());
    }
    @Test void rejectsInvalidContentNamesSizesAndEmbeddedObjects() throws Exception {
        byte[] embedded = wordFile(true);
        assertThrows(CourseFailure.class,() -> parse("notes.docx",AssignmentDocumentFile.DOCX,embedded));
        assertThrows(CourseFailure.class,() -> parse("notes.docx",AssignmentDocumentFile.DOCX,PDF));
        assertThrows(CourseFailure.class,() -> parse("notes.pdf",AssignmentDocumentFile.DOCX,PDF));
        assertThrows(CourseFailure.class,() -> parse("folder/notes.pdf",AssignmentDocumentFile.PDF,PDF));
        assertThrows(CourseFailure.class,() -> parse("notes.pdf",AssignmentDocumentFile.PDF,new byte[AssignmentDocumentFile.MAX + 1]));
        assertThrows(CourseFailure.class,() -> parse("notes.pdf",AssignmentDocumentFile.PDF,"plain text".getBytes(StandardCharsets.UTF_8)));
    }
    static class StorageFixture extends AssignmentDocumentStorage {
        final List<HttpRequest> requests = new ArrayList<>();
        final boolean publicBucket;
        StorageFixture(boolean publicBucket,String bankBucket) {
            super("https://fixture.supabase.co","fixture",bankBucket,JsonMapper.builder().build());
            this.publicBucket = publicBucket;
        }
        @Override protected CompletableFuture<HttpResponse<byte[]>> send(HttpRequest request, HttpResponse.BodyHandler<byte[]> handler) {
            requests.add(request);
            @SuppressWarnings("unchecked") HttpResponse<byte[]> response = mock(HttpResponse.class);
            when(response.statusCode()).thenReturn(200);
            String metadata = "{\"id\":\"assignment-documents\",\"public\":" + publicBucket + "}";
            when(response.body()).thenReturn(metadata.getBytes(StandardCharsets.UTF_8));
            return CompletableFuture.completedFuture(response);
        }
    }
    @Test void uploadRequiresDedicatedPrivateBucketAndNeverUsesBankBucket() {
        var storage = new StorageFixture(false,"bank-qr");
        storage.put(OBJECT,PDF);
        assertEquals(List.of("GET","POST","GET"),storage.requests.stream().map(HttpRequest::method).toList());
        assertEquals("/storage/v1/object/assignment-documents/"+OBJECT,storage.requests.get(1).uri().getPath());
        assertEquals("application/pdf",storage.requests.get(1).headers().firstValue("Content-Type").orElseThrow());
        var publicBucket = new StorageFixture(true,"bank-qr");
        assertThrows(CourseFailure.class,() -> publicBucket.put(OBJECT,PDF));
        assertEquals(List.of("GET"),publicBucket.requests.stream().map(HttpRequest::method).toList());
        var bankAlias = new StorageFixture(false,"assignment-documents");
        assertThrows(CourseFailure.class,() -> bankAlias.put(OBJECT,PDF));
        assertTrue(bankAlias.requests.isEmpty());
    }
    @Test void rollbackDiscardsNewObjectCommitDiscardsOldAndUncertainOutcomesPreserveBoth() {
        for (int outcome : List.of(STATUS_COMMITTED,STATUS_ROLLED_BACK,STATUS_UNKNOWN)) {
            var storage = spy(new StorageFixture(false,"bank-qr"));
            doNothing().when(storage).delete(anyString());
            TransactionSynchronizationManager.initSynchronization();
            try {
                storage.discardAfterTransaction("new",STATUS_ROLLED_BACK);
                storage.discardAfterTransaction("old",STATUS_COMMITTED);
                TransactionSynchronizationManager.getSynchronizations().forEach(callback -> callback.afterCompletion(outcome));
            } finally { TransactionSynchronizationManager.clearSynchronization(); }
            verify(storage,times(outcome==STATUS_COMMITTED ? 1 : 0)).delete("old");
            verify(storage,times(outcome==STATUS_ROLLED_BACK ? 1 : 0)).delete("new");
        }
    }
}
