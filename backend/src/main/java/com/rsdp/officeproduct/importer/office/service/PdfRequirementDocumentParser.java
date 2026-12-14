package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.util.Locale;

@Service
public class PdfRequirementDocumentParser implements RequirementDocumentParser {
    private static final String PARSER_VERSION = "pdfbox-text-v1";
    private static final String EMPTY_TEXT_MESSAGE = "未读取到可总结的文字，扫描件请先转换为文字型文档";

    private final RequirementsAttachmentProperties properties;

    public PdfRequirementDocumentParser(RequirementsAttachmentProperties properties) {
        this.properties = properties;
    }

    @Override
    public ParsedRequirementDocument parse(String extension, byte[] content) {
        if (extension == null || !extension.toLowerCase(Locale.ROOT).equals("pdf")) {
            throw new BusinessException("仅支持 PDF、DOC、DOCX 需求文档");
        }
        if (content == null || content.length == 0) {
            throw new BusinessException("需求文档不能为空");
        }
        try (PDDocument document = Loader.loadPDF(content)) {
            if (document.isEncrypted()) {
                throw new BusinessException("PDF 已加密，请上传未加密的文字型 PDF");
            }
            return parsed(new PDFTextStripper().getText(document));
        } catch (InvalidPasswordException error) {
            throw new BusinessException("PDF 已加密，请上传未加密的文字型 PDF");
        } catch (IOException | RuntimeException error) {
            if (error instanceof BusinessException businessException) throw businessException;
            throw new BusinessException("无法读取 PDF，请确认文件完整且扩展名与内容一致");
        }
    }

    private ParsedRequirementDocument parsed(String extracted) {
        String text = extracted.replace("\r\n", "\n").replace('\r', '\n').trim();
        if (text.isEmpty()) throw new BusinessException(EMPTY_TEXT_MESSAGE);
        if (text.length() > properties.getMaxExtractedTextChars()) {
            throw new BusinessException("文档提取文字不能超过 " + properties.getMaxExtractedTextChars() + " 字，请拆分后上传");
        }
        return new ParsedRequirementDocument(text, PARSER_VERSION);
    }
}
