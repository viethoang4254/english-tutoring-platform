package com.englishlearning.features.assignment.document;

import com.englishlearning.common.api.ApiId;

public record AssignmentDocument(ApiId id, String fileName, String contentType, long fileSize) {
    public record Stored(AssignmentDocument metadata, String object) {}
}
