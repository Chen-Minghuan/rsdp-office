package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import com.rsdp.officeproduct.importer.office.service.RequirementDocumentParser.ParsedRequirementDocument;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.poi.hwpf.HWPFDocument;
import org.apache.poi.poifs.crypt.EncryptionInfo;
import org.apache.poi.poifs.crypt.EncryptionMode;
import org.apache.poi.poifs.crypt.Encryptor;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.zip.GZIPInputStream;

import static org.junit.jupiter.api.Assertions.*;

class RequirementDocumentParserTest {

    /** Apache POI's blank DOC template; all actual DOC fixtures are populated and written by HWPF in memory. */
    private static final String EMPTY_DOC_TEMPLATE_GZIP_BASE64 = """
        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
        """;

    /** Apache POI's valid body/table DOC, serialized again by HWPF for each test; no customer document is used. */
    private static final String TABLE_DOC_TEMPLATE_GZIP_BASE64 = """
        H4sIABgYHWsC/+1cW2wUVRj+Z/bWC5el2IJQy1DqJaGs7RakJdD0RqFGaNPW8CCGzHan7cJ2d9mdUhBN+uCFRB+wEjTaRImgDxJT
        tfJkAhIefPCCJJDgizUxxAcSgfAgkrL+/zlnlu2wvWzxBpxv+8//n/t9dr6zc3r2hwVjRz5b8gvYUAsOuJXMBXean4Ky3HJ4AVYI
        v1vJZJK8NJSkxD2Fy8e+ht2Q68ShKziZGlkE+lxBmQeBnYGd5kpzJdyBXGcRlMwBKKpXmFyBqZFMzp/WtvA8uw4J15DNnkw/lJbD
        6RlorDx8L7Tl/zpO6ROoLwn3bHUb5qOible4eya6DHU9JrqO9hrs/Qvo3oN2YYbeHLKVZ8d09dsjynUrmfvz0jT5uZXMmsLzMuQz
        lKF/MuEjoFkHMCr0dONuz4/q8XRafcAWbk8/W7QpE8v/Scwj74L97y397bRin2+0OoqmaPd/g87eUELDP13bFo0HtWC0q7/PiJia
        2aub2oCe0Lrihm4aQa0/EYr08Eg1a7XDWke736dpLabWFY2YeihCWcT0uN4T12O95egw9UDYoNBEKGFS2mi35tfi0QGMGQlqVRgU
        7u+LcJeudYcievh2Dr65jUY4rFWWV3qE4beMKg+3/FaY3wrzUxhrkWnsNalZASMcHcDGGLw6vrkgMRHiPi/xQEKh8X8X5UOU4yhf
        opxAOYnyDcqPKOfEHBlPT/nnzBw/x2aRJt0xLgdpCizB75QyZVGZoh4Og+vCYid+uWSSnAt54DiULM4/WlRe6mCJ2KN7XjbjD+Pj
        4zfHx2/clP1+D0NVFFAduPAdiisvrxiWjZx9UhsZ27B8JMdTirLi4AeuMpRHR2RfSUjc3yiA+fgloMBzqFXhhyy07mpSZWzUDVsh
        CnHoAx3CwBmtE/o252Z4ZlwP9XXXkkdQE9NpAgO6MVU/pjNBgza04yg97BqDXvRrxrwjGGoHcSUHp1NsR4m+qpwa17djTHyCdaTZ
        zjTbJaJdQ/Ew6xzK7ykfJ0oySe2aCw1YnwDWqxXrZGL94+iiaw8shHpYB9shASHsixi2yYBVGEfHGGT7IIhpuyBZpwwq7AmG5I+P
        I2ot1KaeaCytetOaUYFfz1DHG7Cp6CBtG6huh8vpUh3O115g0QZzrK0Si7axahhYHQ0HyIAB1O1YARqmCIavwXxUcLkUVfG4VZcH
        0rd2OAbp0gH7ME0AU9LgVj3GSs93O1XCpKXXY5eExIQoxQ68mnNgMcBZ7MNeNkLPbE80b0XhT5jqhOdNNpTg8Cp3+Fo+ZQ65LGeP
        Y+5TnlEYxeGNV/wDDw8oMSWZLEgt+U5cyCE2D/lVR9nGbhlBtPii6GdzNcJuAybG15k1gJpSdGFcg/kZLE0/W2QRXHTpOdXAWrwu
        1DScs+3gF+VPtWSnCpOQkJCQkJCQkJB4IHErSXRMvcOfyNjYK+9fu9Ha6/3kzRxY+fgXF4lPjGLAAhF+UBCCdzhbhzFOuuEycNZN
        G8/0/ghxPWKgxbQRTYQXdS7qzQrtPyCZVfgvxjGFU/4XFXqwBzig8F+AD6GmNwSGFc5gj6JeiPq4+IX9Vyy0BPUGuLvfMwHJQYlF
        RDEfsqn8hmhAazVNIx4w4khKgqk46G+381G2RuN9etgXjJoQnyoPqnsl8HTUni2hrng0Ee02ebWqfRXQV0d5v/HqJlLMrh5dT78u
        M/vMupfJdog6WLzZriUkJCQkJCQkJCQkJCQkJuP/5KOe/+78sG+p9623kf+X3/i0iXi9zW8vEs/VgrcTB+0FztVjYg/gDeB7AIeA
        7xsMoywiDi+48nHgnH5UcOCvgL8lfQb4HsC3wPMutHF9itvY0tBIVDkc1Lbo8V2GmeCc1+LCdk5cWZjDygRRdiZd4uXp7novYY6X
        V7hEdEBnyAwbqWql9kwImvB8SvR7rXCTTfsiO9pamnZseralKdUD9bTLgLIfKqEC1kAzXteCH6+r0LUa9Ua0KvHThP6rMH4DfmrQ
        qmCfahQ/i1nF4jbDS3IpSEhISEhISEhISEhI3NeweCZxUafg7ERXPcD/r0Ou4KD5gocTJ58nOD6FE6cvEHycTt8XCv6+SIQ/DOyQ
        GixFKUZ5RFDiZSJ8HKVU2JZI/HugQwNR9jr2RvaCdhz2ZTV/isClWHnRHHLn8r2kUzy4OT3uyMVdw/S+Ap0rGRR+ldCZOkMxG8zD
        2ZvenpmkYccZxFEI6wXzJtuL6jPFElAVWjPZlA9p5bugg5Xax07H7IMWLL07deLGhBA7ITM5nsDyVbF2Z1q+d0L59pZnV59qLD/b
        /l+cVr4CjezYSgxacRbszHr8C9h5Rn7Pyqb/rZJ4qQb2gAltbC2Es5z/yrTzz5r3lv677+HZ9r/9/i/vuQ8uFBx9Rx6fQ/Z7N61T
        2ztpTWIPnD0TbOkgP/Rii5lsnxXuq4brNZ/vls9X/3f8BRLxjmQATAAA
        """;

    private RequirementsAttachmentProperties properties;
    private RequirementDocumentParser pdfParser;
    private RequirementDocumentParser wordParser;

    @BeforeEach
    void setup() {
        properties = new RequirementsAttachmentProperties();
        properties.setMaxExtractedTextChars(100_000);
        pdfParser = new PdfRequirementDocumentParser(properties);
        wordParser = new WordRequirementDocumentParser(properties);
    }

    @Test
    void extractsPdfBodyAndTableTextInOrderWithNormalizedNewlines() throws Exception {
        ParsedRequirementDocument result = pdfParser.parse("PDF", pdfWithPositionedTable());

        assertEquals("Project requirements\nRoom Seats Budget\nOpen office 60 120000", result.text());
        assertFalse(result.parserVersion().isBlank());
    }

    @Test
    void extractsDocxBodyAndRealTableTextInDocumentOrder() throws Exception {
        ParsedRequirementDocument result = wordParser.parse("docx", docxWithTable());

        assertOrderedText(result.text(), "项目需求", "空间", "人数", "开放办公区", "60");
        assertFalse(result.text().contains("\r"));
        assertFalse(result.parserVersion().isBlank());
    }

    @Test
    void extractsDocBodyAndRealTableTextInDocumentOrder() throws Exception {
        ParsedRequirementDocument result = wordParser.parse("doc", docWithTable());

        assertOrderedText(result.text(), "This is a Word document", "Cell 1,1", "Cell 1,2",
            "Cell 2,1", "Cell 2,3", "This text is below the table.");
        assertFalse(result.text().contains("\r"));
        assertFalse(result.parserVersion().isBlank());
    }

    @ParameterizedTest
    @ValueSource(strings = {"pdf", "doc", "docx"})
    void rejectsDocumentsWithoutExtractableText(String extension) throws Exception {
        byte[] content = switch (extension) {
            case "pdf" -> pdf();
            case "doc" -> doc();
            default -> docx();
        };

        BusinessException error = assertThrows(BusinessException.class, () -> parse(extension, content));

        assertEquals("未读取到可总结的文字，扫描件请先转换为文字型文档", error.getMessage());
    }

    @Test
    void rejectsImageOnlyPdfInsteadOfPretendingToRunOcr() throws Exception {
        BusinessException error = assertThrows(BusinessException.class,
            () -> pdfParser.parse("pdf", imageOnlyPdf()));

        assertEquals("未读取到可总结的文字，扫描件请先转换为文字型文档", error.getMessage());
    }

    @Test
    void rejectsEncryptedPdfClearly() throws Exception {
        BusinessException error = assertThrows(BusinessException.class,
            () -> pdfParser.parse("pdf", encryptedPdf()));

        assertTrue(error.getMessage().contains("加密"));
    }

    @Test
    void rejectsEncryptedPdfWithEmptyUserPasswordClearly() throws Exception {
        BusinessException error = assertThrows(BusinessException.class,
            () -> pdfParser.parse("pdf", encryptedPdf("")));

        assertEquals("PDF 已加密，请上传未加密的文字型 PDF", error.getMessage());
    }

    @Test
    void rejectsStandardEncryptedDocxClearly() throws Exception {
        BusinessException error = assertThrows(BusinessException.class,
            () -> wordParser.parse("docx", encryptedDocx()));

        assertEquals("Word 文档已加密，请上传未加密的文字型文档", error.getMessage());
    }

    @Test
    void rejectsSyntheticEncryptedDocContainerClearly() throws Exception {
        BusinessException error = assertThrows(BusinessException.class,
            () -> wordParser.parse("doc", syntheticEncryptedDocContainer()));

        assertEquals("Word 文档已加密，请上传未加密的文字型文档", error.getMessage());
    }

    @Test
    void rejectsRealMicrosoftWordEncryptedDocClearly() throws Exception {
        byte[] content;
        try (var input = new ClassPathResource("fixtures/encrypted-requirement.doc").getInputStream()) {
            content = input.readAllBytes();
        }

        BusinessException error = assertThrows(BusinessException.class, () -> wordParser.parse("doc", content));

        assertEquals("Word 文档已加密，请上传未加密的文字型文档", error.getMessage());
    }

    @ParameterizedTest
    @ValueSource(strings = {"pdf", "doc", "docx"})
    void rejectsCorruptDocumentsClearly(String extension) {
        byte[] corrupt = "not a real customer document".getBytes(StandardCharsets.UTF_8);

        BusinessException error = assertThrows(BusinessException.class, () -> parse(extension, corrupt));

        assertTrue(error.getMessage().contains("无法读取"));
    }

    @Test
    void rejectsContentWhoseSignatureDoesNotMatchItsExtension() throws Exception {
        byte[] pdf = pdf("Text PDF");
        byte[] docx = docx("Text DOCX");

        assertThrows(BusinessException.class, () -> wordParser.parse("doc", pdf));
        assertThrows(BusinessException.class, () -> wordParser.parse("docx", pdf));
        assertThrows(BusinessException.class, () -> pdfParser.parse("pdf", docx));
    }

    @Test
    void rejectsUnsupportedExtensionsAndEmptyInput() {
        assertThrows(BusinessException.class, () -> wordParser.parse("txt", new byte[] {1}));
        assertThrows(BusinessException.class, () -> pdfParser.parse("docx", new byte[] {1}));
        assertThrows(BusinessException.class, () -> pdfParser.parse("pdf", new byte[0]));
    }

    @Test
    void rejectsExtractedTextAboveTheConfiguredLimit() throws Exception {
        properties.setMaxExtractedTextChars(8);

        BusinessException error = assertThrows(BusinessException.class,
            () -> wordParser.parse("docx", docx("123456789")));

        assertTrue(error.getMessage().contains("8"));
    }

    private ParsedRequirementDocument parse(String extension, byte[] content) {
        return extension.equals("pdf") ? pdfParser.parse(extension, content) : wordParser.parse(extension, content);
    }

    private static void assertOrderedText(String text, String... fragments) {
        int previous = -1;
        for (String fragment : fragments) {
            int current = text.indexOf(fragment);
            assertTrue(current > previous, () -> "Missing or out-of-order fragment " + fragment + " in: " + text);
            previous = current;
        }
    }

    private static byte[] pdf(String... lines) throws IOException {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            document.addPage(page);
            if (lines.length > 0) {
                try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
                    stream.beginText();
                    stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                    stream.setLeading(16);
                    stream.newLineAtOffset(72, 720);
                    for (String line : lines) {
                        stream.showText(line);
                        stream.newLine();
                    }
                    stream.endText();
                }
            }
            document.save(output);
            return output.toByteArray();
        }
    }

    private static byte[] pdfWithPositionedTable() throws IOException {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            document.addPage(page);
            try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
                stream.beginText();
                stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                stream.newLineAtOffset(72, 740);
                stream.showText("Project requirements");
                stream.newLineAtOffset(0, -20);
                stream.showText("Room");
                stream.newLineAtOffset(180, 0);
                stream.showText("Seats");
                stream.newLineAtOffset(100, 0);
                stream.showText("Budget");
                stream.newLineAtOffset(-280, -20);
                stream.showText("Open office");
                stream.newLineAtOffset(180, 0);
                stream.showText("60");
                stream.newLineAtOffset(100, 0);
                stream.showText("120000");
                stream.endText();
            }
            document.save(output);
            return output.toByteArray();
        }
    }

    private static byte[] encryptedPdf() throws IOException {
        return encryptedPdf("user-password");
    }

    private static byte[] encryptedPdf(String userPassword) throws IOException {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            document.addPage(page);
            try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
                stream.beginText();
                stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                stream.newLineAtOffset(72, 720);
                stream.showText("Encrypted requirements");
                stream.endText();
            }
            StandardProtectionPolicy policy = new StandardProtectionPolicy(
                "owner-password", userPassword, new AccessPermission());
            policy.setEncryptionKeyLength(128);
            document.protect(policy);
            document.save(output);
            return output.toByteArray();
        }
    }

    private static byte[] encryptedDocx() throws Exception {
        byte[] docx = docx("Encrypted requirements");
        try (POIFSFileSystem fileSystem = new POIFSFileSystem();
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            EncryptionInfo encryptionInfo = new EncryptionInfo(EncryptionMode.standard);
            Encryptor encryptor = encryptionInfo.getEncryptor();
            encryptor.confirmPassword("password");
            try (OutputStream encryptedPackage = encryptor.getDataStream(fileSystem)) {
                encryptedPackage.write(docx);
            }
            fileSystem.writeFilesystem(output);
            return output.toByteArray();
        }
    }

    private static byte[] syntheticEncryptedDocContainer() throws IOException {
        try (POIFSFileSystem fileSystem = new POIFSFileSystem();
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            fileSystem.getRoot().createDocument("EncryptionInfo",
                new ByteArrayInputStream(new byte[] {4, 0, 2, 0}));
            fileSystem.writeFilesystem(output);
            return output.toByteArray();
        }
    }

    private static byte[] imageOnlyPdf() throws IOException {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            document.addPage(page);
            BufferedImage image = new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB);
            try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
                stream.drawImage(LosslessFactory.createFromImage(document, image), 72, 720, 8, 8);
            }
            document.save(output);
            return output.toByteArray();
        }
    }

    private static byte[] docx(String... paragraphs) throws IOException {
        try (XWPFDocument document = new XWPFDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            for (String paragraph : paragraphs) {
                document.createParagraph().createRun().setText(paragraph);
            }
            document.write(output);
            return output.toByteArray();
        }
    }

    private static byte[] docxWithTable() throws IOException {
        try (XWPFDocument document = new XWPFDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            document.createParagraph().createRun().setText("项目需求");
            XWPFTable table = document.createTable(2, 2);
            List<String> values = List.of("空间", "人数", "开放办公区", "60");
            for (int row = 0; row < 2; row++) {
                for (int column = 0; column < 2; column++) {
                    table.getRow(row).getCell(column).setText(values.get(row * 2 + column));
                }
            }
            document.write(output);
            return output.toByteArray();
        }
    }

    private static HWPFDocument emptyDocument() throws IOException {
        byte[] compressed = Base64.getMimeDecoder().decode(EMPTY_DOC_TEMPLATE_GZIP_BASE64);
        try (GZIPInputStream input = new GZIPInputStream(new ByteArrayInputStream(compressed))) {
            return new HWPFDocument(new ByteArrayInputStream(input.readAllBytes()));
        }
    }

    private static HWPFDocument tableDocument() throws IOException {
        byte[] compressed = Base64.getMimeDecoder().decode(TABLE_DOC_TEMPLATE_GZIP_BASE64);
        try (GZIPInputStream input = new GZIPInputStream(new ByteArrayInputStream(compressed))) {
            return new HWPFDocument(new ByteArrayInputStream(input.readAllBytes()));
        }
    }

    private static byte[] doc(String... paragraphs) throws IOException {
        try (HWPFDocument document = emptyDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            for (String paragraph : paragraphs) {
                document.getRange().insertAfter(paragraph + "\r");
            }
            document.write(output);
            return output.toByteArray();
        }
    }

    private static byte[] docWithTable() throws IOException {
        try (HWPFDocument document = tableDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            document.write(output);
            return output.toByteArray();
        }
    }
}
