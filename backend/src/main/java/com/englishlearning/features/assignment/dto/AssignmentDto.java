package com.englishlearning.features.assignment.dto;

import com.englishlearning.common.api.ApiId;
import java.math.BigDecimal;
import java.time.Instant;

public record AssignmentDto(ApiId id, ApiId courseId, ApiId sessionId, String title, String instructions,
                            Instant dueAt, BigDecimal maxScore, String status) {}
