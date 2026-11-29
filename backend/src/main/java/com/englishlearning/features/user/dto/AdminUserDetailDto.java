package com.englishlearning.features.user.dto;

import com.englishlearning.common.api.ApiId;
import java.time.Instant;
import java.time.LocalDate;

public record AdminUserDetailDto(ApiId id, String fullName, String email, String role,
        boolean emailVerified, boolean locked, String username, String phone, String address,
        LocalDate dateOfBirth, Instant createdAt, Instant updatedAt, TeacherProfile teacherProfile, String pendingEmail) {
    public record TeacherProfile(String specialization, String teachingExperience, String introduction) {}
}
