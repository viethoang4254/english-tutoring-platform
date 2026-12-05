package com.englishlearning.features.reminder;

import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import java.net.URI;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import org.springframework.web.util.HtmlUtils;

final class LessonReminderEmail {
    private static final DateTimeFormatter VIETNAM_TIME = DateTimeFormatter
            .ofPattern("HH:mm 'ngày' dd/MM/yyyy", Locale.ROOT).withZone(ZoneId.of("Asia/Ho_Chi_Minh"));

    private LessonReminderEmail() {}

    static void compose(MimeMessage mail, String from, SessionReminderWorker.Recipient student, URI schedule)
            throws MessagingException {
        mail.setFrom(singleMailbox(from));
        mail.setRecipient(Message.RecipientType.TO, singleMailbox(student.email()));

        String name = field(student.name());
        String course = field(student.course());
        String lesson = "Buổi " + student.number();
        if (student.title() != null && !student.title().isBlank()) lesson += " — " + field(student.title().strip());
        String time = VIETNAM_TIME.format(student.start()) + " (giờ Việt Nam)";
        String day = student.start().atZone(VIETNAM_TIME.getZone()).toLocalDate().toString();
        String link = schedule + "?day=" + day + "#session-" + student.sessionId();
        mail.setSubject("Nhắc lịch học: " + course + " — Buổi " + student.number(), "UTF-8");

        String plain = """
                Tiếng Anh Cùng Gia Sư

                Buổi học của bạn sắp bắt đầu

                Chào %s,
                Hẹn gặp bạn lúc %s.

                Khóa học: %s
                Buổi học: %s

                Đăng nhập để xem lịch và vào lớp qua Google Meet.
                Mở lịch học: %s

                Chúc bạn có một buổi học hiệu quả!
                """.formatted(name, time, course, lesson, link);

        String html = """
                <!doctype html>
                <html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
                <title>Nhắc lịch học</title></head>
                <body style="margin:0;background:#f2f6f3;color:#19382d;font:16px/1.55 Arial,Helvetica,sans-serif;">
                <table role="presentation" width="100%%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 12px;">
                <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #d4e2d9;border-top:4px solid #176548;border-radius:8px;text-align:left;">
                <tr><td style="padding:20px 24px;border-bottom:1px solid #e2ebe5;color:#176548;font-size:16px;font-weight:bold;">Tiếng Anh Cùng Gia Sư</td></tr>
                <tr><td style="padding:24px;overflow-wrap:anywhere;">
                <h1 style="margin:0 0 16px;font-size:26px;line-height:1.22;color:#153e2d;">Buổi học của bạn sắp bắt đầu</h1>
                <p style="margin:0 0 16px;">Chào %s,<br>Hẹn gặp bạn lúc <strong>%s</strong>.</p>
                <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="background:#eef6f1;border-left:3px solid #479269;">
                <tr><td style="padding:12px 16px 0;color:#456454;font-size:13px;">Khóa học</td></tr>
                <tr><td style="padding:0 16px 8px;font-weight:bold;">%s</td></tr>
                <tr><td style="padding:0 16px;color:#456454;font-size:13px;">Buổi học</td></tr>
                <tr><td style="padding:0 16px 12px;">%s</td></tr></table>
                <p style="margin:18px 0 12px;">Đăng nhập để xem lịch và vào lớp qua Google Meet.</p>
                <a href="%s" style="display:inline-block;background:#176548;color:#fff;padding:11px 20px;border-radius:6px;font-weight:bold;text-decoration:none;">Mở lịch học</a>
                <p style="margin:20px 0 0;color:#456454;">Chúc bạn có một buổi học hiệu quả!</p>
                </td></tr></table></td></tr></table></body></html>
                """.formatted(escape(name), escape(time), escape(course), escape(lesson), escape(link));

        var textPart = new MimeBodyPart();
        textPart.setText(plain, "UTF-8");
        var htmlPart = new MimeBodyPart();
        htmlPart.setText(html, "UTF-8", "html");
        var alternatives = new MimeMultipart("alternative");
        alternatives.addBodyPart(textPart);
        alternatives.addBodyPart(htmlPart);
        mail.setContent(alternatives);
    }

    private static InternetAddress singleMailbox(String value) throws AddressException {
        if (value == null || value.chars().anyMatch(Character::isISOControl)) throw new AddressException("Invalid reminder mailbox");
        var mailbox = new InternetAddress(value, true);
        mailbox.validate();
        if (mailbox.isGroup() || !value.equals(mailbox.getAddress())) throw new AddressException("Expected a single reminder mailbox");
        return mailbox;
    }

    private static String field(String value) {
        return value.replaceAll("[\\p{Cntrl}\\p{Zl}\\p{Zp}]", " ")
                .replaceAll("(?i)(?:https?://|www\\.|meet\\.google\\.com)\\S*", "[liên kết]");
    }

    private static String escape(String text) {
        return HtmlUtils.htmlEscape(text, "UTF-8");
    }
}
