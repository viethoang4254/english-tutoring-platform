package com.englishlearning.features.payment;

import com.englishlearning.EnglishLearningApplication;
import com.englishlearning.features.googlecalendar.CalendarSyncStore;
import com.englishlearning.features.googlecalendar.LessonDeliveryReview;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import com.englishlearning.features.payment.dto.*;
import com.englishlearning.features.payment.service.*;
import com.englishlearning.features.enrollment.service.EnrollmentService;
import com.englishlearning.features.enrollment.service.EnrollmentFailure;
import com.englishlearning.features.paymentaccount.service.ReceivingAccountReviewService;
import java.math.BigDecimal;
import java.sql.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;

@EnabledIfSystemProperty(named="paymentPersistence",matches="true")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ReconciliationPersistenceTests {
    static final Instant START=Instant.parse("2026-11-09T00:00:00Z");
    static final TestClock CLOCK=new TestClock();
    static class TestClock extends Clock {
        volatile Instant now=START;
        public ZoneId getZone(){return ZoneOffset.UTC;}
        public Clock withZone(ZoneId zone){return Clock.fixed(now,zone);}
        public Instant instant(){return now;}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    static class TimeFixture {
        @org.springframework.context.annotation.Bean @org.springframework.context.annotation.Primary
        @org.springframework.beans.factory.annotation.Qualifier("refreshSessionClock")
        Clock reconciliationClock(){return CLOCK;}
    }
    String url,user,password;long course=300;
    ConfigurableApplicationContext context;PaymentService payments;EnrollmentService enrollments;ReconciliationService service;
    void sql(String value)throws Exception{try(var c=DriverManager.getConnection(url,user,password);var s=c.createStatement()){s.execute(value);}}
    String text(String value)throws Exception{try(var c=DriverManager.getConnection(url,user,password);var s=c.createStatement();var r=s.executeQuery(value)){assertTrue(r.next());return r.getString(1);}}
    long count(String query)throws Exception{return Long.parseLong(text(query));}
    @BeforeAll void start()throws Exception {
        String base=System.getenv("PAYMENT_TEST_URL");assertEquals("jdbc:postgresql://127.0.0.1:15442/task022c_payments",base);
        url=base.replace("/task022c_payments","/task022d_reconciliation");user=System.getenv("PAYMENT_TEST_USER");password=System.getenv("PAYMENT_TEST_PASSWORD");assertEquals("task022c_test",user);
        assertEquals(0,count("SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')"));
        assertEquals(16,Flyway.configure().dataSource(url,user,password).cleanDisabled(true).load().migrate().migrationsExecuted);
        sql("INSERT INTO users(id,email,password_hash,full_name,role,email_verified,locked,created_at,updated_at) VALUES (1,'teacher@example.invalid','unused','Teacher','TEACHER',true,false,now(),now()),(2,'admin@example.invalid','unused','Admin','ADMIN',true,false,now(),now()),(3,'student@example.invalid','unused','Student','STUDENT',false,false,now(),now()),(4,'other@example.invalid','unused','Other','STUDENT',true,false,now(),now()),(5,'teacher2@example.invalid','unused','Other Teacher','TEACHER',true,false,now(),now())");
        sql("INSERT INTO teacher_applications(teacher_id,specialization,teaching_experience,introduction,status,submitted_at,reviewed_at,reviewed_by,created_at,updated_at) VALUES (1,'Test','Test','Test','APPROVED',now(),now(),2,now(),now()),(5,'Test','Test','Test','APPROVED',now(),now(),2,now(),now())");
        sql("INSERT INTO course_categories(id,name,created_at,updated_at) VALUES (100,'Reconciliation',now(),now())");
        var props=new HashMap<String,Object>();props.put("spring.datasource.url",url);props.put("spring.datasource.username",user);props.put("spring.datasource.password",password);
        props.put("spring.flyway.enabled",false);props.put("spring.jpa.hibernate.ddl-auto","validate");props.put("spring.sql.init.mode","never");
        props.put("spring.datasource.hikari.maximum-pool-size",4);props.put("spring.datasource.hikari.connection-init-sql","SET lock_timeout TO '5s'");
        byte[] key=new byte[32];new java.security.SecureRandom().nextBytes(key);props.put("app.security.password-reset.hmac-secret",Base64.getEncoder().encodeToString(key));
        context=new SpringApplicationBuilder(EnglishLearningApplication.class,TimeFixture.class).web(WebApplicationType.NONE)
            .initializers(c->c.getEnvironment().getPropertySources().addFirst(new MapPropertySource("isolated-reconciliation",props))).run();
        payments=context.getBean(PaymentService.class);enrollments=context.getBean(EnrollmentService.class);service=context.getBean(ReconciliationService.class);
        account(200,"00123456");
    }
    void account(long id,String number)throws Exception { account(id,number,1); }
    void account(long id,String number,long teacher)throws Exception {
        String key=UUID.randomUUID().toString();
        sql("INSERT INTO teacher_payment_accounts(id,teacher_id,bank_code,bank_bin,bank_name,account_number,account_holder_name,provider,status,review_status,qr_object,qr_sha256,qr_size,submission_key,request_sha256,created_at,updated_at) VALUES ("+id+","+teacher+",'VCB','970436','Bank','"+number+"','Teacher','VIETQR','INACTIVE','PENDING','"+key+".png',repeat('a',64),100,'"+key+"',repeat('b',64),now(),now())");
        context.getBean(ReceivingAccountReviewService.class).review(2,id,true,null);
    }
    @AfterAll void close(){if(context!=null)context.close();}
    @BeforeEach void fixture()throws Exception {
        CLOCK.now=START;createCourse(1);
    }
    void createCourse(long owner)throws Exception {
        course++;
        sql("UPDATE users SET locked=false,email_verified=true WHERE id IN (1,5)");sql("UPDATE users SET locked=false WHERE id IN (3,4)");
        sql("INSERT INTO courses(id,teacher_id,category_id,name,description,tuition,currency,min_students,max_students,planned_start_date,timezone,session_count,status,created_at,updated_at) VALUES ("+course+","+owner+",100,'Reconcile','Fixture',101,'VND',1,1,current_date,'Asia/Ho_Chi_Minh',1,'PUBLISHED',now(),now())");
        sql("INSERT INTO sessions(course_id,session_number,scheduled_start_at,scheduled_end_at,status,created_at,updated_at) VALUES ("+course+",1,'"+START.plusSeconds(3600)+"','"+START.plusSeconds(7200)+"','SCHEDULED',now(),now())");
    }
    PaymentDto create(long student){return payments.create(student,enrollments.create(student,course).enrollment().id().value()).payment();}
    ReconciliationEvidence evidence(PaymentDto p){return new ReconciliationEvidence(p.bankBin(),p.accountNumber(),UUID.randomUUID().toString(),START,new BigDecimal(p.finalAmount()),"VND",p.transferReference(),p.transferReference(),true);}
    ReconciliationAttempt decide(PaymentDto p,ReconciliationEvidence e,boolean late){return service.decide(1,course,p.id().value(),e,late);}
    long audits(PaymentDto p)throws Exception{return count("SELECT count(*) FROM payment_reconciliation_attempts WHERE payment_id="+p.id().value());}
    String state(PaymentDto p)throws Exception{return text("SELECT p.status||'/'||e.status FROM payments p JOIN enrollments e ON e.id=p.enrollment_id WHERE p.id="+p.id().value());}
    String snapshot(PaymentDto p)throws Exception{return text("SELECT to_jsonb(p)-'status'-'updated_at'-'confirmed_at' FROM payments p WHERE id="+p.id().value());}
    @Test void calendarProjectionFollowsPaidAccessOwnershipAndSchedule() throws Exception {
        var sync=context.getBean(com.englishlearning.features.googlecalendar.CalendarSyncStore.class);
        var payment=create(3);
        String session="SELECT id FROM sessions WHERE course_id="+course;
        String events=" FROM user_session_calendar_events m JOIN personal_google_calendars d ON d.id=m.destination WHERE m.session_id=("+session+")";
        sql("UPDATE sessions SET scheduled_start_at='2099-04-01 09:00:00+07',scheduled_end_at='2099-04-01 10:00:00+07' WHERE course_id="+course);
        sql("UPDATE users SET email_verified=true WHERE id=3");
        try {
            sql("INSERT INTO google_calendar_connections(user_id,google_subject,google_email,granted_scopes,refresh_ciphertext,key_id,status,connected_at) SELECT id,'subject-'||id,email,'synthetic','synthetic','test','CONNECTED',now() FROM users WHERE id IN (1,3,4,5)");
            sync.project(true);
            assertEquals(1,count("SELECT count(*)"+events+" AND wanted AND d.user_id=1"));
            assertEquals(0,count("SELECT count(*)"+events+" AND d.user_id IN (3,4,5)"));
            String teacherMapping=" WHERE destination=(SELECT id FROM personal_google_calendars WHERE user_id=1) AND session_id=("+session+")";
            // A historical Student grant and already-queued mapping must stay dormant, including tombstones.
            sql("INSERT INTO personal_google_calendars(user_id,google_subject,calendar_id,provisioning) VALUES (3,'subject-3','legacy-student','READY')");
            sql("INSERT INTO user_session_calendar_events(destination,session_id,wanted) SELECT d.id,("+session+"),false FROM personal_google_calendars d WHERE d.user_id=3");
            assertNull(sync.claim());
            assertEquals("SUCCESS",decide(payment,evidence(payment),false).outcome());
            sync.project(true);
            assertEquals(0,count("SELECT count(*)"+events+" AND wanted AND d.user_id=3"));
            assertEquals(1,count("SELECT revision"+events+" AND d.user_id=3"));
            String event=text("SELECT event_id"+events+" AND d.user_id=1");
            sql("UPDATE sessions SET scheduled_start_at=scheduled_start_at+interval '1 day',scheduled_end_at=scheduled_end_at+interval '1 day' WHERE course_id="+course);
            sync.project(true);sync.project(true);
            assertEquals(event,text("SELECT event_id"+events+" AND d.user_id=1"));
            assertEquals("student@example.invalid",text("SELECT desired->'attendees'->>0"+events+" AND d.user_id=1"));
            sql("UPDATE personal_google_calendars SET calendar_id='teacher-fixture',provisioning='READY' WHERE user_id=1");
            verifyReminderUpgrade(sync,session,teacherMapping,event);
            sql("UPDATE users SET locked=true WHERE id=3");sync.project(true);
            assertEquals("[]",text("SELECT desired->'attendees'"+events+" AND d.user_id=1"));
            sql("UPDATE users SET locked=false WHERE id=3");sync.project(true);
            assertEquals("student@example.invalid",text("SELECT desired->'attendees'->>0"+events+" AND d.user_id=1"));
            sql("UPDATE enrollments SET status='CANCELLED' WHERE id="+payment.enrollmentId().value());sync.project(true);
            assertEquals("[]",text("SELECT desired->'attendees'"+events+" AND d.user_id=1"));
            sql("UPDATE enrollments SET status='ACTIVE' WHERE id="+payment.enrollmentId().value());sync.project(true);
            sql("UPDATE courses SET status='CANCELLED' WHERE id="+course);sync.project(true);
            assertEquals(0,count("SELECT count(*)"+events+" AND wanted"));
            sql("UPDATE courses SET status='PUBLISHED' WHERE id="+course);sync.project(true);
            assertEquals(1,count("SELECT count(*)"+events+" AND wanted"));
            sql("UPDATE sessions SET status='CANCELLED' WHERE course_id="+course);sync.project(true);
            assertEquals(0,count("SELECT count(*)"+events+" AND wanted"));
            assertEquals("CONFIRMED/ACTIVE",state(payment));
        } finally {
            sql("DELETE FROM user_session_calendar_events");sql("DELETE FROM personal_google_calendars");
            sql("DELETE FROM google_calendar_connections");
            sql("UPDATE users SET locked=false,email_verified=false WHERE id=3");
        }
    }

    private void verifyReminderUpgrade(com.englishlearning.features.googlecalendar.CalendarSyncStore sync,
                                      String session,String mapping,String originalEvent) throws Exception {
        String row=" FROM user_session_calendar_events"+mapping;
        long prior=count("SELECT revision"+row);
        // Simulate a future event that was successfully delivered by the previous release.
        sql("UPDATE user_session_calendar_events SET applied_revision=revision,last_success=now()"+mapping);
        sync.project(true);
        sync.project(true);
        assertEquals(prior+1,count("SELECT revision"+row));
        assertEquals(originalEvent,text("SELECT event_id"+row));
        // Claim this fixture first even when another course also has a pending delivery.
        sql("UPDATE user_session_calendar_events SET next_attempt='-infinity'"+mapping);
        var job=sync.claim();
        assertNotNull(job);
        assertTrue(sync.current(job));
        sync.finish(job,"PROVIDER_UNAVAILABLE",false,0);
        sync.project(true);
        assertEquals(8,count("SELECT attempts"+row));
        assertEquals(0,count("SELECT count(*)"+row+" AND desired->>'popupMinutes' IS NOT NULL"));
        sync.retry(1);
        sql("UPDATE user_session_calendar_events SET next_attempt='-infinity'"+mapping);
        job=sync.claim();
        assertNotNull(job);
        assertTrue(sync.current(job));
        sync.finish(job,null,false,0);
        sql("INSERT INTO calendar_sync_changes(entity,entity_id) VALUES ('session',("+session+"))");
        sync.project(true);
        sync.project(true);
        assertEquals("15",text("SELECT desired->>'popupMinutes'"+row));
        assertEquals(prior+1,count("SELECT revision"+row));
        assertEquals(prior+1,count("SELECT applied_revision"+row));
        assertEquals(originalEvent,text("SELECT event_id"+row));
    }
    @Test void recipientReviewProjectsOnlyTheApprovedLessonAndLeavesGlobalQueueUntouched() throws Exception {
        var payment=create(3);
        assertEquals("SUCCESS",decide(payment,evidence(payment),false).outcome());
        var tx=new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
        var db=context.getBean(JdbcTemplate.class);
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            db.update("UPDATE users SET email_verified=true WHERE id=3");
            db.update("UPDATE courses SET session_count=2 WHERE id=?",course);
            db.update("UPDATE sessions SET scheduled_start_at=now()+interval '2 days',scheduled_end_at=now()+interval '2 days 1 hour' WHERE course_id=?",course);
            db.update("""
                INSERT INTO sessions(course_id,session_number,scheduled_start_at,scheduled_end_at,status,created_at,updated_at)
                VALUES (?,2,now()+interval '3 days',now()+interval '3 days 1 hour','SCHEDULED',now(),now())
                """,course);
            var sessions=db.queryForList("SELECT id FROM sessions WHERE course_id=? ORDER BY session_number",Long.class,course);
            assertScopedCalendarProjection(db,1,course,3,sessions.get(0),sessions.get(1));
        });
    }

    static void assertScopedCalendarProjection(JdbcTemplate db,long teacher,long course,
                                               long student,long selected,long sibling){
        assertTrue(TransactionSynchronizationManager.isActualTransactionActive());
        String organizer="scoped-teacher@example.invalid";
        String recipient=db.queryForObject("SELECT email FROM users WHERE id=?",String.class,student);
        db.update("""
            INSERT INTO google_calendar_connections(user_id,google_subject,google_email,granted_scopes,refresh_ciphertext,key_id,status,connected_at)
            VALUES (?,'scope-fixture',?,'fixture-scope','fixture-ciphertext','fixture-key','CONNECTED',now())
            """,teacher,organizer);
        var beans=new StaticListableBeanFactory();
        beans.addBean("jdbc",db);
        var scoped=new CalendarSyncStore(
                beans.getBeanProvider(JdbcTemplate.class));
        var scope=new LessonDeliveryReview(teacher,course,selected,student,organizer,recipient);
        var queue=db.queryForList("SELECT id FROM calendar_sync_changes ORDER BY id",Long.class);
        assertFalse(queue.isEmpty());
        for(var mismatch:List.of(
                new LessonDeliveryReview(11,1,3,2,organizer,recipient),
                new LessonDeliveryReview(teacher,course+10000,selected,student,organizer,recipient),
                new LessonDeliveryReview(teacher+10000,course,selected,student,organizer,recipient),
                new LessonDeliveryReview(teacher,course,selected+10000,student,organizer,recipient),
                new LessonDeliveryReview(teacher,course,selected,student+10000,organizer,recipient),
                new LessonDeliveryReview(teacher,course,selected,student,organizer,"other@example.invalid"))){
            assertFalse(mismatch.eligible(db));
            ReflectionTestUtils.setField(scoped,"review",mismatch);
            scoped.project(true);
        }
        assertEquals(0,db.queryForObject("SELECT count(*) FROM personal_google_calendars WHERE user_id=? AND google_subject='scope-fixture'",Integer.class,teacher));
        ReflectionTestUtils.setField(scoped,"review",scope);
        assertTrue(scope.eligible(db));
        scoped.project(true);
        UUID destination=db.queryForObject("SELECT id FROM personal_google_calendars WHERE user_id=? AND google_subject='scope-fixture'",UUID.class,teacher);
        assertEquals(List.of(selected),db.queryForList("SELECT session_id FROM user_session_calendar_events WHERE destination=?",Long.class,destination));
        assertEquals(recipient,db.queryForObject("SELECT desired->'attendees'->>0 FROM user_session_calendar_events WHERE destination=?",String.class,destination));
        db.update("UPDATE personal_google_calendars SET calendar_id='scope-fixture-calendar',provisioning='READY' WHERE id=?",destination);
        db.update("""
            INSERT INTO user_session_calendar_events(destination,session_id,wanted,attempts,failure,next_attempt)
            VALUES (?,?,false,8,'INVITATIONS_DISABLED','-infinity')
            """,destination,sibling);
        var job=scoped.claim();
        assertNotNull(job);
        // claim returns an internal job type. Verify the actual leased mapping through its durable row.
        assertEquals(List.of(selected),db.queryForList("SELECT session_id FROM user_session_calendar_events WHERE destination=? AND lease IS NOT NULL",Long.class,destination));
        assertNull(scoped.claim());
        scoped.project(true);
        assertEquals(8,db.queryForObject("SELECT attempts FROM user_session_calendar_events WHERE destination=? AND session_id=?",Integer.class,destination,sibling));
        assertEquals(1,db.queryForObject("SELECT revision FROM user_session_calendar_events WHERE destination=? AND session_id=?",Integer.class,destination,selected));
        assertEquals(queue,db.queryForList("SELECT id FROM calendar_sync_changes ORDER BY id",Long.class));
    }

    @Test void teacherInvitationSnapshotUsesPaidOwnedCourseWithoutStudentOAuth() throws Exception {
        var sync=context.getBean(com.englishlearning.features.googlecalendar.CalendarSyncStore.class);
        var payment=create(3);
        sql("UPDATE sessions SET scheduled_start_at=now()+interval '2 days',scheduled_end_at=now()+interval '3 days' WHERE course_id="+course);
        sql("UPDATE users SET email_verified=true WHERE id=3");
        try {
            sql("INSERT INTO google_calendar_connections(user_id,google_subject,google_email,granted_scopes,refresh_ciphertext,key_id,status,connected_at) SELECT id,'subject-'||id,email,'synthetic','synthetic','test','CONNECTED',now() FROM users WHERE id IN (1,5)");
            String mapping=" FROM user_session_calendar_events WHERE session_id=(SELECT id FROM sessions WHERE course_id="+course+")";
            assertThrows(com.englishlearning.features.googlecalendar.GoogleFailure.class,()->sync.requestInvitations(5,course));
            assertThrows(com.englishlearning.features.googlecalendar.GoogleFailure.class,()->sync.courseOverview(5,course));
            assertEquals(0,sync.courseOverview(1,course).eligibleStudents());
            assertEquals(1,sync.courseOverview(1,course).sessions().size());
            // Enabling invitations on an already projected calendar requires no click or new outbox row.
            sync.project(false);
            assertEquals(0,count("SELECT count(*) FROM calendar_invitation_courses WHERE course_id="+course));
            sync.project(true);
            assertEquals("[]",text("SELECT desired->'attendees'"+mapping));
            String event=text("SELECT event_id"+mapping);
            sql("UPDATE user_session_calendar_events SET failure='INVITATIONS_DISABLED',attempts=8 WHERE session_id=(SELECT id FROM sessions WHERE course_id="+course+")");
            sync.project(false);
            assertEquals(8,count("SELECT attempts"+mapping));
            sync.project(true);
            assertEquals(0,count("SELECT attempts"+mapping));
            sql("UPDATE personal_google_calendars SET calendar_id='teacher-managed@example.invalid',provisioning='READY' WHERE user_id=1");
            assertEquals("SUCCESS",decide(payment,evidence(payment),false).outcome());
            sync.project(true);
            assertEquals("student@example.invalid",text("SELECT desired->'attendees'->>0"+mapping));
            assertEquals(1,count("SELECT jsonb_array_length(desired->'attendees')"+mapping));
            long paidCourse=course;
            createCourse(1);
            sql("UPDATE sessions SET scheduled_start_at=now()+interval '2 days',scheduled_end_at=now()+interval '3 days' WHERE course_id="+course);
            sync.project(true);
            assertEquals("[]",text("SELECT desired->'attendees' FROM user_session_calendar_events WHERE session_id=(SELECT id FROM sessions WHERE course_id="+course+")"));
            long otherCourse=course;
            course=paidCourse;
            long revision=count("SELECT revision"+mapping);
            var pool=Executors.newFixedThreadPool(2);
            var go=new CountDownLatch(1);
            Callable<Void> request=()->{go.await();sync.requestInvitations(1,paidCourse);return null;};
            try{
                var one=pool.submit(request);var two=pool.submit(request);go.countDown();
                one.get(10,TimeUnit.SECONDS);two.get(10,TimeUnit.SECONDS);
            }finally{go.countDown();pool.shutdownNow();}
            sync.project(true);
            assertEquals(event,text("SELECT event_id"+mapping));
            assertEquals(revision,count("SELECT revision"+mapping));
            assertEquals(1,sync.invitationStatus(1,course).pending());
            assertEquals(1,sync.courseOverview(1,course).eligibleStudents());
            assertEquals("PENDING",sync.courseOverview(1,course).sessions().get(0).syncState());
            assertEquals(0,sync.invitationStatus(1,course).synchronizedSessions());
            sql("UPDATE enrollments SET status='CANCELLED' WHERE id="+payment.enrollmentId().value());
            sync.project(true);
            assertEquals("[]",text("SELECT desired->'attendees'"+mapping));
            sql("UPDATE enrollments SET status='ACTIVE' WHERE id="+payment.enrollmentId().value());
            // Drop only the disposable invalidation to exercise the bounded periodic fallback.
            sql("DELETE FROM calendar_sync_changes WHERE entity='user' AND entity_id=3");
            sql("UPDATE calendar_invitation_courses SET next_review=now() WHERE course_id="+course);
            sync.project(true);
            assertEquals("student@example.invalid",text("SELECT desired->'attendees'->>0"+mapping));
            sql("UPDATE sessions SET scheduled_start_at=scheduled_start_at+interval '1 hour' WHERE course_id="+course);
            sync.project(true);
            assertEquals(event,text("SELECT event_id"+mapping));
            sql("UPDATE sessions SET status='CANCELLED' WHERE course_id="+course);
            sync.project(true);assertEquals(0,count("SELECT count(*)"+mapping+" AND wanted"));
            sql("UPDATE sessions SET status='SCHEDULED' WHERE course_id="+course);
            sync.project(true);assertEquals(event,text("SELECT event_id"+mapping));
            sql("UPDATE courses SET status='CANCELLED' WHERE id="+course);
            sync.project(true);assertEquals(0,count("SELECT count(*)"+mapping+" AND wanted"));
            var google=context.getBean(com.englishlearning.features.googlecalendar.GoogleStore.class);
            assertEquals(Boolean.TRUE,google.transaction(()->{google.lock(1);return google.cleanupPending(1,"subject-1");}));
            sql("UPDATE google_calendar_connections SET status='RECONNECT_REQUIRED',refresh_ciphertext=NULL,key_id=NULL WHERE user_id=1");
            sql("UPDATE google_calendar_connections SET status='CONNECTED',refresh_ciphertext='synthetic',key_id='test' WHERE user_id=1");
            sync.project(true);
            assertEquals(Boolean.TRUE,google.transaction(()->{google.lock(1);return google.cleanupPending(1,"subject-1");}));
            assertEquals(0,count("SELECT count(*) FROM user_session_calendar_events WHERE invitation_course_id="+otherCourse+" AND wanted"));
            // Fixtures have no provider. Model completed tombstones, then verify a new
            // opt-in with no future sessions still requires two distinct disconnect actions.
            sql("UPDATE user_session_calendar_events SET applied_revision=revision WHERE invitation_course_id IS NOT NULL AND NOT wanted");
            assertEquals(Boolean.FALSE,google.transaction(()->{google.lock(1);return google.cleanupPending(1,"subject-1");}));
            sql("UPDATE sessions SET status='CANCELLED' WHERE course_id="+otherCourse);
            sync.requestInvitations(1,otherCourse);
            assertEquals(Boolean.TRUE,google.transaction(()->{google.lock(1);return google.cleanupPending(1,"subject-1");}));
            assertTrue(google.cleaning(1,"subject-1"));
            assertEquals(Boolean.FALSE,google.transaction(()->{google.lock(1);return google.cleanupPending(1,"subject-1");}));
            course=otherCourse;
        } finally {
            sql("DELETE FROM user_session_calendar_events");sql("DELETE FROM personal_google_calendars");
            sql("DELETE FROM google_calendar_connections");sql("UPDATE users SET email_verified=false WHERE id=3");
        }
    }
    @Test void onTimeActivationSnapshotsHistoryAndNoProviderEvidence()throws Exception {
        var p=create(3);String snapshot=snapshot(p);
        long enrollment=p.enrollmentId().value();
        sql("UPDATE courses SET meet_url='https://meet.google.com/abc-defg-hij' WHERE id="+course);
        assertEquals(p.id().value(),payments.latestId(3,enrollment).orElseThrow().longValue());
        assertThrows(EnrollmentFailure.class,()->enrollments.courseAccess(3,enrollment));
        var a=decide(p,evidence(p),false);
        assertEquals("https://meet.google.com/abc-defg-hij",enrollments.courseAccess(3,enrollment));
        assertThrows(EnrollmentFailure.class,()->enrollments.courseAccess(4,enrollment));
        assertThrows(PaymentFailure.class,()->payments.latestId(4,enrollment));
        assertEquals("SUCCESS",a.outcome());assertTrue(a.allocated());assertEquals("CONFIRMED/ACTIVE",state(p));assertEquals(snapshot,snapshot(p));
        assertEquals(1,audits(p));assertEquals(1,service.history(1,course,p.id().value(),0,20).items().size());
        assertEquals(0,count("SELECT count(*) FROM payment_transactions"));
        assertEquals("23514",assertThrows(SQLException.class,()->sql("UPDATE payment_reconciliation_attempts SET outcome='FAILED' WHERE id="+a.id().value())).getSQLState());
        assertEquals("23514",assertThrows(SQLException.class,()->sql("DELETE FROM payment_reconciliation_attempts WHERE id="+a.id().value())).getSQLState());
        assertEquals("23514",assertThrows(SQLException.class,()->sql("UPDATE payments SET final_amount=999 WHERE id="+p.id().value())).getSQLState());
    }
    @Test void mismatchesAndFalseAttestationPersistWithoutActivation()throws Exception {
        var p=create(3);var e=evidence(p);
        var bad=List.of(
            new ReconciliationEvidence(e.bankBin(),e.accountNumber(),e.bankTransactionReference(),START,new BigDecimal("100"),"VND",e.transferDescription(),e.transferReference(),true),
            new ReconciliationEvidence(e.bankBin(),e.accountNumber(),e.bankTransactionReference(),START,e.observedAmount(),"USD",e.transferDescription(),e.transferReference(),true),
            new ReconciliationEvidence(e.bankBin(),"999999",e.bankTransactionReference(),START,e.observedAmount(),"VND",e.transferDescription(),e.transferReference(),true),
            new ReconciliationEvidence(e.bankBin(),e.accountNumber(),e.bankTransactionReference(),START,e.observedAmount(),"VND","wrong",e.transferReference(),true),
            new ReconciliationEvidence(e.bankBin(),e.accountNumber(),e.bankTransactionReference(),START.plusSeconds(1),e.observedAmount(),"VND",e.transferDescription(),e.transferReference(),true),
            new ReconciliationEvidence(e.bankBin(),e.accountNumber(),e.bankTransactionReference(),START,e.observedAmount(),"VND",e.transferDescription(),e.transferReference(),false));
        for(var input:bad)assertEquals("FAILED",decide(p,input,false).outcome());
        assertEquals(6,audits(p));assertEquals("PENDING/PENDING",state(p));assertEquals("SUCCESS",decide(p,e,false).outcome());assertEquals(7,audits(p));
    }
    @Test void duplicateConfirmationIsAuditedReplay()throws Exception {
        var p=create(3);var e=evidence(p);var first=decide(p,e,false);var second=decide(p,e,false);
        assertEquals("SUCCESS",second.outcome());assertFalse(second.allocated());assertEquals(first.id(),second.replayOf());assertEquals(2,audits(p));
        assertEquals(1,count("SELECT count(*) FROM payment_reconciliation_attempts WHERE payment_id="+p.id().value()+" AND allocated"));
    }
    @Test void bankTransactionCannotConfirmTwoPayments()throws Exception {
        sql("UPDATE courses SET max_students=2 WHERE id="+course);var p=create(3);var q=create(4);var e=evidence(p);decide(p,e,false);
        var reused=new ReconciliationEvidence(q.bankBin(),q.accountNumber(),e.bankTransactionReference(),START,new BigDecimal(q.finalAmount()),"VND",q.transferReference(),q.transferReference(),true);
        assertEquals("BANK_TRANSACTION_ALREADY_ALLOCATED",decide(q,reused,false).failureReason());assertEquals("PENDING/PENDING",state(q));
    }
    @Test void lateReconciliationReacquiresSeatWithoutRenewing()throws Exception {
        var p=create(3);CLOCK.now=p.expiresAt();
        assertEquals("LATE_RECONCILIATION_REQUIRED",decide(p,evidence(p),false).failureReason());
        CLOCK.now=p.expiresAt().plusSeconds(1);var e=evidence(p);
        var lateTransfer=new ReconciliationEvidence(e.bankBin(),e.accountNumber(),e.bankTransactionReference(),CLOCK.now,e.observedAmount(),e.currency(),e.transferDescription(),e.transferReference(),true);
        assertEquals("SUCCESS",decide(p,lateTransfer,true).outcome());assertEquals("CONFIRMED/ACTIVE",state(p));
        assertEquals(p.expiresAt().toString(),payments.get(3,p.id().value()).expiresAt().toString());
    }
    @Test void noSeatFailureIsDurableAndSameEvidenceCanRetry()throws Exception {
        var p=create(3);var e=evidence(p);CLOCK.now=p.expiresAt();var other=enrollments.create(4,course).enrollment();
        assertEquals("MANUAL_RESOLUTION_REQUIRED_NO_CAPACITY",decide(p,e,true).failureReason());assertEquals(1,audits(p));
        assertFalse(state(p).contains("ACTIVE"));enrollments.cancel(4,other.id().value());
        assertEquals("SUCCESS",decide(p,e,true).outcome());assertEquals(2,audits(p));
    }
    @Test void newerPendingObligationIsUntouchedThenExpiredConflictCanRetry()throws Exception {
        var old=create(3);var e=evidence(old);CLOCK.now=old.expiresAt();enrollments.renew(3,old.enrollmentId().value());var newer=payments.create(3,old.enrollmentId().value()).payment();
        String before=snapshot(newer);assertEquals("CONFLICTING_PAYMENT",decide(old,e,true).failureReason());assertEquals(before,snapshot(newer));assertEquals("PENDING/PENDING",state(newer));
        CLOCK.now=newer.expiresAt();
        assertEquals("EXPIRED",payments.get(3,newer.id().value()).status());
        assertEquals("PENDING/PENDING",state(newer));
        assertEquals("SUCCESS",decide(old,e,true).outcome());assertEquals("EXPIRED/ACTIVE",state(newer));
    }
    @Test void newerConfirmedObligationPreventsOldConfirmation()throws Exception {
        var old=create(3);CLOCK.now=old.expiresAt();enrollments.renew(3,old.enrollmentId().value());var newer=payments.create(3,old.enrollmentId().value()).payment();
        var e=evidence(newer);e=new ReconciliationEvidence(e.bankBin(),e.accountNumber(),e.bankTransactionReference(),CLOCK.now,e.observedAmount(),e.currency(),e.transferDescription(),e.transferReference(),true);
        assertEquals("SUCCESS",decide(newer,e,false).outcome());assertEquals("CONFLICTING_PAYMENT",decide(old,evidence(old),true).failureReason());assertEquals("EXPIRED/ACTIVE",state(old));
    }
    @Test void courseCutoffAndCancelledEnrollmentCannotActivate()throws Exception {
        var p=create(3);CLOCK.now=START.plusSeconds(3600);assertEquals("COURSE_NOT_ELIGIBLE",decide(p,evidence(p),true).failureReason());
        enrollments.cancel(3,p.enrollmentId().value());assertEquals("ENROLLMENT_NOT_PENDING",decide(p,evidence(p),true).failureReason());
        assertEquals("EXPIRED/CANCELLED",state(p));
    }
    @Test void ownershipAndEligibilityAreEnforced()throws Exception {
        var p=create(3);
        for(long actor:new long[]{2,3,5})assertThrows(PaymentFailure.class,()->service.decide(actor,course,p.id().value(),evidence(p),false));
        assertThrows(PaymentFailure.class,()->service.detail(5,course,p.id().value()));assertEquals(0,audits(p));
        sql("UPDATE users SET locked=true WHERE id=3");assertEquals("STUDENT_INELIGIBLE",decide(p,evidence(p),false).failureReason());
        sql("UPDATE users SET locked=true WHERE id=1");assertThrows(PaymentFailure.class,()->decide(p,evidence(p),false));assertEquals(1,audits(p));
    }
    @Test void accountReplacementDoesNotRedirectHistoricalPayment()throws Exception {
        var p=create(3);String before=snapshot(p);account(900,"00987654");
        assertEquals("SUCCESS",decide(p,evidence(p),false).outcome());assertEquals(before,snapshot(p));
        assertEquals(p.accountNumber(),service.detail(1,course,p.id().value()).accountNumber());
    }
    @Test void failureAfterPaymentUpdateRollsBackBothTransitions()throws Exception {
        var p=create(3);
        sql("CREATE FUNCTION test_reconciliation_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status='ACTIVE' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END; $$");
        sql("CREATE TRIGGER test_reconciliation_abort BEFORE UPDATE ON enrollments FOR EACH ROW EXECUTE FUNCTION test_reconciliation_abort()");
        try {assertThrows(RuntimeException.class,()->decide(p,evidence(p),false));assertEquals("PENDING/PENDING",state(p));assertEquals(0,audits(p));}
        finally {sql("DROP TRIGGER test_reconciliation_abort ON enrollments");sql("DROP FUNCTION test_reconciliation_abort()");}
    }
    @Test void concurrentConfirmationsAllocateExactlyOnce()throws Exception {
        var p=create(3);var e=evidence(p);var results=race(()->decide(p,e,false),()->decide(p,e,false));
        assertTrue(results.stream().allMatch(a->a.outcome().equals("SUCCESS")));assertEquals(1,results.stream().filter(ReconciliationAttempt::allocated).count());
        assertEquals(2,audits(p));assertEquals("CONFIRMED/ACTIVE",state(p));
    }
    @Test void failedAuditInsertRollsBackSuccessfulStateChanges()throws Exception {
        var p=create(3);
        sql("CREATE FUNCTION test_audit_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture audit rollback'; END; $$");
        sql("CREATE TRIGGER test_audit_abort BEFORE INSERT ON payment_reconciliation_attempts FOR EACH ROW EXECUTE FUNCTION test_audit_abort()");
        try {assertThrows(RuntimeException.class,()->decide(p,evidence(p),false));assertEquals("PENDING/PENDING",state(p));assertEquals(0,audits(p));}
        finally {sql("DROP TRIGGER test_audit_abort ON payment_reconciliation_attempts");sql("DROP FUNCTION test_audit_abort()");}
        assertEquals("SUCCESS",decide(p,evidence(p),false).outcome());
    }
    @Test void databaseEnforcesSuccessfulAllocationUniqueness()throws Exception {
        var p=create(3);decide(p,evidence(p),false);
        String duplicate="INSERT INTO payment_reconciliation_attempts(payment_id,teacher_id,bank_bin,account_number,bank_transaction_reference,received_at,observed_amount,currency,transfer_description,transfer_reference,attested,late,attempted_at,outcome,failure_reason,allocated,replay_of) SELECT payment_id,teacher_id,bank_bin,account_number,bank_transaction_reference,received_at,observed_amount,currency,transfer_description,transfer_reference,attested,late,attempted_at,outcome,failure_reason,allocated,replay_of FROM payment_reconciliation_attempts WHERE payment_id="+p.id().value();
        assertEquals("23505",assertThrows(SQLException.class,()->sql(duplicate)).getSQLState());assertEquals(1,audits(p));
    }
    @Test void normalizationIsConservativeAndQueuePaginationIsStable()throws Exception {
        sql("UPDATE courses SET max_students=2 WHERE id="+course);var p=create(3);var q=create(4);var e=evidence(p);
        var padded=new ReconciliationEvidence(e.bankBin(),e.accountNumber(),"  "+e.bankTransactionReference()+"  ",e.receivedAt(),e.observedAmount(),e.currency(),e.transferDescription(),e.transferReference(),true);
        var first=decide(p,padded,false);assertEquals(e.bankTransactionReference(),first.evidence().bankTransactionReference());
        assertEquals(first.id(),decide(p,e,false).replayOf());
        var page=service.queue(1,course,0,1);assertTrue(page.hasNext());assertEquals(q.id(),page.items().get(0).id());
        var next=service.queue(1,course,1,1);assertFalse(next.hasNext());assertEquals(p.id(),next.items().get(0).id());
        assertThrows(PaymentFailure.class,()->service.queue(1,course,Integer.MAX_VALUE,100));
    }
    @Test void concurrentLatePaymentsCannotOverbookLastSeat()throws Exception {
        sql("UPDATE courses SET max_students=2 WHERE id="+course);var p=create(3);var q=create(4);CLOCK.now=p.expiresAt();sql("UPDATE courses SET max_students=1 WHERE id="+course);
        var results=race(()->decide(p,evidence(p),true),()->decide(q,evidence(q),true));
        assertEquals(1,results.stream().filter(a->a.outcome().equals("SUCCESS")).count());
        assertEquals(1,results.stream().filter(a->"MANUAL_RESOLUTION_REQUIRED_NO_CAPACITY".equals(a.failureReason())).count());
        assertEquals(1,count("SELECT count(*) FROM enrollments WHERE course_id="+course+" AND status='ACTIVE'"));
    }
    @Test void foreignBankProbesHaveIdenticalFailuresAndPreserveAllocations()throws Exception {
        var own=create(3);
        long ownCourse=course;
        createCourse(5);
        account(901,"00444444",5);
        var foreign=create(4);
        var bank=evidence(foreign);
        assertTrue(service.decide(5,course,foreign.id().value(),bank,false).allocated());
        for(String reference:List.of(bank.bankTransactionReference(),"unused-foreign-reference")) {
            var probe=new ReconciliationEvidence(foreign.bankBin(),foreign.accountNumber(),reference,START,
                new BigDecimal(own.finalAmount()),"VND",own.transferReference(),own.transferReference(),true);
            var failed=service.decide(1,ownCourse,own.id().value(),probe,false);
            assertEquals("RECEIVER_MISMATCH",failed.failureReason());
            assertFalse(failed.allocated());
        }
        assertEquals(2,audits(own));assertEquals("PENDING/PENDING",state(own));
        assertEquals(1,audits(foreign));assertEquals("CONFIRMED/ACTIVE",state(foreign));
        assertTrue(service.decide(1,ownCourse,own.id().value(),evidence(own),false).allocated());
        assertEquals(3,audits(own));
    }
    @Test void truncateAloneOrWithAnotherTableCannotEraseHistory()throws Exception {
        var p=create(3);var e=evidence(p);var allocated=decide(p,e,false);
        String history="SELECT string_agg(to_jsonb(a)::text,'|' ORDER BY id) FROM payment_reconciliation_attempts a";
        String before=text(history);
        sql("CREATE TABLE truncate_companion(id integer PRIMARY KEY)");
        sql("INSERT INTO truncate_companion VALUES (1)");
        for(String tables:List.of("payment_reconciliation_attempts","truncate_companion,payment_reconciliation_attempts")) {
            var ex=assertThrows(SQLException.class,()->sql("TRUNCATE "+tables));
            assertEquals("23514",ex.getSQLState());assertEquals(before,text(history));assertEquals(1,count("SELECT count(*) FROM truncate_companion"));
        }
        var replay=decide(p,e,false);assertEquals(allocated.id(),replay.replayOf());assertEquals(2,audits(p));
    }
    @Test void lateConfirmationAndRenewalSerializeOnSameEnrollment()throws Exception {
        var p=create(3);var e=evidence(p);long id=p.enrollmentId().value();
        CLOCK.now=p.expiresAt();String original=snapshot(p);
        var results=lifecycleRace(()->decide(p,e,true).outcome(),()->{
            var renewed=enrollments.renew(3,id);
            assertEquals(CLOCK.now.plusSeconds(900),renewed.seatReservedUntil());
            return "RENEWED";
        });
        assertEquals("SUCCESS",results.get(0));
        assertTrue(Set.of("RENEWED","ENROLLMENT_STATE_CONFLICT").contains(results.get(1)));
        assertCommittedSeat(p,original);
    }
    @Test void cancellationAndConfirmationSerializeOnSameEnrollment()throws Exception {
        var p=create(3);String original=snapshot(p);var e=evidence(p);
        var results=lifecycleRace(()->decide(p,e,false).outcome(),()->enrollments.cancel(3,p.enrollmentId().value()).status());
        assertEquals("SUCCESS",results.get(0));
        // Cancellation first hits the pending Payment; cancellation second hits the ACTIVE Enrollment.
        assertTrue(Set.of("PAYMENT_COORDINATION_REQUIRED","ENROLLMENT_STATE_CONFLICT").contains(results.get(1)));
        assertCommittedSeat(p,original);
    }
    void assertCommittedSeat(PaymentDto p,String original)throws Exception {
        assertEquals(original,snapshot(p));assertEquals("CONFIRMED/ACTIVE",state(p));
        assertEquals(1,count("SELECT count(*) FROM enrollments WHERE course_id="+course+" AND status='ACTIVE'"));
        assertEquals(1,count("SELECT count(*) FROM enrollments WHERE id="+p.enrollmentId().value()+" AND seat_reserved_until IS NULL AND cancelled_at IS NULL"));
        assertEquals(0,count("SELECT count(*) FROM payments WHERE enrollment_id="+p.enrollmentId().value()+" AND status='PENDING'"));
        assertEquals(1,audits(p));
        assertEquals(1,count("SELECT count(*) FROM payment_reconciliation_attempts WHERE payment_id="+p.id().value()+" AND outcome='SUCCESS' AND allocated"));
    }
    List<String> lifecycleRace(Callable<String> confirmation,Callable<String> student)throws Exception {
        return race(confirmation,student,ex->ex.reason().name());
    }
    List<ReconciliationAttempt> race(Callable<ReconciliationAttempt> a,Callable<ReconciliationAttempt> b)throws Exception {
        return race(a,b,ex->{throw ex;});
    }
    <T> List<T> race(Callable<T> a,Callable<T> b,java.util.function.Function<EnrollmentFailure,T> studentFailure)throws Exception {
        var pool=Executors.newFixedThreadPool(2);var barrier=new CyclicBarrier(2);var connections=ConcurrentHashMap.<Integer>newKeySet();
        try {
            var x=pool.submit(()->concurrent(barrier,connections,a));var y=pool.submit(()->{
                try{return concurrent(barrier,connections,b);}
                catch(EnrollmentFailure ex){return studentFailure.apply(ex);} // Domain exception has already rolled back.
            });
            var result=List.of(x.get(15,TimeUnit.SECONDS),y.get(15,TimeUnit.SECONDS));assertEquals(2,connections.size());return result;
        }finally{pool.shutdownNow();}
    }
    <T> T concurrent(CyclicBarrier barrier,Set<Integer> connections,Callable<T> operation) {
        var tx=new TransactionTemplate(context.getBean(PlatformTransactionManager.class));tx.setIsolationLevel(org.springframework.transaction.TransactionDefinition.ISOLATION_READ_COMMITTED);
        return tx.execute(state->{
            var em=org.springframework.orm.jpa.EntityManagerFactoryUtils.getTransactionalEntityManager(context.getBean(jakarta.persistence.EntityManagerFactory.class));
            connections.add(((Number)em.createNativeQuery("SELECT pg_backend_pid()").getSingleResult()).intValue());
            try {barrier.await(5,TimeUnit.SECONDS);return operation.call();}catch(RuntimeException ex){throw ex;}catch(Exception ex){throw new IllegalStateException(ex);}
        });
    }
}
