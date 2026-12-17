package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class SpaceStructureDocumentTextExtractorTest {

    private SpaceStructureProperties properties;
    private SpaceStructureDocumentTextExtractor extractor;

    @BeforeEach
    void setup() {
        properties = new SpaceStructureProperties();
        properties.setPdfDpi(72);
        properties.setAutoPageLimit(3);
        properties.setMaxSelectablePages(100);
        properties.setMaxExtractedTextChars(100_000);
        RequirementsAttachmentProperties attachmentProperties = new RequirementsAttachmentProperties();
        attachmentProperties.setMaxExtractedTextChars(100_000);
        extractor = new SpaceStructureDocumentTextExtractor(properties, new WordRequirementDocumentParser(attachmentProperties));
    }

    @Test
    void countsPdfPagesAndExtractsSelectedTextPages() throws Exception {
        byte[] pdf = pdfWithPages("1F RECEPTION", "2F OFFICE OPEN", "3F BOSS", "4F TRAIN");
        assertEquals(4, extractor.inspectPageCount("pdf", pdf));

        var extracted = extractor.extract("pdf", pdf, "2-3");

        assertEquals(4, extracted.pageCount());
        List<SpaceStructureDocumentTextExtractor.PageText> pages = extracted.pages();
        assertEquals(2, pages.size());
        assertEquals(2, pages.get(0).pageNumber());
        assertTrue(pages.get(0).text().contains("2F OFFICE OPEN"));
        assertTrue(pages.get(1).text().contains("3F BOSS"));
        assertNull(pages.get(0).imagePng());
    }

    @Test
    void requiresPageRangeWhenPdfExceedsAutoLimit() throws Exception {
        byte[] pdf = pdfWithPages("1", "2", "3", "4");

        BusinessException error = assertThrows(BusinessException.class, () -> extractor.extract("pdf", pdf, " "));

        assertTrue(error.getMessage().contains("超过 3 页"));
    }

    @Test
    void allowsWholeSmallerPdfWithoutPageRange() throws Exception {
        byte[] pdf = pdfWithPages("1F RECEPTION", "2F MEETING");

        var extracted = extractor.extract("pdf", pdf, null);

        assertEquals(2, extracted.pages().size());
        assertTrue(extracted.pages().get(0).text().contains("1F RECEPTION"));
    }

    @Test
    void rejectsInvalidPageRanges() throws Exception {
        byte[] pdf = pdfWithPages("1", "2", "3", "4");

        assertThrows(BusinessException.class, () -> extractor.extract("pdf", pdf, "0-2"));
        assertThrows(BusinessException.class, () -> extractor.extract("pdf", pdf, "2-5"));
        assertThrows(BusinessException.class, () -> extractor.extract("pdf", pdf, "abc"));
        assertThrows(BusinessException.class, () -> extractor.extract("pdf", pdf, "3-1"));
    }

    @Test
    void rendersImageForScannedPagesWithoutText() throws Exception {
        byte[] pdf = scannedPdfWithPages(2);

        var extracted = extractor.extract("pdf", pdf, "2");

        assertEquals(1, extracted.pages().size());
        assertTrue(extracted.pages().get(0).text().isBlank());
        assertNotNull(extracted.pages().get(0).imagePng());
        assertTrue(extracted.pages().get(0).imagePng().length > 100);
    }

    @Test
    void limitsScannedPagesToConfiguredBudget() throws Exception {
        properties.setMaxOcrPages(1);
        byte[] pdf = scannedPdfWithPages(2);

        BusinessException error = assertThrows(BusinessException.class, () -> extractor.extract("pdf", pdf, "1-2"));

        assertTrue(error.getMessage().contains("扫描页"));
    }

    @Test
    void extractsDocxTextAndRejectsUnsupportedExtensions() throws Exception {
        byte[] docx = docxWithText("1F 会议区 大会议室");
        var extracted = extractor.extract("docx", docx, null);

        assertEquals(0, extracted.pageCount());
        assertEquals(1, extracted.pages().size());
        assertTrue(extracted.pages().get(0).text().contains("1F 会议区 大会议室"));

        assertThrows(BusinessException.class, () -> extractor.extract("txt", "hello".getBytes(StandardCharsets.UTF_8), null));
        assertThrows(BusinessException.class, () -> extractor.extract("pdf", "not a pdf".getBytes(StandardCharsets.UTF_8), null));
    }

    static byte[] pdfWithPages(String... lines) throws Exception {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            var font = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            for (String line : lines) {
                PDPage page = new PDPage();
                document.addPage(page);
                try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
                    stream.beginText();
                    stream.setFont(font, 14);
                    stream.newLineAtOffset(50, 700);
                    stream.showText(line);
                    stream.endText();
                }
            }
            document.save(output);
            return output.toByteArray();
        }
    }

    static byte[] scannedPdfWithPages(int pageCount) throws Exception {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            for (int i = 0; i < pageCount; i++) {
                PDPage page = new PDPage();
                document.addPage(page);
                try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
                    stream.addRect(70, 70, 300, 300);
                    stream.fill();
                }
            }
            document.save(output);
            return output.toByteArray();
        }
    }

    static byte[] docxWithText(String text) throws Exception {
        try (XWPFDocument document = new XWPFDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            document.createParagraph().createRun().setText(text);
            document.write(output);
            return output.toByteArray();
        }
    }
}
