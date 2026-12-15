package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import org.apache.poi.EncryptedDocumentException;
import org.apache.poi.hwpf.HWPFDocument;
import org.apache.poi.hwpf.extractor.WordExtractor;
import org.apache.poi.poifs.filesystem.FileMagic;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Locale;

@Service
public class WordRequirementDocumentParser implements RequirementDocumentParser {
    private static final String PARSER_VERSION = "poi-word-text-v1";
    private static final String EMPTY_TEXT_MESSAGE = "未读取到可总结的文字，扫描件请先转换为文字型文档";

    private final RequirementsAttachmentProperties properties;

    public WordRequirementDocumentParser(RequirementsAttachmentProperties properties) {
        this.properties = properties;
    }

    @Override
    public ParsedRequirementDocument parse(String extension, byte[] content) {
        String normalized = extension == null ? "" : extension.toLowerCase(Locale.ROOT);
        if (!normalized.equals("doc") && !normalized.equals("docx")) {
            throw new BusinessException("仅支持 PDF、DOC、DOCX 需求文档");
        }
        if (content == null || content.length == 0) {
            throw new BusinessException("需求文档不能为空");
        }
        try {
            rejectEncryptedOleContainer(content);
            String extracted = normalized.equals("docx") ? extractDocx(content) : extractDoc(content);
            return parsed(extracted);
        } catch (EncryptedDocumentException error) {
            throw new BusinessException("Word 文档已加密，请上传未加密的文字型文档");
        } catch (IOException | RuntimeException error) {
            if (error instanceof BusinessException businessException) throw businessException;
            throw new BusinessException("无法读取 Word 文档，请确认文件完整且扩展名与内容一致");
        }
    }

    private void rejectEncryptedOleContainer(byte[] content) throws IOException {
        if (FileMagic.valueOf(content) != FileMagic.OLE2) return;
        try (POIFSFileSystem fileSystem = new POIFSFileSystem(new ByteArrayInputStream(content))) {
            if (fileSystem.getRoot().hasEntry("EncryptionInfo")) {
                throw new EncryptedDocumentException("Word encryption container detected");
            }
        }
    }

    private String extractDocx(byte[] content) throws IOException {
        try (XWPFDocument document = new XWPFDocument(new ByteArrayInputStream(content));
             XWPFWordExtractor extractor = new XWPFWordExtractor(document)) {
            return extractor.getText();
        }
    }

    private String extractDoc(byte[] content) throws IOException {
        try (HWPFDocument document = new HWPFDocument(new ByteArrayInputStream(content));
             WordExtractor extractor = new WordExtractor(document)) {
            return extractor.getText();
        }
    }

    private ParsedRequirementDocument parsed(String extracted) {
        String text = extracted.replace("\r\n", "\n")
            .replace('\r', '\n')
            .replace('\u0007', '\t')
            .replace('\u000b', '\n')
            .replace('\f', '\n')
            .trim();
        if (text.isEmpty()) throw new BusinessException(EMPTY_TEXT_MESSAGE);
        if (text.length() > properties.getMaxExtractedTextChars()) {
            throw new BusinessException("文档提取文字不能超过 " + properties.getMaxExtractedTextChars() + " 字，请拆分后上传");
        }
        return new ParsedRequirementDocument(text, PARSER_VERSION);
    }
}
