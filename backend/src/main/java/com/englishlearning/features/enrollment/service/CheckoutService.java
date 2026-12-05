package com.englishlearning.features.enrollment.service;

import com.englishlearning.features.enrollment.dto.CheckoutDto;
import com.englishlearning.features.enrollment.repository.EnrollmentRepository;
import com.englishlearning.features.course.repository.CourseRepository;
import com.englishlearning.features.course.service.PublicCourseService;
import com.englishlearning.features.payment.repository.PaymentRepository;
import com.englishlearning.features.payment.service.PaymentMoney;
import com.englishlearning.features.user.entity.User.Role;
import com.englishlearning.features.user.service.CurrentAccountService;
import java.time.*;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import static com.englishlearning.features.enrollment.service.EnrollmentFailure.Reason.*;

@Service
public class CheckoutService {
    private final EnrollmentRepository enrollments;
    private final CourseRepository courses;
    private final PaymentRepository payments;
    private final CurrentAccountService accounts;
    private final PublicCourseService publicCourses;
    private final Clock clock;
    public CheckoutService(EnrollmentRepository enrollments,CourseRepository courses,PaymentRepository payments,
            CurrentAccountService accounts,PublicCourseService publicCourses,
            @Qualifier("refreshSessionClock") Clock clock) {
        this.enrollments=enrollments;this.courses=courses;this.payments=payments;this.accounts=accounts;
        this.publicCourses=publicCourses;this.clock=clock;
    }
    // Preview must never expire payments, reserve seats or acquire write locks.
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public CheckoutDto get(long student,long courseId) {
        var actor=accounts.findById(student).orElseThrow(()->new EnrollmentFailure(ACCESS_DENIED));
        if(actor.locked() || actor.role()!=Role.STUDENT)throw new EnrollmentFailure(ACCESS_DENIED);
        Instant now=clock.instant();
        var offer=courses.publicFind(courseId,now).orElseThrow(()->new EnrollmentFailure(COURSE_NOT_FOUND));
        var enrollment=enrollments.readForCourse(student,courseId,now).orElse(null);
        var payment=enrollment==null?null:payments.latest(student,enrollment.id().value()).orElse(null);
        boolean pending=payment!=null && payment.status().equals("PENDING") && payment.expiresAt().isAfter(now);
        if(pending && payment.qrPayload()==null)throw new com.englishlearning.features.payment.service.PaymentFailure(
            com.englishlearning.features.payment.service.PaymentFailure.Reason.PAYMENT_LEGACY_UNAVAILABLE);
        var price=pending?CheckoutDto.Price.from(payment):CheckoutDto.Price.from(PaymentMoney.at(offer.price(),now));
        String reason=null;
        if(enrollment!=null) {
            if(!enrollment.status().equals("PENDING"))reason="ENROLLMENT_"+enrollment.status();
            else if(enrollment.reservationExpired())reason="ENROLLMENT_RENEWAL_REQUIRED";
        }
        if(reason==null)reason=publicCourses.blockedReason(offer,now,enrollment!=null,pending);
        return new CheckoutDto(publicCourses.publicCourse(offer,now),courses.rules(courseId),price,
                enrollment,payment==null?null:payment.id(),reason==null,reason,now);
    }
}
