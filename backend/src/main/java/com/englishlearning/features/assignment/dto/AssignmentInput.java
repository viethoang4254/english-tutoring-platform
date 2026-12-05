package com.englishlearning.features.assignment.dto;

import com.englishlearning.common.api.ApiId;
import com.englishlearning.features.course.service.CourseInput;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;
import static com.englishlearning.features.course.service.CourseFailure.invalid;

public record AssignmentInput(String title, String instructions, ApiId sessionId, Instant dueAt,
                              BigDecimal maxScore, UUID requestId) {
    private static final Instant EARLIEST = Instant.parse("0001-01-01T00:00:00Z");
    private static final Instant END_EXCLUSIVE = Instant.parse("+10000-01-01T00:00:00Z");
    private static final BigDecimal MAX_SCORE = new BigDecimal("999.99");

    public AssignmentInput {
        title = CourseInput.text(title, 200, false);
        instructions = instructions == null || instructions.isBlank() ? null : CourseInput.text(instructions, 10_000, true);
        if (sessionId != null && sessionId.value() < 1) throw invalid();
        if (dueAt == null || dueAt.getNano() % 1000 != 0 || dueAt.isBefore(EARLIEST)
                || !dueAt.isBefore(END_EXCLUSIVE)) throw invalid();
        if (maxScore == null || maxScore.signum() <= 0 || maxScore.compareTo(MAX_SCORE) > 0
                || maxScore.stripTrailingZeros().scale() > 2) throw invalid();
    }
}
