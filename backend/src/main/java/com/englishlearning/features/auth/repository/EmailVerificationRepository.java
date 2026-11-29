package com.englishlearning.features.auth.repository;

import com.englishlearning.features.auth.entity.EmailVerificationCredential;
import java.time.Instant;
import java.util.Optional;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

public interface EmailVerificationRepository extends Repository<EmailVerificationCredential, Long> {
    String PURPOSE_AND_HASH = "((c.purpose='INITIAL_VERIFICATION' and c.secretHash=:initial) or (c.purpose='EMAIL_CHANGE' and c.secretHash=:changeHash))";
    @Query("select c.userId from EmailVerificationCredential c where " + PURPOSE_AND_HASH)
    Optional<Long> findUserId(@Param("initial") String initial, @Param("changeHash") String changeHash);
    @Query("select c from EmailVerificationCredential c where c.userId=:user and " + PURPOSE_AND_HASH)
    Optional<EmailVerificationCredential> findForVerification(@Param("user") Long user,
            @Param("initial") String initial, @Param("changeHash") String changeHash);
    @Query("select max(c.createdAt) from EmailVerificationCredential c where c.userId = :user and c.purpose = 'INITIAL_VERIFICATION'")
    Instant lastIssued(@Param("user") Long user);
    // Retain credential history: the first initial credential is registration, not a resend.
    @Query(value = "SELECT count(*) FROM public.email_verification_credentials WHERE user_id=:user "
            + "AND purpose='INITIAL_VERIFICATION' AND created_at>:since AND id<>(SELECT min(id) "
            + "FROM public.email_verification_credentials WHERE user_id=:user AND purpose='INITIAL_VERIFICATION')", nativeQuery = true)
    long resendCount(@Param("user") Long user, @Param("since") Instant since);
    @Query(value = """
        SELECT count(*)<5 AND count(*) FILTER (WHERE created_at>:minute)=0
        FROM public.email_verification_credentials WHERE user_id=:user
        AND purpose='EMAIL_CHANGE' AND created_at>:day
        """, nativeQuery = true)
    boolean mayIssueChange(@Param("user") long user, @Param("minute") Instant minute, @Param("day") Instant day);
    @org.springframework.data.jpa.repository.Modifying
    @Query("update EmailVerificationCredential c set c.usedAt=:now where c.userId=:user and c.purpose='EMAIL_CHANGE' and c.usedAt is null")
    void invalidateChanges(@Param("user") long user, @Param("now") Instant now);
    EmailVerificationCredential saveAndFlush(EmailVerificationCredential credential);
    void flush();
}
