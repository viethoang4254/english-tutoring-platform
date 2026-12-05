package com.englishlearning.features.reminder;

import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Multipart;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.junit.jupiter.api.Test;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import static org.junit.jupiter.api.Assertions.*;

class LessonReminderEmailTests {
    private static final URI SCHEDULE = URI.create("https://example.invalid/student/dashboard/schedule");
    private static final String STUDENT = "student@example.invalid";
    private static final String SENDER = "teacher@example.invalid";

    private SessionReminderWorker.Recipient recipient(String email, String title) {
        return new SessionReminderWorker.Recipient(email, "An <Phạm>", "Nghe & nói", 3, title,
                Instant.parse("2026-12-03T17:30:00Z"), 83);
    }

    @Test void serializedReminderHasOneGuestAndEquivalentUnicodeTextAndHtml() throws Exception {
        var factory = new JavaMailSenderImpl();
        var message = factory.createMimeMessage();
        LessonReminderEmail.compose(message, SENDER, recipient(STUDENT, "Chào hỏi <b> https://meet.google.com/test"), SCHEDULE);
        var out = new ByteArrayOutputStream();
        message.writeTo(out);
        var parsed = new MimeMessage(factory.getSession(), new ByteArrayInputStream(out.toByteArray()));
        assertEquals(SENDER, InternetAddress.toString(parsed.getFrom()));
        assertEquals(STUDENT, InternetAddress.toString(parsed.getAllRecipients()));
        assertNull(parsed.getRecipients(Message.RecipientType.CC));
        assertNull(parsed.getRecipients(Message.RecipientType.BCC));
        assertTrue(parsed.getSubject().contains("Nghe & nói"));
        assertTrue(parsed.isMimeType("multipart/alternative"));
        var alternatives = (Multipart) parsed.getContent();
        assertEquals(2, alternatives.getCount());
        assertTrue(alternatives.getBodyPart(0).isMimeType("text/plain"));
        assertTrue(alternatives.getBodyPart(1).isMimeType("text/html"));
        for (int i = 0; i < alternatives.getCount(); i++) {
            assertTrue(alternatives.getBodyPart(i).getContentType().toLowerCase(Locale.ROOT).contains("utf-8"));
            String part = (String) alternatives.getBodyPart(i).getContent();
            assertTrue(part.contains("00:30"));
            assertTrue(part.contains("04/12/2026"));
            assertTrue(part.contains("Buổi 3"));
            assertTrue(part.contains("Chào hỏi"));
            assertFalse(part.contains("meet.google.com"));
            assertTrue(part.contains(SCHEDULE + "?day=2026-12-04#session-83"));
        }
        String plain = (String) alternatives.getBodyPart(0).getContent();
        assertTrue(plain.contains("An <Phạm>"));
        String html = (String) alternatives.getBodyPart(1).getContent();
        assertTrue(html.contains("An &lt;Phạm&gt;"));
        assertTrue(html.contains("Nghe &amp; nói"));
        assertTrue(html.contains("&lt;b&gt;"));
        assertTrue(html.contains("Mở lịch học"));
        assertFalse(html.toLowerCase(Locale.ROOT).contains("<img"));
    }

    @Test void missingLessonTitleFallsBackToActualSessionNumber() throws Exception {
        var message = new JavaMailSenderImpl().createMimeMessage();
        LessonReminderEmail.compose(message, SENDER, recipient(STUDENT, null), SCHEDULE);
        message.saveChanges();
        var alternatives = (Multipart) message.getContent();
        for (int i = 0; i < alternatives.getCount(); i++) {
            String part = (String) alternatives.getBodyPart(i).getContent();
            assertTrue(part.contains("Buổi 3"));
            assertFalse(part.contains("Buổi 3 —"));
            assertFalse(part.contains("null"));
        }
    }

    @Test void rejectsRecipientListsGroupsDisplayNamesAndInjectedHeaders() {
        for (String email : List.of("a@example.invalid,b@example.invalid", "Team: a@example.invalid;",
                "A <a@example.invalid>", "a@example.invalid\r\nBcc: b@example.invalid")) {
            var message = new JavaMailSenderImpl().createMimeMessage();
            assertThrows(MessagingException.class,
                    () -> LessonReminderEmail.compose(message, SENDER, recipient(email, "Chào hỏi"), SCHEDULE));
        }
    }
}
