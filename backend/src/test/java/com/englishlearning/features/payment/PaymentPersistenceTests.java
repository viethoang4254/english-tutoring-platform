package com.englishlearning.features.payment;

import com.englishlearning.EnglishLearningApplication;
import com.englishlearning.features.payment.service.*;
import com.englishlearning.features.enrollment.service.*;
import com.englishlearning.features.paymentaccount.service.ReceivingAccountReviewService;
import java.sql.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import com.englishlearning.features.reminder.SessionReminderWorker;
import org.springframework.jdbc.core.JdbcTemplate;
import jakarta.mail.Multipart;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.JavaMailSender;
import static org.mockito.Mockito.*;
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
class PaymentPersistenceTests {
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
        Clock paymentTestClock(){return CLOCK;}
    }
    String url,user,password,legacyBefore;
    ConfigurableApplicationContext context;PaymentService payments;EnrollmentService enrollments;
    Connection connect()throws Exception{return DriverManager.getConnection(url,user,password);}
    void sql(String value)throws Exception{try(var c=connect();var s=c.createStatement()){s.execute(value);}}
    String text(String value)throws Exception{try(var c=connect();var s=c.createStatement();var r=s.executeQuery(value)){assertTrue(r.next());return r.getString(1);}}
    long count(String value)throws Exception{return Long.parseLong(text(value));}
    @BeforeAll void start()throws Exception {
        url=System.getenv("PAYMENT_TEST_URL");user=System.getenv("PAYMENT_TEST_USER");password=System.getenv("PAYMENT_TEST_PASSWORD");
        assertEquals("jdbc:postgresql://127.0.0.1:15442/task022c_payments",url);assertEquals("task022c_test",user);
        assertEquals(0,count("SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')"));
        assertEquals(8,Flyway.configure().dataSource(url,user,password).target("8").cleanDisabled(true).load().migrate().migrationsExecuted);
        sql("INSERT INTO users(id,email,password_hash,full_name,role,email_verified,locked,created_at,updated_at) VALUES (1,'teacher@example.invalid','unused','Teacher','TEACHER',true,false,now(),now()),(2,'admin@example.invalid','unused','Admin','ADMIN',true,false,now(),now()),(3,'student@example.invalid','unused','Student','STUDENT',false,false,now(),now()),(4,'other@example.invalid','unused','Other','STUDENT',true,false,now(),now()),(5,'legacy@example.invalid','unused','Legacy','STUDENT',true,false,now(),now())");
        sql("INSERT INTO teacher_applications(teacher_id,specialization,teaching_experience,introduction,status,submitted_at,reviewed_at,reviewed_by,created_at,updated_at) VALUES (1,'Test','Test','Test','APPROVED',now(),now(),2,now(),now())");
        sql("INSERT INTO course_categories(id,name,created_at,updated_at) VALUES (100,'Payments',now(),now())");
        sql("INSERT INTO courses(id,teacher_id,category_id,name,description,tuition,currency,min_students,max_students,planned_start_date,timezone,session_count,status,created_at,updated_at) VALUES (100,1,100,'Legacy','Legacy',100,'VND',1,1,current_date,'Asia/Ho_Chi_Minh',1,'DRAFT',now(),now()),(200,1,100,'Payment fixture','Fixture',100.50,'VND',1,1,current_date,'Asia/Ho_Chi_Minh',1,'PUBLISHED',now(),now())");
        sql("INSERT INTO sessions(course_id,session_number,scheduled_start_at,scheduled_end_at,status,created_at,updated_at) VALUES (200,1,'"+START.plusSeconds(3600)+"','"+START.plusSeconds(7200)+"','SCHEDULED',now(),now())");
        sql("INSERT INTO enrollments(id,student_id,course_id,status,created_at,updated_at) VALUES (100,5,100,'PENDING',now(),now())");
        sql("INSERT INTO teacher_payment_accounts(id,teacher_id,bank_code,account_number,account_holder_name,provider,status,created_at,updated_at) VALUES (100,1,'LEGACY','000123','Legacy Holder','VIETQR','INACTIVE',now(),now())");
        sql("INSERT INTO payments(id,enrollment_id,teacher_payment_account_id,payment_code,provider,original_amount,discount_amount,final_amount,currency,status,expires_at,created_at,updated_at) VALUES (100,100,100,'LEGACY','VIETQR',100.50,0.25,100.25,'VND','PENDING',now()-interval '1 hour',now()-interval '2 hours',now())");
        legacyBefore=legacy();
        var flyway=Flyway.configure().dataSource(url,user,password).cleanDisabled(true).load();assertEquals(8,flyway.migrate().migrationsExecuted);flyway.validate();
        assertEquals(16,count("SELECT count(*) FROM flyway_schema_history WHERE success"));
        var props=new HashMap<String,Object>();props.put("spring.datasource.url",url);props.put("spring.datasource.username",user);props.put("spring.datasource.password",password);
        props.put("spring.flyway.enabled",false);props.put("spring.jpa.hibernate.ddl-auto","validate");props.put("spring.sql.init.mode","never");
        props.put("spring.datasource.hikari.maximum-pool-size",4);props.put("spring.datasource.hikari.connection-init-sql","SET lock_timeout TO '5s'");
        byte[] key=new byte[32];new java.security.SecureRandom().nextBytes(key);props.put("app.security.password-reset.hmac-secret",Base64.getEncoder().encodeToString(key));
        context=new SpringApplicationBuilder(EnglishLearningApplication.class,TimeFixture.class).web(WebApplicationType.NONE)
            .initializers(c->c.getEnvironment().getPropertySources().addFirst(new MapPropertySource("isolated-payment",props))).run();
        payments=context.getBean(PaymentService.class);enrollments=context.getBean(EnrollmentService.class);
    }
    String legacy()throws Exception{return text("SELECT id||'|'||enrollment_id||'|'||teacher_payment_account_id||'|'||payment_code||'|'||original_amount||'|'||discount_amount::numeric(15,2)||'|'||final_amount||'|'||status||'|'||expires_at||'|'||created_at FROM payments WHERE id=100");}
    @AfterAll void close(){if(context!=null)context.close();}
    @BeforeEach void fixture()throws Exception {
        CLOCK.now=START;sql("DELETE FROM payments WHERE id<>100");sql("DELETE FROM enrollments WHERE id<>100");sql("DELETE FROM teacher_payment_accounts WHERE id<>100");
        sql("UPDATE users SET locked=false WHERE id IN (1,3)");
        sql("UPDATE courses SET tuition=100.50,discount_percent=NULL,discount_start_at=NULL,discount_end_at=NULL,max_students=1,status='PUBLISHED' WHERE id=200");
        sql("UPDATE sessions SET scheduled_start_at='"+START.plusSeconds(3600)+"' WHERE course_id=200");
        account(200,"00123456");context.getBean(ReceivingAccountReviewService.class).review(2,200,true,null);
    }
    void account(long id,String number)throws Exception {
        String key=UUID.randomUUID().toString();
        sql("INSERT INTO teacher_payment_accounts(id,teacher_id,bank_code,bank_bin,bank_name,account_number,account_holder_name,provider,status,review_status,qr_object,qr_sha256,qr_size,submission_key,request_sha256,created_at,updated_at) VALUES ("+id+",1,'VCB','970436','Bank','"+number+"','Teacher','VIETQR','INACTIVE','PENDING','"+key+".png',repeat('a',64),100,'"+key+"',repeat('b',64),now(),now())");
    }
    long reserve(){return enrollments.create(3,200).enrollment().id().value();}
    private static JavaMailSender capturingReminderSender() {
        var sender=mock(JavaMailSender.class);
        var factory=new JavaMailSenderImpl();
        when(sender.createMimeMessage()).thenAnswer(invocation -> factory.createMimeMessage());
        return sender;
    }

    private SessionReminderWorker reminderWorker(JavaMailSender sender) {
        return new SessionReminderWorker(context.getBean(JdbcTemplate.class),sender,"sender@example.invalid",
                java.net.URI.create("https://site.example.invalid"), Optional.empty());
    }

    @Test void adminAnalyticsCountsPersistedPaymentsWithoutJoinDuplicationAndUsesVietnamDates() {
        long enrollment=reserve();long payment=payments.create(3,enrollment).payment().id().value();
        var db=context.getBean(JdbcTemplate.class);
        var service=context.getBean(com.englishlearning.features.user.service.AdminAnalyticsService.class);
        new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            db.update("UPDATE users SET created_at='2026-11-02T16:59:59Z'");
            db.update("UPDATE users SET created_at='2026-11-02T17:00:00Z' WHERE id=3");
            db.update("UPDATE courses SET created_at='2026-11-02T17:00:00Z'");
            db.update("UPDATE enrollments SET created_at='2026-11-02T17:00:00Z'");
            db.update("UPDATE payments SET status='CONFIRMED',confirmed_at='2026-11-02T17:00:00Z' WHERE id=100");
            db.update("INSERT INTO teacher_applications(teacher_id,specialization,teaching_experience,introduction,status,submitted_at,reviewed_at,reviewed_by,created_at,updated_at) VALUES (1,'History','History','History','APPROVED',now(),now(),2,now(),now())");
            var view=service.overview(2L,"7");
            assertEquals(5,view.totals().users());assertEquals(3,view.totals().students());assertEquals(1,view.totals().teachers());
            assertEquals(1,view.totals().approvedTeachers());assertEquals(0,view.totals().pendingApplications());
            assertEquals(2,view.totals().courses());assertEquals(1,view.totals().draftCourses());assertEquals(1,view.totals().publishedCourses());
            assertEquals(2,view.totals().enrollments());assertEquals(2,view.totals().payments());
            assertEquals(1,view.totals().confirmedPayments());assertEquals(1,view.totals().pendingPayments());
            assertEquals("100.25",view.totals().confirmedTuition().amount());
            assertEquals(Instant.parse("2026-11-02T17:00:00Z"),view.from());assertEquals(1,view.period().users());
            assertEquals(2,view.period().enrollments());assertEquals(2,view.period().courses());assertEquals(1,view.period().confirmedPayments());
            assertEquals("100.25",view.period().confirmedTuition().amount());assertEquals(1,view.days().size());assertEquals("2026-11-03",view.days().get(0).date());
            assertEquals(1,view.courseTuition().size());assertEquals(100,view.courseTuition().get(0).courseId().value());
            assertEquals("100.25",view.courseTuition().get(0).confirmedTuition().amount());assertEquals(1,view.courseTuition().get(0).teacherId().value());
            assertEquals("100.25",view.teacherTuition().get(0).confirmedTuition().amount());
            assertEquals(1,view.teacherTuition().get(0).confirmedPayments());
            db.update("INSERT INTO teacher_applications(teacher_id,specialization,teaching_experience,introduction,status,submitted_at,created_at,updated_at) VALUES (1,'Pending','Pending','Pending','PENDING',now(),now(),now())");
            assertEquals(1,service.overview(2L,"7").totals().pendingApplications());
            assertEquals(1,service.overview(2L,"7").totals().approvedTeachers());
            db.update("UPDATE payments SET status='CONFIRMED',confirmed_at='2026-11-02T17:00:00Z' WHERE id=?",payment);
            var combined=service.overview(2L,"7");
            assertEquals(2,combined.totals().confirmedPayments());assertEquals(0,combined.totals().pendingPayments());
            assertEquals("201.25",combined.period().confirmedTuition().amount());
            assertEquals(2,combined.courseTuition().size());assertEquals(1,combined.teacherTuition().size());
            assertEquals("201.25",combined.teacherTuition().get(0).confirmedTuition().amount());
            db.update("UPDATE payments SET status='PENDING',confirmed_at=NULL WHERE id=?",payment);
            db.update("UPDATE payments SET confirmed_at='2026-11-02T16:59:59Z' WHERE id=100");
            assertEquals(0,service.overview(2L,"7").period().confirmedPayments());
            assertEquals(1,service.overview(2L,"30").period().confirmedPayments());
            assertEquals(1,service.overview(2L,"90").period().confirmedPayments());
            assertEquals(5,service.overview(2L,"all").period().users());assertTrue(service.overview(2L,"all").days().isEmpty());
            db.update("UPDATE payments SET confirmed_at=? WHERE id=100",Timestamp.from(START));
            assertEquals(0,service.overview(2L,"7").period().confirmedPayments());
            db.update("UPDATE payments SET status='EXPIRED' WHERE id=?",payment);
            assertEquals(1,service.overview(2L,"7").totals().expiredPayments());
            db.update("UPDATE payments SET status='CANCELLED' WHERE id=?",payment);
            assertEquals(1,service.overview(2L,"7").totals().cancelledPayments());

        });
    }
    @Test void adminAnalyticsRechecksPersistedAccountEligibility() {
        var service=context.getBean(com.englishlearning.features.user.service.AdminAnalyticsService.class);
        var db=context.getBean(JdbcTemplate.class);
        assertEquals(403,assertThrows(com.englishlearning.features.user.service.AdminUserService.Failure.class,()->service.overview(1L,"7")).status);
        assertEquals(403,assertThrows(com.englishlearning.features.user.service.AdminUserService.Failure.class,()->service.overview(3L,"7")).status);
        for(String column:List.of("locked","email_verified")) {
            new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
                tx.setRollbackOnly();
                if(column.equals("locked")) db.update("UPDATE users SET locked=true WHERE id=2");
                else db.update("UPDATE users SET email_verified=false WHERE id=2");
                assertEquals(column.equals("locked")?401:403,
                    assertThrows(com.englishlearning.features.user.service.AdminUserService.Failure.class,()->service.overview(2L,"7")).status);
            });
        }
        assertNotNull(service.overview(2L,"7"));
    }
    @Test void ownedRosterUsesPaymentAndCurrentEligibility() {
        long enrollment=reserve();
        assertNull(enrollments.roster(1,200,0,20,null).items().get(0).paymentStatus());
        long payment=payments.create(3,enrollment).payment().id().value();
        var db=context.getBean(JdbcTemplate.class);
        new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            assertEquals("PENDING",enrollments.roster(1,200,0,20,null).items().get(0).paymentStatus());
            assertFalse(enrollments.roster(1,200,0,20,null).items().get(0).attendanceEligible());
            db.update("UPDATE enrollments SET status='ACTIVE',enrolled_at=now() WHERE id=?",enrollment);
            assertFalse(enrollments.roster(1,200,0,20,null).items().get(0).attendanceEligible());
            db.update("UPDATE payments SET status='CONFIRMED',confirmed_at=now() WHERE id=?",payment);
            assertTrue(enrollments.roster(1,200,0,20,null).items().get(0).attendanceEligible());
            for(String[] change:List.of(
                new String[]{"UPDATE users SET locked=%s WHERE id=3","true","false"},
                new String[]{"UPDATE courses SET status='%s' WHERE id=200","CANCELLED","PUBLISHED"},
                new String[]{"UPDATE enrollments SET status='%s' WHERE id="+enrollment,"CANCELLED","ACTIVE"})) {
                db.update(change[0].formatted(change[1]));
                assertFalse(enrollments.roster(1,200,0,20,null).items().get(0).attendanceEligible());
                db.update(change[0].formatted(change[2]));
            }
            assertEquals(1,enrollments.roster(1,200,0,20,null).items().size());
        });
    }

    @Test void reminderLifecycleRechecksCurrentSessionCourseAndRecipient() {
        long enrollment=reserve();
        long payment=payments.create(3,enrollment).payment().id().value();
        var db=context.getBean(JdbcTemplate.class);
        var smtp=mock(JavaMailSender.class);
        var worker=reminderWorker(smtp);
        new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            db.update("UPDATE sessions SET scheduled_start_at=now()+interval '15 minutes',scheduled_end_at=now()+interval '1 hour' WHERE course_id=200");
            db.update("UPDATE users SET email_verified=true WHERE id=3");
            db.update("UPDATE enrollments SET status='ACTIVE',enrolled_at=now() WHERE id=?",enrollment);
            worker.reconcile();
            assertEquals(0,db.queryForObject("SELECT count(*) FROM student_session_reminders",Integer.class));
            db.update("UPDATE payments SET status='CONFIRMED',confirmed_at=now() WHERE id=?",payment);
            // Another Teacher's simultaneous published session has no paid enrollment for this Student.
            db.update("INSERT INTO users(id,email,password_hash,full_name,role,created_at,updated_at) VALUES (90,'second@example.invalid','unused','Second','TEACHER',now(),now())");
            db.update("""
                    INSERT INTO courses(id,teacher_id,category_id,name,description,tuition,currency,min_students,max_students,
                    planned_start_date,timezone,session_count,status,created_at,updated_at)
                    SELECT 90,90,category_id,'Independent course',description,tuition,currency,min_students,max_students,
                    planned_start_date,timezone,1,'PUBLISHED',now(),now() FROM courses WHERE id=200
                    """);
            db.update("""
                    INSERT INTO sessions(course_id,session_number,scheduled_start_at,scheduled_end_at,status,created_at,updated_at)
                    SELECT 90,1,scheduled_start_at,scheduled_end_at,'SCHEDULED',now(),now() FROM sessions WHERE course_id=200
                    """);
            worker.reconcile();
            worker.reconcile();
            assertEquals(0,db.queryForObject("SELECT count(*) FROM student_session_reminders r JOIN sessions s ON s.id=r.session_id WHERE s.course_id=90",Integer.class));
            assertEquals(1,db.queryForObject("SELECT count(*) FROM student_session_reminders WHERE student_id=3 AND starts_at-due_at=interval '15 minutes'",Integer.class));
            db.update("UPDATE sessions SET scheduled_start_at=scheduled_start_at+interval '1 minute' WHERE course_id=200");
            worker.reconcile();
            assertEquals(1,db.queryForObject("SELECT count(*) FROM student_session_reminders WHERE state='CANCELLED'",Integer.class));
            assertFalse(worker.deliverOne()); // New start is still sixteen minutes away.
            for (String[] change : List.of(
                    new String[]{"UPDATE sessions SET status='%s' WHERE course_id=200","CANCELLED","SCHEDULED"},
                    new String[]{"UPDATE courses SET status='%s' WHERE id=200","CANCELLED","PUBLISHED"},
                    new String[]{"UPDATE enrollments SET status='%s' WHERE id="+enrollment,"CANCELLED","ACTIVE"},
                    new String[]{"UPDATE payments SET status='%s' WHERE id="+payment,"CANCELLED","CONFIRMED"},
                    new String[]{"UPDATE users SET locked=%s WHERE id=3","true","false"})) {
                db.update(change[0].formatted(change[1]));
                worker.reconcile();
                assertEquals(0,db.queryForObject("SELECT count(*) FROM student_session_reminders WHERE state='PENDING'",Integer.class));
                db.update(change[0].formatted(change[2]));
                worker.reconcile();
                assertEquals(1,db.queryForObject("SELECT count(*) FROM student_session_reminders WHERE state='PENDING'",Integer.class));
            }
            db.update("UPDATE student_session_reminders SET next_attempt=now() WHERE state='PENDING'");
            db.update("UPDATE users SET locked=true WHERE id=3");
            assertTrue(worker.deliverOne());
            verifyNoInteractions(smtp);
            db.update("UPDATE users SET locked=false WHERE id=3");
            verifyScopedReminderDelivery(db);
        });
    }

    private void verifyScopedReminderDelivery(JdbcTemplate db) {
        long selected=db.queryForObject("SELECT id FROM sessions WHERE course_id=200 AND session_number=1",Long.class);
        db.update("UPDATE sessions SET scheduled_start_at=now()+interval '14 minutes' WHERE id=?",selected);
        db.update("UPDATE courses SET session_count=2 WHERE id=200");
        long otherSession=db.queryForObject("""
                INSERT INTO sessions(course_id,session_number,scheduled_start_at,scheduled_end_at,status,created_at,updated_at)
                VALUES (200,2,now()+interval '8 hours',now()+interval '9 hours','SCHEDULED',now(),now()) RETURNING id
                """,Long.class);
        db.update("""
                INSERT INTO student_session_reminders(session_id,student_id,starts_at,schedule_version,due_at,next_attempt,state,attempted_at)
                VALUES (?,4,now()+interval '14 minutes',0,now(),now()-interval '1 hour','PENDING',NULL),
                       (?,4,now()+interval '8 hours',0,now(),now(),'SENDING',now()-interval '6 minutes')
                """,selected,otherSession);
        var sender=capturingReminderSender();
        var review=new com.englishlearning.features.googlecalendar.LessonDeliveryReview(1,200,selected,3,
                "organizer@example.invalid","student@example.invalid");
        var scoped=new SessionReminderWorker(db,sender,"sender@example.invalid",java.net.URI.create("https://site.example.invalid"),
                Optional.of(review));
        scoped.tick(); // No connected organizer.
        verifyNoInteractions(sender);
        db.update("""
                INSERT INTO google_calendar_connections(user_id,google_subject,google_email,granted_scopes,refresh_ciphertext,key_id,status,connected_at)
                VALUES (1,'fixture-subject','organizer@example.invalid','fixture-scope','fake-encrypted-value','fixture-key','CONNECTED',now())
                """);
        scoped.reconcile();
        db.update("UPDATE users SET email='unapproved@example.invalid' WHERE id=3");
        assertTrue(scoped.deliverOne()); // Recipient changed after queuing.
        verifyNoInteractions(sender);
        db.update("UPDATE users SET email='student@example.invalid' WHERE id=3");
        scoped.reconcile();
        db.update("UPDATE google_calendar_connections SET google_email='other@example.invalid' WHERE user_id=1");
        assertTrue(scoped.deliverOne()); // Organizer changed after queuing.
        verifyNoInteractions(sender);
        db.update("UPDATE google_calendar_connections SET google_email='organizer@example.invalid' WHERE user_id=1");
        scoped.tick();
        scoped.tick();
        var mail=org.mockito.ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(mail.capture());
        assertEquals("student@example.invalid",InternetAddress.toString(assertDoesNotThrow(() -> mail.getValue().getAllRecipients())));
        assertEquals(0,db.queryForObject("SELECT count(*) FROM student_session_reminders WHERE session_id=? AND student_id=3",Integer.class,otherSession));
        assertEquals("PENDING",db.queryForObject("SELECT state FROM student_session_reminders WHERE session_id=? AND student_id=4",String.class,selected));
        assertEquals("SENDING",db.queryForObject("SELECT state FROM student_session_reminders WHERE session_id=? AND student_id=4",String.class,otherSession));
    }

    @Test void concurrentReminderClaimsRetryOnlyKnownRejectionsAndSurviveRestart() throws Exception {
        long enrollment=reserve();
        long payment=payments.create(3,enrollment).payment().id().value();
        var smtp=capturingReminderSender();
        var worker=reminderWorker(smtp);
        var pool=Executors.newFixedThreadPool(2);
        try {
            sql("UPDATE users SET email_verified=true WHERE id=3");
            sql("UPDATE enrollments SET status='ACTIVE',enrolled_at=now() WHERE id="+enrollment);
            sql("UPDATE payments SET status='CONFIRMED',confirmed_at=now() WHERE id="+payment);
            sql("UPDATE courses SET timezone='America/New_York' WHERE id=200");
            sql("UPDATE sessions SET title='Luyện nghe https://meet.google.com/example',scheduled_start_at=now()+interval '14 minutes',scheduled_end_at=now()+interval '1 hour' WHERE course_id=200");
            worker.reconcile();
            doThrow(new org.springframework.mail.MailAuthenticationException("synthetic")).doNothing()
                    .when(smtp).send(any(MimeMessage.class));
            assertTrue(worker.deliverOne());
            assertFalse(worker.deliverOne());
            sql("UPDATE student_session_reminders SET next_attempt=now() WHERE state='PENDING'");
            var barrier=new CyclicBarrier(2);
            Callable<Boolean> send=()->{barrier.await(10,TimeUnit.SECONDS);return reminderWorker(smtp).deliverOne();};
            var first=pool.submit(send);
            var second=pool.submit(send);
            assertNotEquals(first.get(15,TimeUnit.SECONDS),second.get(15,TimeUnit.SECONDS));
            assertEquals(1,count("SELECT count(*) FROM student_session_reminders WHERE state='SENT' AND attempts=2"));
            var messages=org.mockito.ArgumentCaptor.forClass(MimeMessage.class);
            verify(smtp,times(2)).send(messages.capture());
            var message=messages.getValue();
            assertEquals("student@example.invalid",InternetAddress.toString(message.getAllRecipients()));
            String plain=(String)((Multipart)message.getContent()).getBodyPart(0).getContent();
            String localTime=text("SELECT to_char(scheduled_start_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI \"ngày\" DD/MM/YYYY') FROM sessions WHERE course_id=200");
            String sessionLink=text("SELECT to_char(scheduled_start_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD')||'#session-'||id FROM sessions WHERE course_id=200");
            assertTrue(plain.contains("Khóa học: Payment fixture"));
            assertTrue(plain.contains("Buổi học: Buổi 1 — Luyện nghe [liên kết]"));
            assertTrue(plain.contains(localTime+" (giờ Việt Nam)"));
            assertTrue(plain.contains("https://site.example.invalid/student/dashboard/schedule?day="+sessionLink));
            assertFalse(plain.contains("meet.google.com"));
            worker.tick();
            verify(smtp,times(2)).createMimeMessage();
            verifyNoMoreInteractions(smtp);
            sql("UPDATE sessions SET scheduled_start_at=scheduled_start_at-interval '1 minute' WHERE course_id=200");
            doThrow(new org.springframework.mail.MailSendException("synthetic")).when(smtp).send(any(MimeMessage.class));
            worker.tick();
            assertEquals(1,count("SELECT count(*) FROM student_session_reminders WHERE state='UNKNOWN'"));
            sql("UPDATE sessions SET scheduled_start_at=scheduled_start_at-interval '1 minute' WHERE course_id=200");
            worker.reconcile();
            sql("UPDATE student_session_reminders SET state='SENDING',attempts=1,attempted_at=now()-interval '6 minutes' WHERE state='PENDING'");
            reminderWorker(smtp).tick();
            assertEquals(2,count("SELECT count(*) FROM student_session_reminders WHERE state='UNKNOWN'"));
            verify(smtp,times(3)).send(any(MimeMessage.class));
            sql("UPDATE sessions SET scheduled_start_at=scheduled_start_at-interval '1 minute' WHERE course_id=200");
            doThrow(new org.springframework.mail.MailAuthenticationException("synthetic")).when(smtp).send(any(MimeMessage.class));
            worker.tick();
            for (int attempt=2;attempt<=3;attempt++) {
                sql("UPDATE student_session_reminders SET next_attempt=now() WHERE state='PENDING'");
                assertTrue(worker.deliverOne());
            }
            worker.tick();
            assertEquals(1,count("SELECT count(*) FROM student_session_reminders WHERE state='FAILED' AND attempts=3"));
            verify(smtp,times(6)).send(any(MimeMessage.class));
        } finally {
            pool.shutdownNow();
            sql("DELETE FROM student_session_reminders");
            sql("UPDATE courses SET timezone='Asia/Ho_Chi_Minh' WHERE id=200");
            sql("UPDATE sessions SET title=NULL,scheduled_start_at='"+START.plusSeconds(3600)+"',scheduled_end_at='"+START.plusSeconds(7200)+"' WHERE course_id=200");
            sql("UPDATE users SET email_verified=false WHERE id=3");
        }
    }
    @Test void sessionMeetingRechecksPaidOwnershipStatusAndRescheduling() {
        long e=reserve();var payment=payments.create(3,e).payment();
        var jdbc=context.getBean(org.springframework.jdbc.core.JdbcTemplate.class);
        new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            long session=jdbc.queryForObject("SELECT id FROM sessions WHERE course_id=200",Long.class);
            String room="https://meet.google.com/abc-defg-hij";
            jdbc.update("UPDATE courses SET meet_url=? WHERE id=200",room);
            assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(3,session));
            jdbc.update("UPDATE enrollments SET status='ACTIVE',enrolled_at=now() WHERE id=?",e);
            for(String status:List.of("PENDING","EXPIRED","CANCELLED")) {
                jdbc.update("UPDATE payments SET status=? WHERE id=?",status,payment.id().value());
                assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(3,session));
            }
            jdbc.update("UPDATE payments SET status='CONFIRMED',confirmed_at=now() WHERE id=?",payment.id().value());
            assertEquals(room,enrollments.sessionMeeting(3,session));
            assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(4,session));
            for(String status:List.of("PENDING","COMPLETED","CANCELLED")) {
                jdbc.update("UPDATE enrollments SET status=? WHERE id=?",status,e);
                assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(3,session));
            }
            jdbc.update("UPDATE enrollments SET status='ACTIVE' WHERE id=?",e);
            for(String status:List.of("DRAFT","COMPLETED","CANCELLED","ARCHIVED")) {
                jdbc.update("UPDATE courses SET status=? WHERE id=200",status);
                assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(3,session));
            }
            jdbc.update("UPDATE courses SET status='PUBLISHED' WHERE id=200");
            jdbc.update("UPDATE sessions SET status='CANCELLED' WHERE id=?",session);
            assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(3,session));
            jdbc.update("UPDATE sessions SET status='SCHEDULED',scheduled_start_at=scheduled_start_at+interval '1 day',scheduled_end_at=scheduled_end_at+interval '1 day' WHERE id=?",session);
            assertEquals(room,enrollments.sessionMeeting(3,session));
            var courses=context.getBean(com.englishlearning.features.course.service.CourseService.class);
            assertEquals(Map.of("meetUrl",room),courses.meeting(1,200));
            assertTrue(context.getBean(com.englishlearning.features.course.repository.CourseRepository.class).ownedMeeting(2,200).isEmpty());
            for(String value:Arrays.asList(null,"https://evil.test/abc-defg-hij")) {
                jdbc.update("UPDATE courses SET meet_url=? WHERE id=200",value);
                assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(3,session));
                assertTrue(courses.meeting(1,200).isEmpty());
            }
            jdbc.update("UPDATE courses SET meet_url=? WHERE id=200",room);
            jdbc.update("UPDATE users SET locked=true WHERE id=3");
            // JDBC fixture edits must not reuse the first-level cached account entity.
            var em=org.springframework.orm.jpa.EntityManagerFactoryUtils.getTransactionalEntityManager(context.getBean(jakarta.persistence.EntityManagerFactory.class));
            assertNotNull(em);em.clear();
            assertThrows(EnrollmentFailure.class,()->enrollments.sessionMeeting(3,session));
        });
    }
    @Test void studentCalendarEligibilityIsolationAndReadOnlyProjection() {
        long e=reserve();var payment=payments.create(3,e).payment();
        var jdbc=context.getBean(org.springframework.jdbc.core.JdbcTemplate.class);
        new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            String from=START.toString(),to=START.plusSeconds(86400).toString();
            assertTrue(enrollments.calendar(3,from,to,0,100).items().isEmpty());
            jdbc.update("UPDATE enrollments SET status='ACTIVE',enrolled_at=now() WHERE id=?",e);
            for(String status:List.of("PENDING","EXPIRED","CANCELLED")) {
                jdbc.update("UPDATE payments SET status=? WHERE id=?",status,payment.id().value());
                assertTrue(enrollments.calendar(3,from,to,0,100).items().isEmpty());
            }
            jdbc.update("UPDATE payments SET status='CONFIRMED',confirmed_at=now() WHERE id=?",payment.id().value());
            var visible=enrollments.calendar(3,from,to,0,100).items();assertEquals(1,visible.size());
            assertEquals("Payment fixture",visible.get(0).courseTitle());assertEquals("Teacher",visible.get(0).teacherDisplayName());
            assertEquals("Asia/Ho_Chi_Minh",visible.get(0).timezone());assertFalse(visible.get(0).rescheduled());
            assertTrue(enrollments.calendar(4,from,to,0,100).items().isEmpty());
            for(String status:List.of("PENDING","COMPLETED","CANCELLED")) {
                jdbc.update("UPDATE enrollments SET status=? WHERE id=?",status,e);
                assertTrue(enrollments.calendar(3,from,to,0,100).items().isEmpty());
            }
            jdbc.update("UPDATE enrollments SET status='ACTIVE' WHERE id=?",e);
            for(String status:List.of("DRAFT","CANCELLED","ARCHIVED","COMPLETED")) {
                jdbc.update("UPDATE courses SET status=? WHERE id=200",status);
                assertTrue(enrollments.calendar(3,from,to,0,100).items().isEmpty());
            }
            jdbc.update("UPDATE courses SET status='PUBLISHED' WHERE id=200");
            String before=jdbc.queryForObject("SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM payments p",String.class);
            String enrollmentsBefore=jdbc.queryForObject("SELECT jsonb_agg(to_jsonb(e) ORDER BY id)::text FROM enrollments e",String.class);
            assertEquals(visible,enrollments.calendar(3,from,to,0,100).items());
            assertEquals(before,jdbc.queryForObject("SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM payments p",String.class));
            assertEquals(enrollmentsBefore,jdbc.queryForObject("SELECT jsonb_agg(to_jsonb(e) ORDER BY id)::text FROM enrollments e",String.class));
        });
    }
    @Test void studentCalendarOverlapOrderingCancellationHistoryAndDst() {
        long e=reserve();var payment=payments.create(3,e).payment();
        var jdbc=context.getBean(org.springframework.jdbc.core.JdbcTemplate.class);
        new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            jdbc.update("UPDATE enrollments SET status='ACTIVE',enrolled_at=now() WHERE id=?",e);
            jdbc.update("UPDATE payments SET status='CONFIRMED',confirmed_at=now() WHERE id=?",payment.id().value());
            jdbc.update("UPDATE courses SET timezone='America/New_York',session_count=3 WHERE id=200");
            jdbc.update("UPDATE sessions SET scheduled_start_at='2030-03-10T01:30:00-05:00',scheduled_end_at='2030-03-10T03:30:00-04:00',status='CANCELLED' WHERE course_id=200");
            for(int n:List.of(2,3))jdbc.update("INSERT INTO sessions(course_id,session_number,scheduled_start_at,scheduled_end_at,status,created_at,updated_at) VALUES (200,?,'2030-03-10T06:30:00Z','2030-03-10T07:30:00Z','SCHEDULED',now(),now())",n);
            // Multiple history/payment rows must never duplicate a session in the calendar.
            for(int n=0;n<2;n++)jdbc.update("INSERT INTO session_schedule_changes(session_id,old_start_at,old_end_at,new_start_at,new_end_at,changed_at) SELECT id,scheduled_start_at-interval '1 day',scheduled_end_at-interval '1 day',scheduled_start_at,scheduled_end_at,now() FROM sessions WHERE course_id=200 AND session_number=1");
            jdbc.update("""
                INSERT INTO payments(enrollment_id,teacher_payment_account_id,payment_code,provider,original_amount,discount_amount,discount_percent,final_amount,rounding_adjustment,currency,status,confirmed_at,expires_at,created_at,updated_at,bank_bin,bank_name,account_number,account_holder_name,qr_payload)
                SELECT enrollment_id,teacher_payment_account_id,'ELP'||repeat('C',22),'VIETQR',original_amount,discount_amount,discount_percent,final_amount,rounding_adjustment,currency,'CONFIRMED',confirmed_at,expires_at,created_at,updated_at,bank_bin,bank_name,account_number,account_holder_name,qr_payload FROM payments WHERE id=?
                """,payment.id().value());
            String from="2030-03-10T06:45:00Z",to="2030-03-10T07:00:00Z";
            var all=enrollments.calendar(3,from,to,0,100);assertEquals(3,all.items().size());
            var ids=all.items().stream().map(item->item.id().value()).toList();assertEquals(ids.stream().sorted().toList(),ids);
            var first=all.items().get(0);assertEquals("CANCELLED",first.status());assertTrue(first.rescheduled());
            assertEquals(Instant.parse("2030-03-10T06:30:00Z"),first.startsAt());assertEquals(Instant.parse("2030-03-10T07:30:00Z"),first.endsAt());
            assertEquals("America/New_York",first.timezone());
            for(int page=0;page<3;page++) {var result=enrollments.calendar(3,from,to,page,1);assertEquals(List.of(all.items().get(page)),result.items());assertEquals(page<2,result.hasNext());}
            assertTrue(enrollments.calendar(3,from,to,3,1).items().isEmpty());
            assertTrue(enrollments.calendar(3,"2030-03-10T05:00:00Z","2030-03-10T06:30:00Z",0,100).items().isEmpty());
            assertTrue(enrollments.calendar(3,"2030-03-10T07:30:00Z","2030-03-10T08:00:00Z",0,100).items().isEmpty());
            assertEquals(3,enrollments.calendar(3,"2030-03-10T06:30:00Z","2030-03-10T07:30:00Z",0,100).items().size());
        });
    }
    @Test void v8HistoryAndLegacyIntegritySurviveV9()throws Exception {
        assertEquals(legacyBefore,legacy());assertEquals("LEGACY",text("SELECT monetary_policy FROM payments WHERE id=100"));
        assertEquals("PENDING",text("SELECT status FROM enrollments WHERE id=100"));
        var failure=assertThrows(SQLException.class,()->sql("INSERT INTO payments(enrollment_id,teacher_payment_account_id,payment_code,provider,original_amount,discount_amount,final_amount,currency,status,expires_at,created_at,updated_at) VALUES (100,100,'INVALID-LEGACY','VIETQR',100,0,101,'VND','EXPIRED',now()+interval '1 hour',now(),now())"));
        assertEquals("23514",failure.getSQLState());assertEquals(legacyBefore,legacy());
    }
    @Test void checkoutPreviewIsReadOnlyAndRetainsPendingSnapshot()throws Exception {
        var checkout=context.getBean(CheckoutService.class);
        String before=text("SELECT jsonb_agg(to_jsonb(e) ORDER BY id)::text FROM enrollments e");
        String beforePayments=text("SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM payments p");
        var preview=checkout.get(3,200);assertTrue(preview.available());assertEquals("101",preview.price().finalAmount());
        assertNull(preview.enrollment());assertNull(preview.paymentId());
        assertEquals(before,text("SELECT jsonb_agg(to_jsonb(e) ORDER BY id)::text FROM enrollments e"));
        assertEquals(beforePayments,text("SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM payments p"));
        long e=reserve();var payment=payments.create(3,e).payment();
        sql("UPDATE courses SET tuition=999 WHERE id=200");
        var recovered=checkout.get(3,200);assertTrue(recovered.available());
        assertEquals(payment.finalAmount(),recovered.price().finalAmount());assertEquals(payment.id(),recovered.paymentId());
        assertNull(checkout.get(4,200).paymentId());assertFalse(checkout.get(4,200).available());
        CLOCK.now=payment.expiresAt();assertEquals("ENROLLMENT_RENEWAL_REQUIRED",checkout.get(3,200).blockedReason());
        assertEquals("PENDING",text("SELECT status FROM payments WHERE id="+payment.id().value()));
        assertEquals("PENDING",text("SELECT status FROM enrollments WHERE id="+e));assertEquals(legacyBefore,legacy());
    }
    @Test void checkoutRepricesBeforeCreationWithoutChangingPreviewOrActivating()throws Exception {
        var checkout=context.getBean(CheckoutService.class);var preview=checkout.get(3,200);
        sql("UPDATE courses SET tuition=200 WHERE id=200");
        var payment=payments.create(3,reserve()).payment();assertEquals("101",preview.price().finalAmount());assertEquals("200",payment.finalAmount());
        assertEquals("PENDING",payment.status());assertEquals("PENDING",enrollments.get(3,payment.enrollmentId().value()).status());
        sql("UPDATE courses SET status='CANCELLED' WHERE id=200");
        assertEquals(EnrollmentFailure.Reason.COURSE_NOT_FOUND,assertThrows(EnrollmentFailure.class,()->checkout.get(3,200)).reason());
    }
    @Test void validCreationRetriesSnapshotsAndNoActivation()throws Exception {
        long e=reserve();var first=payments.create(3,e);assertTrue(first.created());var p=first.payment();
        assertEquals("101",p.finalAmount());assertEquals("0.5",p.roundingAdjustment());assertEquals("00123456",p.accountNumber());
        assertEquals(START.plusSeconds(900),p.expiresAt());assertTrue(p.transferReference().matches("ELP[0-9A-F]{22}"));
        sql("UPDATE courses SET tuition=999 WHERE id=200");
        var retry=payments.create(3,e);assertFalse(retry.created());assertEquals(p,retry.payment());
        assertEquals("PENDING",text("SELECT status FROM enrollments WHERE id="+e));assertEquals("PENDING",payments.get(3,p.id().value()).status());
        assertEquals(1,count("SELECT count(*) FROM payments WHERE id<>100"));
    }
    @Test void discountPrecisionAndWindowBoundaries()throws Exception {
        sql("UPDATE courses SET tuition=123.45,discount_percent=12.34,discount_start_at='"+START+"',discount_end_at='"+START.plusSeconds(100)+"' WHERE id=200");
        var p=payments.create(3,reserve()).payment();assertEquals("15.23373",p.exactDiscountAmount());assertEquals("108",p.finalAmount());assertEquals("-0.21627",p.roundingAdjustment());
        sql("DELETE FROM payments WHERE id<>100");CLOCK.now=START.plusSeconds(100);
        assertEquals("0",payments.create(3,reserve()).payment().discountPercent());
    }
    @Test void accountReplacementChangesOnlyNewPayment()throws Exception {
        long e=reserve();var first=payments.create(3,e).payment();account(201,"00987654");context.getBean(ReceivingAccountReviewService.class).review(2,201,true,null);
        assertEquals(first,payments.get(3,first.id().value()));assertEquals(first,payments.create(3,e).payment());
        CLOCK.now=first.expiresAt();enrollments.renew(3,e);var next=payments.create(3,e).payment();
        assertEquals("00987654",next.accountNumber());assertNotEquals(first.transferReference(),next.transferReference());assertEquals("EXPIRED",payments.get(3,first.id().value()).status());
        assertEquals("00123456",payments.get(3,first.id().value()).accountNumber());assertEquals(legacyBefore,legacy());
    }
    @Test void noApprovedSelectedAccountCannotCreatePayment()throws Exception {
        long e=reserve();sql("UPDATE teacher_payment_accounts SET status='INACTIVE' WHERE id=200");
        for(boolean rejected:new boolean[]{false,true}) {
            if(!rejected)account(201,"00222222");else context.getBean(ReceivingAccountReviewService.class).review(2,201,false,"Fixture rejection");
            assertEquals(PaymentFailure.Reason.RECEIVING_ACCOUNT_UNAVAILABLE,assertThrows(PaymentFailure.class,()->payments.create(3,e)).reason());
        }
        assertEquals(0,count("SELECT count(*) FROM payments WHERE id<>100"));
    }
    @Test void exactExpiryRequiresExplicitRenewalAndAllowsCancellation()throws Exception {
        long e=reserve();var p=payments.create(3,e).payment();CLOCK.now=p.expiresAt();
        assertEquals(PaymentFailure.Reason.RESERVATION_EXPIRED,assertThrows(PaymentFailure.class,()->payments.create(3,e)).reason());
        assertEquals("PENDING",text("SELECT status FROM payments WHERE id="+p.id().value()));
        String snapshot=text("SELECT to_jsonb(p)-'status'-'updated_at' FROM payments p WHERE id="+p.id().value());
        assertEquals("CANCELLED",enrollments.cancel(3,e).status());
        assertEquals("EXPIRED",text("SELECT status FROM payments WHERE id="+p.id().value()));
        assertEquals(snapshot,text("SELECT to_jsonb(p)-'status'-'updated_at' FROM payments p WHERE id="+p.id().value()));
        assertEquals(legacyBefore,legacy());
    }
    @Test void concurrentRequestsReturnSameObligation()throws Exception {
        long e=reserve();var pool=Executors.newFixedThreadPool(2);var barrier=new CyclicBarrier(2);var connections=ConcurrentHashMap.<Integer>newKeySet();
        try {
            var a=pool.submit(()->concurrent(barrier,connections,()->payments.create(3,e).payment().id().value()));
            var b=pool.submit(()->concurrent(barrier,connections,()->payments.create(3,e).payment().id().value()));
            assertEquals(a.get(15,TimeUnit.SECONDS),b.get(15,TimeUnit.SECONDS));assertEquals(2,connections.size());
            assertEquals(1,count("SELECT count(*) FROM payments WHERE id<>100"));
        }finally{pool.shutdownNow();}
    }
    @Test void expiryAndRenewalRacePreservesHistoryAndOnePending()throws Exception {
        long e=reserve();var old=payments.create(3,e).payment();CLOCK.now=old.expiresAt();
        var pool=Executors.newFixedThreadPool(2);var barrier=new CyclicBarrier(2);var connections=ConcurrentHashMap.<Integer>newKeySet();
        try {
            var a=pool.submit(()->concurrent(barrier,connections,()->{payments.get(3,old.id().value());return 1L;}));
            var b=pool.submit(()->concurrent(barrier,connections,()->{enrollments.renew(3,e);return payments.create(3,e).payment().id().value();}));
            a.get(15,TimeUnit.SECONDS);long next=b.get(15,TimeUnit.SECONDS);assertNotEquals(old.id().value(),next);
            assertEquals(2,connections.size());assertEquals("EXPIRED",payments.get(3,old.id().value()).status());
            assertEquals(1,count("SELECT count(*) FROM payments WHERE enrollment_id="+e+" AND status='PENDING'"));
        }finally{pool.shutdownNow();}
    }
    long concurrent(CyclicBarrier barrier,Set<Integer> connections,java.util.function.LongSupplier operation) {
        var tx=new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
        tx.setIsolationLevel(org.springframework.transaction.TransactionDefinition.ISOLATION_READ_COMMITTED);
        return tx.execute(state->{
            var em=org.springframework.orm.jpa.EntityManagerFactoryUtils.getTransactionalEntityManager(context.getBean(jakarta.persistence.EntityManagerFactory.class));
            connections.add(((Number)em.createNativeQuery("SELECT pg_backend_pid()").getSingleResult()).intValue());
            try{barrier.await(5,TimeUnit.SECONDS);}catch(Exception e){throw new IllegalStateException("Fixture rendezvous failed",e);}
            return operation.getAsLong();
        });
    }
    @Test void crossStudentRolesCapacityAndCutoffAreEnforced()throws Exception {
        long e=reserve();var p=payments.create(3,e).payment();assertEquals(PaymentFailure.Reason.PAYMENT_NOT_FOUND,assertThrows(PaymentFailure.class,()->payments.get(4,p.id().value())).reason());
        assertEquals(PaymentFailure.Reason.ENROLLMENT_NOT_FOUND,assertThrows(PaymentFailure.class,()->payments.create(4,e)).reason());
        for(long actor:new long[]{1,2})assertEquals(PaymentFailure.Reason.ACCESS_DENIED,assertThrows(PaymentFailure.class,()->payments.create(actor,e)).reason());
        assertEquals(EnrollmentFailure.Reason.COURSE_FULL,assertThrows(EnrollmentFailure.class,()->enrollments.create(4,200)).reason());
        sql("UPDATE sessions SET scheduled_start_at='"+START+"' WHERE course_id=200");
        assertEquals(PaymentFailure.Reason.COURSE_NOT_PAYABLE,assertThrows(PaymentFailure.class,()->payments.create(3,e)).reason());
    }
    @Test void rollbackAndImmutableEvidencePreserveHistory()throws Exception {
        long e=reserve();var tx=new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
        assertThrows(IllegalStateException.class,()->tx.execute(s->{payments.create(3,e);throw new IllegalStateException("Fixture rollback");}));
        assertEquals(0,count("SELECT count(*) FROM payments WHERE id<>100"));var p=payments.create(3,e).payment();
        assertEquals("23514",assertThrows(SQLException.class,()->sql("UPDATE payments SET account_number='999' WHERE id="+p.id().value())).getSQLState());
        assertEquals(p,payments.get(3,p.id().value()));assertEquals(legacyBefore,legacy());
    }
    @Test void expiredPaymentDoesNotBlockRenewalButCapacityStillDoes()throws Exception {
        long e=reserve();var p=payments.create(3,e).payment();CLOCK.now=p.expiresAt();
        var other=enrollments.create(4,200).enrollment();
        assertEquals(EnrollmentFailure.Reason.COURSE_FULL,assertThrows(EnrollmentFailure.class,()->enrollments.renew(3,e)).reason());
        var persistedBefore=text("SELECT status || '|' || updated_at FROM payments WHERE id="+p.id().value());
        assertEquals("EXPIRED",payments.get(3,p.id().value()).status());
        assertEquals(persistedBefore,text("SELECT status || '|' || updated_at FROM payments WHERE id="+p.id().value()));
        enrollments.cancel(4,other.id().value());
        var renewed=enrollments.renew(3,e);assertFalse(renewed.reservationExpired());
        var next=payments.create(3,e).payment();assertNotEquals(p.id(),next.id());
        assertEquals("EXPIRED",text("SELECT status FROM payments WHERE id="+p.id().value()));
        assertEquals(1,count("SELECT count(*) FROM enrollments WHERE course_id=200 AND (status='ACTIVE' OR (status='PENDING' AND seat_reserved_until>'"+CLOCK.now+"'))"));
    }
    @Test void invalidEnrollmentCourseAndTeacherStatesDoNotCreatePayments()throws Exception {
        long e=reserve();
        sql("UPDATE courses SET status='DRAFT' WHERE id=200");
        assertEquals(PaymentFailure.Reason.COURSE_NOT_PAYABLE,assertThrows(PaymentFailure.class,()->payments.create(3,e)).reason());
        sql("UPDATE courses SET status='PUBLISHED' WHERE id=200");sql("UPDATE users SET locked=true WHERE id=1");
        assertEquals(PaymentFailure.Reason.RECEIVING_ACCOUNT_UNAVAILABLE,assertThrows(PaymentFailure.class,()->payments.create(3,e)).reason());
        sql("UPDATE users SET locked=false WHERE id=1");enrollments.cancel(3,e);
        assertEquals(PaymentFailure.Reason.ENROLLMENT_NOT_PAYABLE,assertThrows(PaymentFailure.class,()->payments.create(3,e)).reason());
        assertEquals(0,count("SELECT count(*) FROM payments WHERE id<>100"));assertEquals(legacyBefore,legacy());
    }
    @Test void accountSelectionAndCreationRaceHaveConsistentSnapshot()throws Exception {
        long e=reserve();account(201,"00987654");
        var pool=Executors.newFixedThreadPool(2);var barrier=new CyclicBarrier(2);var connections=ConcurrentHashMap.<Integer>newKeySet();
        try {
            var a=pool.submit(()->concurrent(barrier,connections,()->payments.create(3,e).payment().id().value()));
            var b=pool.submit(()->concurrent(barrier,connections,()->{context.getBean(ReceivingAccountReviewService.class).review(2,201,true,null);return 1L;}));
            long id=a.get(15,TimeUnit.SECONDS);b.get(15,TimeUnit.SECONDS);var payment=payments.get(3,id);
            assertEquals(payment.receivingAccountId().value()==200?"00123456":"00987654",payment.accountNumber());
            assertTrue(Set.of(200L,201L).contains(payment.receivingAccountId().value()));
            assertEquals(1,count("SELECT count(*) FROM teacher_payment_accounts WHERE teacher_id=1 AND status='ACTIVE'"));
            assertEquals(payment,payments.create(3,e).payment());assertEquals(2,connections.size());
        }finally{pool.shutdownNow();}
    }
    @Test void newMonetaryConstraintsRejectInvalidSnapshots()throws Exception {
        for(String values:List.of("100.50,-1,0,101,1.50","100.50,0,0,101,0","100.50,0,0,100.50,0")) {
            var error=assertThrows(org.postgresql.util.PSQLException.class,()->insertMoney(values));
            assertEquals("23514",error.getSQLState());assertEquals("ck_payments_amounts",error.getServerErrorMessage().getConstraint());
        }
        insertMoney("100.50,0,0,101,0.50");insertMoney("100.49,0,0,100,-0.49");
        assertEquals(legacyBefore,legacy());
    }
    @Test void defaultPolicyRequiresValidMoneyAndSnapshots()throws Exception {
        long id=insertMoney("100.50,0,0,101,0.50",null,true);
        assertEquals("VND_HALF_UP_V1",text("SELECT monetary_policy FROM payments WHERE id="+id));
        var missing=assertThrows(org.postgresql.util.PSQLException.class,()->insertMoney("100.50,0,0,101,0.50",null,false));
        assertEquals("ck_payment_transfer_snapshot",missing.getServerErrorMessage().getConstraint());
        var invalid=assertThrows(org.postgresql.util.PSQLException.class,()->insertMoney("100.50,0,0,101,0",null,true));
        assertEquals("ck_payments_amounts",invalid.getServerErrorMessage().getConstraint());
    }
    @Test void explicitLegacyInsertCannotBypassNewPolicy()throws Exception {
        long before=count("SELECT count(*) FROM payments");
        var failure=assertThrows(org.postgresql.util.PSQLException.class,()->insertMoney("100.50,0,NULL,100.50,0","LEGACY",false));
        assertEquals("23514",failure.getSQLState());assertEquals("ck_payment_new_policy",failure.getServerErrorMessage().getConstraint());
        assertEquals(before,count("SELECT count(*) FROM payments"));assertEquals(legacyBefore,legacy());
    }
    @Test void newPaymentPolicyCannotBeDowngraded()throws Exception {
        long id=insertMoney("100.50,0,0,101,0.50",null,true);
        String before=text("SELECT to_jsonb(p) FROM payments p WHERE id="+id);
        assertEquals("23514",assertThrows(SQLException.class,()->sql("UPDATE payments SET monetary_policy='LEGACY' WHERE id="+id)).getSQLState());
        assertEquals(before,text("SELECT to_jsonb(p) FROM payments p WHERE id="+id));
    }
    @Test void legacyLifecycleUpdatePreservesHistoricalSnapshot()throws Exception {
        String before=text("SELECT to_jsonb(p)-'status'-'updated_at' FROM payments p WHERE id=100");
        try(var c=connect()) {
            c.setAutoCommit(false);
            try(var s=c.createStatement()) {
                assertEquals(1,s.executeUpdate("UPDATE payments SET status='EXPIRED',updated_at=now() WHERE id=100"));
                try(var r=s.executeQuery("SELECT status,monetary_policy,to_jsonb(p)-'status'-'updated_at' FROM payments p WHERE id=100")) {
                    assertTrue(r.next());assertEquals("EXPIRED",r.getString(1));assertEquals("LEGACY",r.getString(2));assertEquals(before,r.getString(3));
                }
            }finally{c.rollback();}
        }
        assertEquals(legacyBefore,legacy());
    }
    @Test void creationVersusExplicitRenewalPreservesOnePending()throws Exception {
        long e=reserve();var old=payments.create(3,e).payment();CLOCK.now=old.expiresAt();
        String snapshot=text("SELECT to_jsonb(p)-'status'-'updated_at' FROM payments p WHERE id="+old.id().value());
        var pool=Executors.newFixedThreadPool(2);var barrier=new CyclicBarrier(2);var connections=ConcurrentHashMap.<Integer>newKeySet();
        try {
            var creation=pool.submit(()->{
                try{return concurrent(barrier,connections,()->payments.create(3,e).payment().id().value());}
                catch(PaymentFailure failure){assertEquals(PaymentFailure.Reason.RESERVATION_EXPIRED,failure.reason());return 0L;}
            });
            var renewal=pool.submit(()->concurrent(barrier,connections,()->enrollments.renew(3,e).id().value()));
            long created=creation.get(15,TimeUnit.SECONDS);assertEquals(e,renewal.get(15,TimeUnit.SECONDS).longValue());
            assertEquals(2,connections.size());assertEquals("PENDING",text("SELECT status FROM enrollments WHERE id="+e));
            assertEquals("EXPIRED",text("SELECT status FROM payments WHERE id="+old.id().value()));
            assertEquals(created==0?0:1,count("SELECT count(*) FROM payments WHERE enrollment_id="+e+" AND status='PENDING'"));
            var next=payments.create(3,e).payment();if(created!=0)assertEquals(created,next.id().value());
            assertEquals(START.plusSeconds(1800),next.expiresAt());assertNotEquals(old.id(),next.id());
            assertEquals(next,payments.create(3,e).payment());
            assertEquals(1,count("SELECT count(*) FROM payments WHERE enrollment_id="+e+" AND status='PENDING'"));
            assertEquals(snapshot,text("SELECT to_jsonb(p)-'status'-'updated_at' FROM payments p WHERE id="+old.id().value()));assertEquals(legacyBefore,legacy());
        }finally{pool.shutdownNow();}
    }
    @Test void creationVersusCancellationHasOnlyPermittedOutcomes()throws Exception {
        long e=reserve();var pool=Executors.newFixedThreadPool(2);var barrier=new CyclicBarrier(2);var connections=ConcurrentHashMap.<Integer>newKeySet();
        try {
            var creation=pool.submit(()->{
                try{return concurrent(barrier,connections,()->payments.create(3,e).payment().id().value());}
                catch(PaymentFailure failure){assertEquals(PaymentFailure.Reason.ENROLLMENT_NOT_PAYABLE,failure.reason());return 0L;}
            });
            var cancellation=pool.submit(()->{
                try{return concurrent(barrier,connections,()->{assertEquals("CANCELLED",enrollments.cancel(3,e).status());return 1L;});}
                catch(EnrollmentFailure failure){assertEquals(EnrollmentFailure.Reason.PAYMENT_COORDINATION_REQUIRED,failure.reason());return 0L;}
            });
            long created=creation.get(15,TimeUnit.SECONDS),cancelled=cancellation.get(15,TimeUnit.SECONDS);
            assertEquals(2,connections.size());assertEquals(created==0?1L:0L,cancelled);
            assertEquals(created==0?"CANCELLED":"PENDING",text("SELECT status FROM enrollments WHERE id="+e));
            assertEquals(created==0?0:1,count("SELECT count(*) FROM payments WHERE enrollment_id="+e));
            if(created!=0){var p=payments.get(3,created);assertEquals("PENDING",p.status());assertEquals(START.plusSeconds(900),p.expiresAt());assertEquals(p,payments.create(3,e).payment());}
            assertEquals(legacyBefore,legacy());
        }finally{pool.shutdownNow();}
    }
    void insertMoney(String values)throws Exception {insertMoney(values,"VND_HALF_UP_V1",true);}
    long insertMoney(String values,String policy,boolean snapshots)throws Exception {
        String code="ELP"+UUID.randomUUID().toString().replace("-","").substring(0,22).toUpperCase(Locale.ROOT);
        return count("INSERT INTO payments(enrollment_id,teacher_payment_account_id,payment_code,provider,original_amount,discount_amount,discount_percent,final_amount,rounding_adjustment,currency,status,expires_at,created_at,updated_at"
            +(policy==null?"":",monetary_policy")+(snapshots?",bank_bin,bank_name,account_number,account_holder_name,qr_payload":"")
            +") VALUES (100,200,'"+code+"','VIETQR',"+values+",'VND','EXPIRED',now()+interval '1 hour',now(),now()"
            +(policy==null?"":",'"+policy+"'")+(snapshots?",'970436','Bank','00123456','Teacher',repeat('0',40)":"")+") RETURNING id");
    }
}
