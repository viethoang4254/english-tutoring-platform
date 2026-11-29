package com.englishlearning.features.assignment.document;

import com.englishlearning.features.course.service.CourseFailure;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import java.util.zip.*;
import javax.xml.stream.*;
import org.springframework.web.multipart.MultipartFile;

public record AssignmentDocumentFile(String name, String type, String extension, byte[] bytes) {
    public static final int MAX = 5 * 1024 * 1024;
    public static final String PDF = "application/pdf";
    public static final String DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    static AssignmentDocumentFile parse(MultipartFile file) {
        if (file == null || file.isEmpty() || file.getSize() > MAX) throw invalid();
        String name = Normalizer.normalize(Objects.toString(file.getOriginalFilename(), ""), Normalizer.Form.NFC).strip();
        if (name.length() > 180 || !name.matches("[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N} _().-]*\\.[a-zA-Z]+")) throw invalid();
        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = switch (extension) { case "pdf" -> PDF; case "docx" -> DOCX; default -> throw invalid(); };
        if (!type.equalsIgnoreCase(file.getContentType())) throw invalid();
        try (InputStream input = file.getInputStream()) {
            byte[] bytes = input.readNBytes(MAX + 1);
            if (bytes.length > MAX || bytes.length != file.getSize()) throw invalid();
            if (PDF.equals(type)) {
                String header = new String(bytes, 0, Math.min(bytes.length, 12), StandardCharsets.ISO_8859_1);
                String tail = new String(bytes, Math.max(0, bytes.length - 1024), Math.min(bytes.length, 1024), StandardCharsets.ISO_8859_1);
                if (!header.matches("(?s)%PDF-(1\\.[0-7]|2\\.0)[\\r\\n].*") || !tail.stripTrailing().endsWith("%%EOF")
                        || !tail.matches("(?s).*startxref\\s+[0-9]+\\s+%%EOF\\s*")) throw invalid();
            } else {
                checkDocx(bytes);
            }
            return new AssignmentDocumentFile(name, type, extension, bytes);
        } catch (IOException | XMLStreamException e) { throw invalid(); }
    }

    private static void checkDocx(byte[] bytes) throws IOException, XMLStreamException {
        boolean wordDocument = false, correctType = false;
        int expanded = 0;
        Set<String> names = new HashSet<>();
        try (var zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                String name = entry.getName(), lower = name.toLowerCase(Locale.ROOT);
                if (name.startsWith("/") || name.contains("\\") || Arrays.asList(name.split("/")).contains("..")
                        || !names.add(name) || names.size() > 512 || lower.endsWith(".bin")
                        || lower.startsWith("word/embeddings/") || lower.startsWith("word/activex/")) throw invalid();
                boolean inspect = name.equals("word/document.xml") || name.equals("[Content_Types].xml");
                var xml = inspect ? new ByteArrayOutputStream() : null;
                byte[] buffer = new byte[8192];
                for (int n; (n = zip.read(buffer)) != -1; ) {
                    expanded += n;
                    if (expanded > 24 * 1024 * 1024) throw invalid();
                    if (xml != null) xml.write(buffer, 0, n);
                }
                if (xml != null) {
                    boolean document = name.equals("word/document.xml");
                    boolean valid = checkXml(xml.toByteArray(), document);
                    if (document) wordDocument = valid; else correctType = valid;
                }
            }
        }
        if (!wordDocument || !correctType) throw invalid();
    }

    private static boolean checkXml(byte[] bytes, boolean document) throws XMLStreamException {
        var factory = XMLInputFactory.newFactory();
        factory.setProperty(XMLInputFactory.SUPPORT_DTD, false);
        factory.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
        var reader = factory.createXMLStreamReader(new ByteArrayInputStream(bytes));
        try {
            boolean first = true, foundType = false;
            while (reader.hasNext()) {
                int token = reader.next();
                if (token == XMLStreamConstants.DTD || token == XMLStreamConstants.ENTITY_REFERENCE) throw invalid();
                if (token != XMLStreamConstants.START_ELEMENT) continue;
                if (first) {
                    String namespace = reader.getNamespaceURI();
                    if (document && (!"document".equals(reader.getLocalName()) ||
                            !Set.of("http://schemas.openxmlformats.org/wordprocessingml/2006/main",
                                    "http://purl.oclc.org/ooxml/wordprocessingml/main").contains(Objects.toString(namespace, "")))) throw invalid();
                    if (!document && (!"Types".equals(reader.getLocalName()) ||
                            !"http://schemas.openxmlformats.org/package/2006/content-types".equals(namespace))) throw invalid();
                    first = false;
                }
                if (!document && "Override".equals(reader.getLocalName()) &&
                        "/word/document.xml".equals(reader.getAttributeValue(null, "PartName")) &&
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml".equals(reader.getAttributeValue(null,"ContentType"))) {
                    foundType = true;
                }
            }
            return document ? !first : foundType;
        } finally { reader.close(); }
    }

    private static CourseFailure invalid() { return new CourseFailure(CourseFailure.Reason.DOCUMENT_INVALID); }
}
