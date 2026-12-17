package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class SpaceStructureDocumentTextExtractor {

    private static final Set<String> SUPPORTED_EXTENSIONS = Set.of("pdf", "doc", "docx");
    private static final byte[] DOC_SIGNATURE = {
        (byte) 0xD0, (byte) 0xCF, (byte) 0x11, (byte) 0xE0, (byte) 0xA1, (byte) 0xB1, (byte) 0x1A, (byte) 0xE1
    };
    private static final Pattern PAGE_TOKEN = Pattern.compile("^(\\d+)(?:-(\\d+))?$");

    private final SpaceStructureProperties properties;
    private final WordRequirementDocumentParser wordParser;

    public SpaceStructureDocumentTextExtractor(SpaceStructureProperties properties,
                                               WordRequirementDocumentParser wordParser) {
        this.properties = properties;
        this.wordParser = wordParser;
    }

    public record PageText(int pageNumber, String text, byte[] imagePng) {
    }

    public record ExtractedDocument(int pageCount, List<PageText> pages) {
    }

    public int inspectPageCount(String extension, byte[] content) {
        String normalized = normalizeExtension(extension);
        validateContent(normalized, content);
        if (!"pdf".equals(normalized)) return 0;
        try (PDDocument document = loadPdf(content)) {
            return document.getNumberOfPages();
        } catch (IOException error) {
            throw new BusinessException("无法读取 PDF，请确认文件完整且扩展名与内容一致");
        }
    }

    public ExtractedDocument extract(String extension, byte[] content, String pages) {
        String normalized = normalizeExtension(extension);
        validateContent(normalized, content);
        if ("pdf".equals(normalized)) return extractPdf(content, pages);
        var parsed = wordParser.parse(normalized, content);
        if (!StringUtils.hasText(parsed.text())) {
            throw new BusinessException("未读取到可解析的文字，请确认文档内容");
        }
        return new ExtractedDocument(0, List.of(new PageText(0, parsed.text(), null)));
    }

    private ExtractedDocument extractPdf(byte[] content, String pages) {
        try (PDDocument document = loadPdf(content)) {
            int pageCount = document.getNumberOfPages();
            List<Integer> selected;
            if (!StringUtils.hasText(pages)) {
                if (pageCount > properties.getAutoPageLimit()) {
                    throw new BusinessException("该 PDF 超过 " + properties.getAutoPageLimit()
                        + " 页，请选择页码范围后再解析");
                }
                selected = new ArrayList<>();
                for (int page = 1; page <= pageCount; page++) selected.add(page);
            } else {
                selected = parsePageRange(pages, pageCount, properties.getMaxSelectablePages());
            }
            if (selected.isEmpty()) {
                throw new BusinessException("请至少选择一页再解析");
            }
            List<PageText> result = new ArrayList<>();
            int scannedPages = 0;
            for (int page : selected) {
                String text = normalizeText(extractPageText(document, page));
                if (StringUtils.hasText(text)) {
                    result.add(new PageText(page, text, null));
                } else {
                    scannedPages++;
                    if (scannedPages > properties.getMaxOcrPages()) {
                        throw new BusinessException("扫描页一次最多解析 " + properties.getMaxOcrPages()
                            + " 页，请缩小页码范围");
                    }
                    result.add(new PageText(page, "", renderPagePng(document, page)));
                }
            }
            return new ExtractedDocument(pageCount, result);
        } catch (BusinessException error) {
            throw error;
        } catch (IOException | RuntimeException error) {
            throw new BusinessException("无法读取 PDF，请确认文件完整且扩展名与内容一致");
        }
    }

    private List<Integer> parsePageRange(String pages, int pageCount, int maxSelectable) {
        TreeSet<Integer> selected = new TreeSet<>();
        String[] tokens = pages.split("[,，]");
        for (String raw : tokens) {
            String token = raw.trim();
            if (token.isEmpty()) continue;
            Matcher matcher = PAGE_TOKEN.matcher(token);
            if (!matcher.matches()) {
                throw new BusinessException("页码范围格式不正确，请使用如 1-3 或 1,3,5");
            }
            int start = Integer.parseInt(matcher.group(1));
            int end = matcher.group(2) == null ? start : Integer.parseInt(matcher.group(2));
            if (start < 1 || end > pageCount || start > end) {
                throw new BusinessException("页码范围需在 1 至 " + pageCount + " 页之间，且起始页不能大于结束页");
            }
            for (int page = start; page <= end; page++) selected.add(page);
        }
        if (selected.isEmpty()) {
            throw new BusinessException("请选择页码范围后再解析");
        }
        if (selected.size() > maxSelectable) {
            throw new BusinessException("一次最多解析 " + maxSelectable + " 页，请缩小页码范围");
        }
        return new ArrayList<>(selected);
    }

    private String extractPageText(PDDocument document, int page) throws IOException {
        PDFTextStripper stripper = new PDFTextStripper();
        stripper.setStartPage(page);
        stripper.setEndPage(page);
        return stripper.getText(document);
    }

    private byte[] renderPagePng(PDDocument document, int page) throws IOException {
        PDFRenderer renderer = new PDFRenderer(document);
        BufferedImage image = renderer.renderImageWithDPI(page - 1, properties.getPdfDpi(), ImageType.RGB);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        if (!ImageIO.write(image, "png", output)) {
            throw new BusinessException("扫描页图片生成失败，请重试");
        }
        return output.toByteArray();
    }

    private PDDocument loadPdf(byte[] content) {
        try {
            PDDocument document = Loader.loadPDF(content);
            if (document.isEncrypted()) {
                document.close();
                throw new BusinessException("PDF 已加密，请上传未加密的文档");
            }
            return document;
        } catch (InvalidPasswordException error) {
            throw new BusinessException("PDF 已加密，请上传未加密的文档");
        } catch (IOException error) {
            throw new BusinessException("无法读取 PDF，请确认文件完整且扩展名与内容一致");
        }
    }

    private String normalizeExtension(String extension) {
        String normalized = extension == null ? "" : extension.toLowerCase(Locale.ROOT);
        if (!SUPPORTED_EXTENSIONS.contains(normalized)) {
            throw new BusinessException("仅支持 PDF、DOC、DOCX 文档");
        }
        return normalized;
    }

    private void validateContent(String extension, byte[] content) {
        if (content == null || content.length == 0) {
            throw new BusinessException("文档不能为空");
        }
        if (content.length > properties.getMaxFileBytes()) {
            throw new BusinessException("文档不能超过 " + properties.getMaxFileBytes() + " 字节");
        }
        boolean valid = switch (extension) {
            case "pdf" -> startsWith(content, new byte[] {'%', 'P', 'D', 'F', '-'});
            case "doc" -> startsWith(content, DOC_SIGNATURE);
            case "docx" -> startsWith(content, new byte[] {'P', 'K', 3, 4});
            default -> false;
        };
        if (!valid) {
            throw new BusinessException("文件扩展名与内容不一致，请上传正确的 PDF、DOC、DOCX 文档");
        }
    }

    private static boolean startsWith(byte[] content, byte[] signature) {
        if (content.length < signature.length) return false;
        for (int i = 0; i < signature.length; i++) {
            if (content[i] != signature[i]) return false;
        }
        return true;
    }

    private static String normalizeText(String value) {
        if (value == null) return "";
        return value.replace("\r\n", "\n")
            .replace('\r', '\n')
            .replace('\u0007', '\t')
            .replace('\u000b', '\n')
            .replace('\f', '\n')
            .trim();
    }
}
