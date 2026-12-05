package com.englishlearning.features.assignment.dto;

import com.englishlearning.common.api.ApiId;
import com.englishlearning.features.assignment.service.GoogleDriveLink;
import java.math.BigDecimal;
import java.time.Instant;

public record StudentAssignmentDto(ApiId id, ApiId courseId, ApiId sessionId, String title, String instructions,
                                   Instant dueAt, BigDecimal maxScore, String status, Integer sessionNumber,
                                   String submissionStatus, boolean overdue) {
    public record Grade(BigDecimal score, String feedback, Instant gradedAt) {}
    public record Detail(StudentAssignmentDto assignment, String answer, Instant submittedAt, Grade grade) {
        public String getDriveUrl() { return GoogleDriveLink.sharingUrl(answer); }
    }

    public record SubmittedWork(ApiId studentId, String studentName, String answer, Instant submittedAt, Grade grade) {
        public String getDriveUrl() { return GoogleDriveLink.sharingUrl(answer); }
    }
}
