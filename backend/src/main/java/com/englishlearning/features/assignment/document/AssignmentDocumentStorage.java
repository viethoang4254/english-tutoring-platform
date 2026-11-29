package com.englishlearning.features.assignment.document;

import com.englishlearning.common.storage.PrivateSupabaseObjects;
import com.englishlearning.features.course.service.CourseFailure;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

@Component
public class AssignmentDocumentStorage extends PrivateSupabaseObjects {
    static final String BUCKET = "assignment-documents";
    public AssignmentDocumentStorage(@Value("${app.assignment-documents.storage-origin:${app.bank-qr.storage-origin:}}") String origin,
            @Value("${app.assignment-documents.service-key:${app.bank-qr.service-key:}}") String key,
            @Value("${app.bank-qr.bucket:}") String bankBucket, JsonMapper json) {
        super(BUCKET.equals(bankBucket) ? "" : origin, BUCKET, key, json, AssignmentDocumentFile.MAX);
    }

    @Override protected String contentType(String extension) {
        return switch (extension) {
            case "pdf" -> AssignmentDocumentFile.PDF;
            case "docx" -> AssignmentDocumentFile.DOCX;
            default -> throw unavailable();
        };
    }
    @Override protected CourseFailure unavailable() { return new CourseFailure(CourseFailure.Reason.DOCUMENT_STORAGE_UNAVAILABLE); }

    public void discardAfterTransaction(String object, int onCompletion) {
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCompletion(int status) {
                        if (status == onCompletion) {
                            try { delete(object); }
                            catch (RuntimeException failure) {
                                org.slf4j.LoggerFactory.getLogger(AssignmentDocumentStorage.class).warn("Private assignment document cleanup deferred");
                            }
                        }
                    }
                });
    }
}
