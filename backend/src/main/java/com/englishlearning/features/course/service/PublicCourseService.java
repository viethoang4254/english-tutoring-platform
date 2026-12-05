package com.englishlearning.features.course.service;

import com.englishlearning.features.course.dto.PublicCourseDto;
import com.englishlearning.features.course.repository.CourseRepository;
import com.englishlearning.features.course.repository.CourseRepository.Offer;
import com.englishlearning.features.paymentaccount.service.BankDirectory;
import com.englishlearning.features.paymentaccount.service.ReceivingFailure;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.englishlearning.features.course.service.CourseFailure.*;

@Service
@Transactional(readOnly=true)
public class PublicCourseService {
    private final CourseRepository courses;
    private final BankDirectory banks;
    private final Clock clock;
    public PublicCourseService(CourseRepository courses,BankDirectory banks,@Qualifier("refreshSessionClock") Clock clock) {
        this.courses=courses;this.banks=banks;this.clock=clock;
    }
    public record Page(List<PublicCourseDto> items,int page,int size,boolean hasNext) {}
    public Page list(int page,int size) { return list(page,size,null); }
    public Page list(int page,int size,Long categoryId) { return list(page,size,categoryId,null); }
    public Page list(int page,int size,Long categoryId,String search) {
        if(page<0 || size<1 || size>100 || (long)page*size>Integer.MAX_VALUE)throw invalid();
        var now=clock.instant();
        if(search!=null && (search.length()>160 || search.indexOf('\0')>=0))throw invalid();
        String terms=search==null?"":Normalizer.normalize(search,Normalizer.Form.NFD)
            .replaceAll("[\u0300-\u036f]","").replace('đ','d').replace('Đ','d').toLowerCase(Locale.ROOT)
            .replaceAll("(?U)\\s+"," ").strip();
        var rows=courses.publicList(page,size,categoryId,terms,now);
        return new Page(rows.stream().limit(size).map(row->publicCourse(row,now)).toList(),page,size,rows.size()>size);
    }
    public PublicCourseDto.Detail get(long id) {
        var now=clock.instant();
        var course=courses.publicFind(id,now).orElseThrow(()->new CourseFailure(Reason.MISSING));
        return new PublicCourseDto.Detail(publicCourse(course,now),courses.rules(id),courses.outline(id));
    }

    public PublicCourseDto publicCourse(Offer offer,Instant now) {
        return offer.course().withEnrollmentOpen(blockedReason(offer,now,false,false)==null);
    }

    // An already-held seat and a pending payment snapshot are relevant only to signed-in checkout.
    public String blockedReason(Offer offer,Instant now,boolean holdsSeat,boolean hasPaymentSnapshot) {
        if(offer.firstStart()==null || !offer.firstStart().isAfter(now))return "COURSE_NOT_ENROLLABLE";
        if(offer.occupied()-(holdsSeat?1:0)>=offer.capacity())return "COURSE_FULL";
        if(!offer.teacherEligible())return "RECEIVING_ACCOUNT_UNAVAILABLE";
        if(!hasPaymentSnapshot) {
            try { banks.require(offer.destinationBin()); }
            catch(ReceivingFailure failure) { return "RECEIVING_ACCOUNT_UNAVAILABLE"; }
        }
        return null;
    }
}
