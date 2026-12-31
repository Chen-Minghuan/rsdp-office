package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.dto.spatial.SpatialGeometry;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService;
import com.rsdp.officeproduct.importer.service.vision.OpenAiVisionModel;
import com.rsdp.officeproduct.importer.service.vision.VisionFailure;
import com.rsdp.officeproduct.importer.service.vision.VisionModel;
import com.rsdp.officeproduct.importer.service.vision.VisionModelRegistry;
import com.rsdp.officeproduct.importer.service.vision.VisionModelResolver;
import com.rsdp.officeproduct.importer.service.vision.VisionRequest;
import com.rsdp.officeproduct.importer.service.vision.VisionResult;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/** 百炼读取来源图像轮廓与尺寸证据，实际尺度必须经确定性校验和用户确认。 */
@Slf4j
@Service
public class QwenVisionClient {
    private final RestTemplate restTemplate;
    private final VisionProperties properties;
    private final ObjectMapper objectMapper;
    private final VisionImagePreparer imagePreparer;
    private final SpatialGeometryService geometryService;
    private final VisionTaskExecutors executors;
    private final FloorPlanVisionClient floorPlanVision;
    private final VisionModelResolver visionModels;

    private static final PromptResources.VersionedPrompt SPACE_PROMPT =
        PromptResources.loadVersioned("prompts/vision/space-recognition.md");
    private static final PromptResources.VersionedPrompt ROOM_LABELS_PROMPT =
        PromptResources.loadVersioned("prompts/vision/room-labels.md");
    private static final PromptResources.VersionedPrompt DIMENSION_PROMPT =
        PromptResources.loadVersioned("prompts/vision/dimension-recognition.md");

    @Autowired
    public QwenVisionClient(RestTemplate restTemplate, VisionProperties properties, ObjectMapper objectMapper,
                            VisionImagePreparer imagePreparer, SpatialGeometryService geometryService,
                            VisionTaskExecutors executors, FloorPlanVisionClient floorPlanVision,
                            VisionModelResolver visionModels) {
        this.restTemplate = restTemplate;
        this.properties = properties;
        this.objectMapper = objectMapper;
        this.imagePreparer = imagePreparer;
        this.geometryService = geometryService;
        this.executors = executors;
        this.floorPlanVision = floorPlanVision;
        this.visionModels = visionModels;
    }

    QwenVisionClient(RestTemplate restTemplate, VisionProperties properties, ObjectMapper objectMapper,
                     VisionImagePreparer imagePreparer, SpatialGeometryService geometryService,
                     VisionTaskExecutors executors, FloorPlanVisionClient floorPlanVision) {
        this(restTemplate, properties, objectMapper, imagePreparer, geometryService, executors, floorPlanVision,
            new VisionModelResolver(new VisionModelRegistry(properties, new OpenAiGatewayProperties(),
                List.of(new OpenAiVisionModel.Factory(restTemplate, objectMapper)))));
    }

    private static final Set<String> ROOM_TYPES = Set.of("OPEN_OFFICE", "MEETING_ROOM", "RECEPTION",
        "EXECUTIVE_OFFICE", "COLLABORATION", "LOUNGE", "KITCHEN", "BATHROOM", "HALLWAY", "STUDY",
        "TRAINING_ROOM", "PHONE_BOOTH", "PANTRY", "PRINT_AREA", "STORAGE", "SERVER_ROOM", "CORRIDOR", "OTHER");

    private void validateConfiguration() {
        if (!StringUtils.hasText(properties.getApiKey())) {
            throw new BusinessException("尚未配置图片/PDF 识别密钥，请在后端启动环境变量中填写 DASHSCOPE_API_KEY 后重启");
        }
        if (!StringUtils.hasText(properties.getBaseUrl()) || !StringUtils.hasText(properties.getModel())) {
            throw new BusinessException("图片/PDF 识别接口地址或模型配置为空");
        }
    }

    public JsonNode recognize(MultipartFile file, int pageNumber) {
        return recognize(file, pageNumber, floorPlanVision.defaultModel());
    }

    public JsonNode recognize(MultipartFile file, int pageNumber, FloorPlanVisionClient.Model model) {
        floorPlanVision.requireConfigured(model);
        return recognizePrepared(imagePreparer.prepare(file, pageNumber), null, model);
    }

    /** Generic low-temperature visual comparison for an already generated render; no geometry is inferred into design data. */
    public JsonNode auditRender(String prompt,List<byte[]> pngImages) {
        return auditRender(prompt, pngImages, 4096);
    }

    public ObjectNode renderAuditRoute() {
        var route = objectMapper.createObjectNode().put("protocol", "openAI").put("requestedModel", properties.getModel());
        String gateway = new Connection(properties.getBaseUrl(), null).gatewayHost();
        if (gateway != null) route.put("gatewayHost", gateway);
        return route;
    }

    public JsonNode auditRender(String prompt,List<byte[]> pngImages, int maxTokens) {
        validateConfiguration();
        if(pngImages==null || pngImages.isEmpty() || pngImages.size()>4) throw new BusinessException("效果图检查需要 1 至 4 张图片");
        ObjectNode payload=objectMapper.createObjectNode();payload.put("model",properties.getModel());payload.put("stream",false);
        payload.put("enable_thinking",false);payload.put("temperature",0);payload.put("max_tokens",4096);
        payload.putObject("response_format").put("type","json_object");
        ArrayNode content=payload.putArray("messages").addObject().put("role","user").putArray("content");
        content.addObject().put("type","text").put("text",prompt);
        for(byte[] image:pngImages) {
            if(image==null || image.length<100 || image.length>20_000_000) throw new BusinessException("效果图检查图片无效");
            content.addObject().put("type","image_url").putObject("image_url").put("url","data:image/png;base64,"+Base64.getEncoder().encodeToString(image));
        }
        HttpHeaders headers=new HttpHeaders();headers.setContentType(MediaType.APPLICATION_JSON);headers.setBearerAuth(properties.getApiKey().trim());
        String endpoint=properties.getBaseUrl().trim().replaceAll("/+$","")+"/chat/completions";
        try {
            String body=restTemplate.postForObject(endpoint,new HttpEntity<>(payload.toString(),headers),String.class);
            JsonNode response=objectMapper.readTree(body==null?"":body),choice=response.path("choices").path(0);
            if(!"stop".equals(choice.path("finish_reason").asText())) throw new BusinessException("效果图检查响应不完整");
            JsonNode text=choice.path("message").path("content");if(!text.isTextual()) throw new BusinessException("效果图检查没有返回文字结果");
            JsonNode parsed=objectMapper.readTree(stripFence(text.asText()));
            if(parsed==null || !parsed.isObject()) throw new BusinessException("效果图检查没有返回有效对象");
            ((ObjectNode)parsed).set("route", renderAuditRoute());
            ((ObjectNode)parsed).put("providerRequestId",response.path("id").asText("")).put("model",response.path("model").asText(properties.getModel()));return parsed;
        } catch(BusinessException e) { throw e; }
        catch(RestClientException | java.io.IOException e) { throw new BusinessException("效果图自动检查暂时不可用，请人工核对"); }
    }

    /** Low-temperature structured product-image understanding; returned content is validated before use. */
    public JsonNode understandProduct(String prompt,List<byte[]> pngImages) {
        return understandProduct("",prompt,pngImages);
    }

    public JsonNode understandProduct(String systemPrompt,String prompt,List<byte[]> pngImages) {
        validateConfiguration();
        if(pngImages==null || pngImages.isEmpty() || pngImages.size()>4) throw new BusinessException("商品理解需要1至4张PNG参考图");
        ObjectNode payload=objectMapper.createObjectNode();payload.put("model",properties.getModel());payload.put("stream",false);
        payload.put("enable_thinking",false);payload.put("temperature",0);payload.put("max_tokens",6000);
        payload.putObject("response_format").put("type","json_object");
        ArrayNode messages=payload.putArray("messages");
        if(systemPrompt!=null && !systemPrompt.isBlank()) messages.addObject().put("role","system").put("content",systemPrompt);
        ArrayNode content=messages.addObject().put("role","user").putArray("content");
        content.addObject().put("type","text").put("text",prompt);
        for(byte[] image:pngImages) {
            if(image==null || image.length<100 || image.length>20_000_000) throw new BusinessException("商品理解图片无效");
            content.addObject().put("type","image_url").putObject("image_url").put("url","data:image/png;base64,"+Base64.getEncoder().encodeToString(image));
        }
        return requestProductJson(payload, "商品理解", "商品理解暂时不可用，将使用静态规则");
    }

    public JsonNode suggestProductImport(String instructions, JsonNode data) {
        if (!StringUtils.hasText(properties.getApiKey()) || !StringUtils.hasText(properties.getBaseUrl())
                || !StringUtils.hasText(properties.getModel())) {
            throw new BusinessException("Excel 智能识别未配置，可手工核对");
        }
        var payload = objectMapper.createObjectNode();
        payload.put("model", properties.getModel()).put("stream", false).put("enable_thinking", false)
            .put("temperature", 0).put("max_tokens", 2400);
        payload.putObject("response_format").put("type", "json_object");
        var messages = payload.putArray("messages");
        messages.addObject().put("role", "system").put("content", instructions);
        messages.addObject().put("role", "user").put("content", data.toString());
        return requestProductJson(payload, "Excel 智能识别", "Excel 智能识别暂不可用，可手工核对或重试");
    }

    private JsonNode requestProductJson(ObjectNode payload, String action, String unavailable) {
        HttpHeaders headers=new HttpHeaders();headers.setContentType(MediaType.APPLICATION_JSON);headers.setBearerAuth(properties.getApiKey().trim());
        String endpoint=properties.getBaseUrl().trim().replaceAll("/+$","")+"/chat/completions";
        try {
            String body=restTemplate.postForObject(endpoint,new HttpEntity<>(payload.toString(),headers),String.class);
            JsonNode response=objectMapper.readTree(body==null?"":body),choice=response.path("choices").path(0);
            if(!"stop".equals(choice.path("finish_reason").asText())) throw new BusinessException(action + "响应不完整");
            JsonNode text=choice.path("message").path("content");if(!text.isTextual()) throw new BusinessException(action + "没有返回文字结果");
            JsonNode parsed=objectMapper.readTree(stripFence(text.asText()));
            if(parsed==null || !parsed.isObject()) throw new BusinessException(action + "没有返回有效对象");
            ((ObjectNode)parsed).put("providerRequestId",response.path("id").asText("")).put("model",response.path("model").asText(properties.getModel()));return parsed;
        } catch(BusinessException e) { throw e; }
        catch(RestClientException | java.io.IOException e) { throw new BusinessException(unavailable); }
    }
    public JsonNode recognizeDimensions(VisionImagePreparer.PreparedImage image) {
        return recognizeDimensions(image, floorPlanVision.defaultModel());
    }

    public JsonNode recognizeDimensions(VisionImagePreparer.PreparedImage image, String modelId) {
        return recognizeDimensions(image, floorPlanVision.select(modelId));
    }

    private JsonNode recognizeDimensions(VisionImagePreparer.PreparedImage image, FloorPlanVisionClient.Model model) {
        floorPlanVision.requireConfigured(model);
        return recognizePrepared(image, true, null, null, model);
    }

    public record FurnitureMark(String templateId, String categoryId, String group, double x, double y,
                                double width, double depth, int rotation, String confidence, Boolean mirrorX,
                                Integer localWidthMm, Integer localDepthMm) {
        public FurnitureMark(String templateId, String categoryId, String group, double x, double y,
                             double width, double depth, int rotation, String confidence) {
            this(templateId, categoryId, group, x, y, width, depth, rotation, confidence, null, null, null);
        }
    }

    /** Legend entry carried in from the client; name and size anchor the visual match, never reach the output. */
    public record LegendHint(String templateId, String categoryId, String name, int widthMm, int depthMm) {}

    /** 客户端提供的裁图/房间尺寸；仅作提示词上下文，不返回、不持久化、不作为已确认几何。 */
    public record SpaceContext(double cropWidthMm, double cropDepthMm,
                               Double roomWidthMm, Double roomDepthMm, Double roomAreaM2) {}

    private record SpatialScale(double cropWidthMm, double cropDepthMm, int imageWidth, int imageHeight,
                                double mmPerPixelX, double mmPerPixelY,
                                Double roomWidthMm, Double roomDepthMm, Double roomAreaM2) {}

    /** 模型只提供可见方向证据；标准 SVG 的数值角度由后端唯一换算。 */
    private record OrientationEvidence(int rotation, boolean reliable) {}

    private static final String FURNITURE_PROMPT_TEMPLATE = PromptResources.load("prompts/vision/furniture-recognition.md");

    /** Static fallback mirroring frontend REFERENCE_TEMPLATES/furnitureById when no legend hints arrive. */
    private static final List<LegendHint> DEFAULT_LEGENDS = List.of(
        new LegendHint("desk-straight", "workstation", "职员直线桌", 1200, 600),
        new LegendHint("desk-straight", "workstation", "职员直线桌", 1400, 700),
        new LegendHint("desk-straight", "workstation", "职员直线桌", 1600, 700),
        new LegendHint("desk-pair", "workstation", "职员直线对桌", 1200, 1200),
        new LegendHint("desk-four-hidden", "workstation", "职员四人桌", 2400, 1200),
        new LegendHint("desk-l", "workstation", "职员 L 桌", 1400, 1400),
        new LegendHint("desk-l-pair", "workstation", "职员L型对桌", 1400, 2800),
        new LegendHint("desk-y", "workstation", "职员 Y 桌", 2312, 2010),
        new LegendHint("desk-manager", "workstation",    "主管直线桌", 1400, 600),
        new LegendHint("desk-manager-double", "workstation", "主管双侧桌", 1600, 700),
        new LegendHint("desk-manager-l", "workstation", "主管 L 桌", 1800, 1600),
        new LegendHint("desk-manager-side", "workstation", "带副柜主管桌", 1800, 1400),
        new LegendHint("desk-executive", "workstation", "高管直线桌", 2000, 800),
        new LegendHint("desk-executive-l", "workstation", "高管 L 桌", 2000, 1600),
        new LegendHint("chair-office", "workstation", "办公转椅", 650, 650),
        new LegendHint("chair-executive", "workstation", "总裁椅", 740, 780),
        new LegendHint("cabinet-entry", "entry", "玄关柜", 1200, 350),
        new LegendHint("cabinet-low", "entry", "底抽柜", 1200, 450),
        new LegendHint("cabinet-high", "entry", "高柜", 1200, 450),
        new LegendHint("cabinet-short", "entry", "矮柜", 1200, 450),
        new LegendHint("cabinet-mobile", "entry", "活动柜", 420, 500),
        new LegendHint("cabinet-side", "entry", "边柜", 800, 400),
        new LegendHint("counter-straight", "entry", "直线前台", 2200, 700),
        new LegendHint("counter-l", "entry", "L 形前台", 2200, 1500),
        new LegendHint("sofa-meeting-single", "sofa", "单人接待沙发", 780, 760),
        new LegendHint("sofa-double", "sofa", "双人沙发", 1600, 850),
        new LegendHint("sofa-curved", "sofa", "弧形沙发/卡座", 2400, 1000),
        new LegendHint("sofa-ring", "sofa", "环形围合卡座沙发", 2600, 2600),
        new LegendHint("coffee-round", "sofa", "圆形茶几", 700, 700),
        new LegendHint("coffee-rect", "sofa", "长方形茶几", 1100, 550),
        new LegendHint("coffee-meeting-side", "sofa", "座间边几", 450, 450),
        new LegendHint("chair-lounge", "sofa", "休闲单椅", 850, 850),
        new LegendHint("sofa-triple", "lounge", "三人沙发", 2100, 850),
        new LegendHint("sofa-curved", "lounge", "弧形沙发/卡座", 2400, 1000),
        new LegendHint("sofa-ring", "lounge", "环形围合卡座沙发", 2600, 2600),
        new LegendHint("bed-double", "lounge", "双人休息床", 1800, 2000),
        new LegendHint("bed-single", "lounge", "单人午休床", 1200, 2000),
        new LegendHint("chair-lounge", "lounge", "休闲单椅", 850, 850),
        new LegendHint("coffee-round", "lounge", "圆形茶几", 700, 700),
        new LegendHint("coffee-rect", "lounge", "长方形茶几", 1100, 550),
        new LegendHint("table-meeting-square", "meeting", "方形洽谈桌", 900, 900),
        new LegendHint("table-conference-four", "meeting", "四席矩形会议桌", 1400, 800),
        new LegendHint("table-conference-rect", "meeting", "八席矩形会议桌", 2400, 1100),
        new LegendHint("table-conference-long", "meeting", "十四席长会议桌", 4200, 1400),
        new LegendHint("table-meeting-round", "meeting", "四人洽谈圆桌", 900, 900),
        new LegendHint("table-conference-round", "meeting", "圆形会议桌", 2000, 2000),
        new LegendHint("table-meeting-boat", "meeting", "八席船型会议桌", 2600, 1200),
        new LegendHint("whiteboard", "meeting", "白板", 1800, 100),
        new LegendHint("chair-meeting", "meeting", "会议椅", 550, 580),
        new LegendHint("chair-meeting-mid-back", "meeting", "中背转椅", 620, 620),
        new LegendHint("chair-meeting-booth", "meeting", "单人卡座", 720, 700),
        new LegendHint("table-tea-rect", "tea", "长方形茶桌", 1200, 600),
        new LegendHint("chair-visitor", "tea", "访客椅", 620, 620),
        new LegendHint("table-dining-rect", "dining", "四人餐桌", 1400, 800),
        new LegendHint("table-dining-round", "dining", "圆形餐桌", 1800, 1800),
        new LegendHint("chair-visitor", "dining", "访客椅", 620, 620),
        new LegendHint("counter-bar", "bar", "吧台", 1800, 600),
        new LegendHint("counter-island-bar", "bar", "异形岛式水吧台", 3200, 1000),
        new LegendHint("counter-l", "bar", "L 形前台", 2200, 1500),
        new LegendHint("chair-bar", "bar", "吧椅", 500, 500),
        new LegendHint("table-game", "leisure", "休闲娱乐桌", 1400, 700),
        new LegendHint("chair-lounge", "leisure", "休闲单椅", 850, 850));

    private String furnitureUserPrompt(List<LegendHint> legends, SpatialScale scale) {
        var grouped = new LinkedHashMap<String, List<String>>();
        for (int index = 0; index < legends.size(); index++) {
            var legend = legends.get(index);
            grouped.computeIfAbsent(legend.categoryId(), key -> new ArrayList<>())
                .add("[" + index + "] " + legend.templateId() + " " + legend.name() + " " + legend.widthMm() + "×" + legend.depthMm() + "mm");
        }
        var lines = new ArrayList<String>();
        for (var entry : grouped.entrySet()) lines.add("- " + entry.getKey() + ": " + String.join("；", entry.getValue()));
        return "可用图例清单（[legendIndex] templateId 名称 宽×深mm）：\n"
            + String.join("\n", lines) + "\n\n" + spatialContextBlock(scale);
    }

    private static LegendHint selectedLegend(JsonNode index, List<LegendHint> legends, String template, String category, boolean oblique) {
        if (index.isMissingNode() && oblique) {
            var matches = legends.stream().filter(legend -> legend.templateId().equals(template) && legend.categoryId().equals(category)).toList();
            return matches.size() == 1 ? matches.getFirst() : null;
        }
        if (!index.isIntegralNumber() || !index.canConvertToInt() || index.intValue() < 0 || index.intValue() >= legends.size()) return null;
        var legend = legends.get(index.intValue());
        return legend.templateId().equals(template) && legend.categoryId().equals(category) ? legend : null;
    }

    /** 提示词只接收校验后的有限数值，不拼接客户端原始文本。 */
    private String spatialContextBlock(SpatialScale scale) {
        if (scale == null) {
            return "实际尺度：未提供裁图与房间的实际尺度，只能依据图形形状、组合关系和图例规格的相对差异选择图例记录。缺少实际尺度时无法把所选图例的已知固定毫米宽深可靠换算为归一化 bbox，不得编造换算比例；禁止输出毫米、比例或面积字段，所有家具 confidence=low，bbox 仅作可见位置与形状证据。";
        }
        var text = new StringBuilder();
        text.append("实际尺度（用于选择图例、判断朝向和计算固定尺寸 bbox）：\n")
            .append("- 图像像素：").append(scale.imageWidth()).append("×").append(scale.imageHeight())
            .append(" px；裁图实际范围约 ").append(number(scale.cropWidthMm(), 0)).append("×").append(number(scale.cropDepthMm(), 0))
            .append(" mm（裁图通常比房间轮廓每侧多约 120 mm，贴底图边缘时可能不足）。\n")
            .append("- 换算比例约 ").append(number(scale.mmPerPixelX(), 2)).append(" mm/px（横向）、")
            .append(number(scale.mmPerPixelY(), 2)).append(" mm/px（纵向）；以裁图比例为准，不要用房间宽深反推比例。\n");
        if (scale.roomWidthMm() != null && scale.roomDepthMm() != null && scale.roomAreaM2() != null) {
            text.append("- 房间轮廓约 ").append(number(scale.roomWidthMm(), 0)).append("×").append(number(scale.roomDepthMm(), 0))
                .append(" mm，净面积约 ").append(number(scale.roomAreaM2(), 1)).append(" m²；异形空间或扣除障碍时仅作量级参考。\n");
        }
        text.append("估算方法：家具可见占地宽 ≈ 可见 bbox 宽/1000 × 图像宽 × 横向 mm/px，可见占地深同理。先按可见图形判断 featureDirection 和 longAxis，再从清单选定形状与规格最接近的一条图例记录；同一 templateId 的多条规格只能选用一条，不得混用。\n")
            .append("固定尺寸计算：有 directionAngleDeg 时先按该角计算轴对齐外框；其余情况下 featureDirection 为 DOWN/UP 时旋转后占地为所选记录的 widthMm×depthMm，为 LEFT/RIGHT 时为 depthMm×widthMm；featureDirection 为 NONE/UNKNOWN 时按 longAxis=HORIZONTAL/VERTICAL 分别采用前两种关系，其余情况按未旋转宽深。bbox 宽度=(右-左)=旋转后占地宽/裁图实际宽×1000，bbox 高度=(下-上)=旋转后占地深/裁图实际深×1000；保持可见占地中心，由中心和固定宽深计算左上、右下，禁止继续使用观测 bbox 的宽深或为贴合外框而缩放家具。\n")
            .append("只输出方向证据，不输出 rotation 或毫米字段；实际尺度不能作为猜测正反面或 L 型突出部分的依据。bbox 仍是唯一输出几何依据，但必须满足上述固定图例尺寸，无法可靠生成时 confidence=low，不得改变宽深。\n");
        return text.toString();
    }

    private static final Set<String> L_DESK_TEMPLATES = Set.of("desk-l", "desk-manager-l", "desk-executive-l");
    private static final Set<String> TOP_BACK_TEMPLATES = Set.of("sofa-curved", "bed-double", "bed-single");
    private static final Set<String> DIRECTIONAL_TEMPLATES = Set.of(
        "desk-straight", "desk-l", "desk-manager", "desk-manager-l", "desk-executive", "desk-executive-l",
        "chair-office", "chair-executive", "chair-lounge", "chair-meeting", "chair-meeting-mid-back", "chair-visitor",
        "sofa-double", "sofa-triple", "sofa-curved", "bed-double", "bed-single",
        "cabinet-entry", "cabinet-low", "cabinet-high", "cabinet-short", "counter-bar");

    private static OrientationEvidence orientationEvidence(JsonNode mark, String template) {
        JsonNode angleNode = mark.get("directionAngleDeg");
        if (angleNode != null && angleNode.isNumber() && Double.isFinite(angleNode.asDouble())) {
            int rotation = Math.floorMod((int) Math.round(angleNode.asDouble()), 360);
            if (template.startsWith("chair-meeting-") || TOP_BACK_TEMPLATES.contains(template)) rotation = (rotation + 180) % 360;
            boolean reliable = !L_DESK_TEMPLATES.contains(template);
            return new OrientationEvidence(rotation, reliable);
        }
        String direction = enumValue(mark.get("featureDirection"));
        String axis = enumValue(mark.get("longAxis"));
        int rotation = switch (direction) {
            case "DOWN" -> 0;
            case "LEFT" -> 90;
            case "UP" -> 180;
            case "RIGHT" -> 270;
            default -> "VERTICAL".equals(axis) ? 90 : 0;
        };
        // S 系列参考线稿及弧形沙发/休息床以靠背或床头向上为 0°，与普通椅子及沙发图例相差 180°。
        if (template.startsWith("chair-meeting-") || TOP_BACK_TEMPLATES.contains(template)) rotation = (rotation + 180) % 360;
        boolean reliable = !L_DESK_TEMPLATES.contains(template) && switch (direction) {
            case "DOWN", "LEFT", "UP", "RIGHT" -> true;
            case "NONE" -> !DIRECTIONAL_TEMPLATES.contains(template) && Set.of("HORIZONTAL", "VERTICAL", "NONE").contains(axis);
            default -> false;
        };
        return new OrientationEvidence(rotation, reliable);
    }

    private static String enumValue(JsonNode node) {
        return node != null && node.isTextual() ? node.asText().trim().toUpperCase(Locale.ROOT) : "";
    }

    private static String number(double value, int decimals) {
        return String.format(Locale.ROOT, "%." + decimals + "f", value);
    }

    /** 比例只由裁图实际毫米范围与模型实际收到的像素帧计算；任一校验失败则降级为无比例识别。 */
    private SpatialScale scaleFor(SpaceContext context, int imageWidth, int imageHeight) {
        if (context == null || imageWidth <= 0 || imageHeight <= 0) return null;
        double sx = context.cropWidthMm() / imageWidth;
        double sy = context.cropDepthMm() / imageHeight;
        if (!Double.isFinite(sx) || !Double.isFinite(sy) || sx < 0.01 || sx > 5000 || sy < 0.01 || sy > 5000) return null;
        // 裁图与图像应等比；3% 容差吸收 canvas 取整和后端等比缩放误差。
        if (Math.abs(sx - sy) / Math.max(sx, sy) > 0.03) return null;
        Double roomWidth = context.roomWidthMm(), roomDepth = context.roomDepthMm(), roomArea = context.roomAreaM2();
        if (roomWidth != null || roomDepth != null || roomArea != null) {
            if (roomWidth == null || roomDepth == null || roomArea == null
                || !Double.isFinite(roomWidth) || !Double.isFinite(roomDepth) || !Double.isFinite(roomArea)) return null;
            double roomBoxArea = roomWidth * roomDepth / 1_000_000.0;
            if (!Double.isFinite(roomBoxArea) || roomArea <= 0 || roomArea > roomBoxArea * 1.05) return null;
        }
        return new SpatialScale(context.cropWidthMm(), context.cropDepthMm(), imageWidth, imageHeight,
            sx, sy, roomWidth, roomDepth, roomArea);
    }

    /** Read observed symbols on one room crop. Output coordinates are relative to that crop. */
    public List<FurnitureMark> recognizeFurniture(MultipartFile crop) {
        return recognizeFurniture(crop, List.of(), null);
    }

    /** Read observed symbols on one room crop. Output coordinates are relative to that crop. */
    public List<FurnitureMark> recognizeFurniture(MultipartFile crop, List<LegendHint> hints) {
        return recognizeFurniture(crop, hints, null);
    }

    /** 参考图布局可用模型列表与默认模型。 */
    public record LayoutReferenceModelsResult(String defaultModel, List<String> models, String source) {}

    /** 查询统一视觉模型注册中心中已启用的参考图布局模型（无注册模型时回退兼容百炼配置）。 */
    public LayoutReferenceModelsResult listLayoutReferenceModels() {
        List<VisionModel> registered = visionModels.layoutReferenceModels();
        if (!registered.isEmpty()) {
            List<String> ids = registered.stream().map(VisionModel::id).toList();
            return new LayoutReferenceModelsResult(ids.getFirst(), ids, "registry");
        }
        String fallbackModel = properties.getModel() == null ? "" : properties.getModel().trim();
        if (StringUtils.hasText(properties.getApiKey()) && StringUtils.hasText(properties.getBaseUrl())
            && supportedDashScopeLayoutModel(fallbackModel)) {
            return new LayoutReferenceModelsResult(fallbackModel, List.of(fallbackModel), "dashscope");
        }
        return new LayoutReferenceModelsResult("", List.of(), "registry");
    }

    private static boolean supportedDashScopeLayoutModel(String model) {
        return model.equals("qwen4-max") || model.startsWith("qwen3-vl-") || model.startsWith("qwen-vl-");
    }

    private VisionModel resolveLayoutReferenceModel(String requestedModel) {
        String selected = StringUtils.hasText(requestedModel) ? requestedModel.strip() : null;
        List<VisionModel> registered = visionModels.layoutReferenceModels();
        if (!registered.isEmpty()) {
            if (selected == null) return registered.getFirst();
            return registered.stream().filter(model -> model.id().equals(selected)).findFirst()
                .orElseThrow(() -> new BusinessException("所选模型未启用参考图识别，请刷新模型列表"));
        }
        var fallback = listLayoutReferenceModels();
        if (fallback.models().isEmpty()) throw new BusinessException("尚未配置参考图布局识别模型，请检查视觉模型配置");
        if (selected != null && !selected.equals(fallback.defaultModel())) {
            throw new BusinessException("所选模型未启用参考图识别，请刷新模型列表");
        }
        return visionModels.resolve(new VisionModel.Settings("layout-reference-legacy", fallback.defaultModel(), null, "openAI",
            properties.getBaseUrl(), properties.getApiKey(), true));
    }

    /** Read observed symbols on one room crop. Output coordinates are relative to that crop. */
    public List<FurnitureMark> recognizeFurniture(MultipartFile crop, List<LegendHint> hints, SpaceContext spaceContext) {
        return recognizeFurniture(crop, hints, spaceContext, null);
    }

    /** Read observed symbols on one room crop with an optional model override. */
    public List<FurnitureMark> recognizeFurniture(MultipartFile crop, List<LegendHint> hints, SpaceContext spaceContext, String requestedModel) {
        VisionModel visionModel;
        try {
            visionModel = resolveLayoutReferenceModel(requestedModel);
        } catch (VisionFailure failure) {
            throw new BusinessException("尚未配置参考图布局识别模型，请检查 rsdp.vision.models 或百炼配置后重启后端");
        }
        String contentType = crop == null || crop.getContentType() == null ? "" : crop.getContentType().toLowerCase(Locale.ROOT);
        if (crop == null || crop.isEmpty() || crop.getSize() > 5_000_000
            || (!"image/png".equals(contentType) && !"image/jpeg".equals(contentType) && !"image/jpg".equals(contentType))) {
            throw new BusinessException("参考识别需要 5 MB 以内的 PNG 或 JPEG 房间裁图");
        }
        var image = imagePreparer.prepareLayoutReferenceCrop(crop);
        var scale = scaleFor(spaceContext, image.width(), image.height());
        String lowerModel = visionModel.settings().modelName().toLowerCase(Locale.ROOT);
        boolean lowReasoning = lowerModel.startsWith("gemini-") || lowerModel.startsWith("o1")
            || lowerModel.startsWith("o3") || lowerModel.startsWith("o4") || lowerModel.startsWith("gpt-5");
        String reasoningEffort = lowReasoning ? "low" : "off";
        int maxTokens = lowReasoning ? 32768 : 6000;
        var legends = hints == null ? List.<LegendHint>of() : hints.stream().filter(hint -> StringUtils.hasText(hint.name())).toList();
        if (legends.isEmpty()) legends = DEFAULT_LEGENDS;
        var visionRequest = new VisionRequest(FURNITURE_PROMPT_TEMPLATE, furnitureUserPrompt(legends, scale),
            List.of(image.bytes()), List.of(image.mimeType()), maxTokens, 0.0, reasoningEffort);
        long startedAt = System.nanoTime();
        log.info("参考图布局调用识别模型: modelId={}, model={}, image={}x{}, mime={}, imageBytes={}, hints={}",
            visionModel.id(), visionModel.settings().modelName(), image.width(), image.height(),
            image.mimeType(), image.bytes().length, hints == null ? 0 : hints.size());
        VisionResult visionResult;
        try {
            visionResult = visionModel.recognize(visionRequest);
        } catch (VisionFailure failure) {
            String reason = failure.report().path("reason").asText("UNAVAILABLE");
            if (Set.of("TOKEN_LIMIT", "INVALID_RESPONSE", "EMPTY_RESPONSE").contains(reason)) {
                throw new BusinessException("家具识别返回不完整（model=" + visionModel.id() + "，原因=" + reason + "），请切换模型重试或手动标注");
            }
            throw new BusinessException("模型「" + visionModel.id() + "」调用失败（" + reason + "），请切换其他模型或重试");
        }
        JsonNode result = visionResult.content();
        if (result == null || !result.path("furniture").isArray()) throw new BusinessException("家具识别没有返回有效列表");
        Set<String> groupIds = new HashSet<>();
        for (JsonNode mark : result.path("furniture")) {
            String group = mark.path("group").asText();
            if (group.matches("[a-zA-Z0-9_-]{1,24}")) groupIds.add(group);
        }
        List<FurnitureMark> marks = new ArrayList<>();
        for (JsonNode mark : result.path("furniture")) {
            if (marks.size() >= 60) break;
            JsonNode box = mark.path("bbox");
            if (!box.isArray() || box.size() != 4 || !box.get(0).isNumber() || !box.get(1).isNumber() || !box.get(2).isNumber() || !box.get(3).isNumber()) continue;
            double x = box.get(0).asDouble(), y = box.get(1).asDouble(), right = box.get(2).asDouble(), bottom = box.get(3).asDouble();
            if (!(x >= 0 && y >= 0 && right <= 1000 && bottom <= 1000 && right > x && bottom > y)) continue;
            String template = mark.path("templateId").asText(), category = mark.path("categoryId").asText();
            if (!template.matches("[a-z0-9-]{1,45}") || !category.matches("[a-z]{1,20}") || "plant".equals(template)) continue;
            String group = mark.path("group").asText();
            if (!group.matches("[a-zA-Z0-9_-]{1,24}")) {
                int suffix = marks.size();
                do { group = "item-" + suffix++; } while (groupIds.contains(group));
            }
            groupIds.add(group);
            OrientationEvidence orientation = orientationEvidence(mark, template);
            var legend = selectedLegend(mark.path("legendIndex"), legends, template, category, orientation.rotation() % 90 != 0);
            String confidence = mark.path("confidence").asText();
            boolean validSpecification = legend != null || !mark.has("legendIndex") && orientation.rotation() % 90 == 0;
            String normalizedConfidence = scale != null && orientation.reliable() && validSpecification && Set.of("high", "mid").contains(confidence)
                ? confidence : "low";
            boolean rawMirrorX = mark.path("mirrorX").isBoolean() && mark.path("mirrorX").asBoolean();
            // 2D SVG 中 counter-l 的 0° 默认是上横+左竖（┌），与 desk-l 的 ┐ 左右相反，统一翻转一次基准。
            boolean effectiveMirrorX = "counter-l".equals(template) ? !rawMirrorX : rawMirrorX;
            Boolean mirrorX = effectiveMirrorX ? Boolean.TRUE : null;
            marks.add(new FurnitureMark(template, category, group,
                x / 1000, y / 1000, (right - x) / 1000, (bottom - y) / 1000,
                orientation.rotation(), normalizedConfidence, mirrorX,
                legend == null ? null : legend.widthMm(), legend == null ? null : legend.depthMm()));
        }
        log.info("参考图布局识别完成: modelId={}, marks={}, elapsedMs={}, diagnostics={}",
            visionModel.id(), marks.size(), (System.nanoTime() - startedAt) / 1_000_000L, visionResult.diagnostics());
        return marks;
    }

    public JsonNode recognizePrepared(VisionImagePreparer.PreparedImage image, RecognitionProgress progress) {
        return recognizePrepared(image, progress, floorPlanVision.defaultModel());
    }

    public JsonNode recognizePrepared(VisionImagePreparer.PreparedImage image, RecognitionProgress progress,
                                      FloorPlanVisionClient.Model model) {
        floorPlanVision.requireConfigured(model);
        if (progress != null) progress.stage("RECOGNIZING");
        java.util.concurrent.CompletableFuture<ObjectNode> labels = null;
        if (properties.isRefineRoomContours()) {
            try {
                labels = executors.model(() -> {
                    long started = System.nanoTime();
                    try { return locateRoomLabels(image, model); }
                    finally { if (progress != null) progress.completed("labels", started); }
                });
            } catch (RuntimeException submissionFailure) {
                log.warn("独立房名定位提交失败，将使用主请求文字定位: {}", submissionFailure.getClass().getSimpleName());
            }
        }
        try { return recognizePrepared(image, false, labels, progress, model); }
        catch (RuntimeException failure) { if (labels != null) labels.cancel(true); throw failure; }
    }

    private JsonNode recognizePrepared(VisionImagePreparer.PreparedImage image, boolean dimensionsOnly,
        java.util.concurrent.CompletableFuture<ObjectNode> labels, RecognitionProgress progress,
        FloorPlanVisionClient.Model model) {
        long primaryStarted = System.nanoTime();
        List<DimensionLineLocator.Line> lines = dimensionsOnly ? imagePreparer.dimensionLines(image) : List.of();
        List<VisionImagePreparer.DimensionCrop> crops = dimensionsOnly && lines.size() < 2 ? imagePreparer.dimensionCrops(image) : List.of();
        ArrayNode content = objectMapper.createArrayNode();
        content.addObject().put("type", "text").put("text", dimensionsOnly
            ? (lines.size() >= 2 ? locatedDimensionPrompt() : dimensionPrompt(image)) : prompt(image));
        content.addObject().put("type", "image_url").putObject("image_url").put("url", image.dataUri());
        for (var crop : crops) {
            content.addObject().put("type", "text").put("text", "下面是同一页 " + crop.name() + " 尺寸标注放大图；该区域尺寸参考的 region 必须为 " + crop.name() + "，端点只相对该子图归一化0..1000。不是另一张平面图。");
            content.addObject().put("type", "image_url").putObject("image_url").put("url", crop.dataUri());
        }
        if (lines.size() >= 2) for (var line : lines) {
            content.addObject().put("type", "text").put("text", "尺寸线候选 " + line.id() + "。只读取红点之间整段的长度标注；不能把分段值当总长。端点须确为尺寸刻度，红点若落在水印、文字或墙线上请跳过。");
            content.addObject().put("type", "image_url").putObject("image_url").put("url", line.dataUri());
        }

        try {
            var completion = floorPlanVision.complete(model, content, dimensionsOnly ? 8192 : 12288);
            if (completion.content().isBlank()) throw new BusinessException("模型没有返回有效的识别结果，请重试");
            JsonNode modelOutput = objectMapper.readTree(stripFence(completion.content()));
            if (modelOutput == null || !modelOutput.isObject()) throw new BusinessException("模型没有返回有效识别对象，请重试");
            if (dimensionsOnly) {
                JsonNode dimensions = normalizeDimensionCrops(modelOutput, crops, lines, image);
                if (!modelOutput.path("dimensionReferences").isArray()) throw new BusinessException("模型没有返回有效尺寸证据，请重试或手工校准");
                ObjectNode result = objectMapper.createObjectNode();
                result.set("dimensionModelOutput", dimensions);
                result.set("dimensionOriginalModelOutput", modelOutput);
                result.set("dimensionCalibration", objectMapper.valueToTree(DimensionScaleEstimator.estimate(dimensions.path("dimensionReferences"), image.width(), image.height(), image.imageSha256(), UUID.randomUUID().toString(), "mm")));
                result.put("providerRequestId", completion.requestId()).put("model", model.id())
                    .put("recognitionGateway", model.gatewayId());
                result.set("promptVersions", objectMapper.createObjectNode().put("dimension", DIMENSION_PROMPT.version()));
                return result;
            }
            if (progress != null) progress.completed("spaces", primaryStarted);
            ObjectNode independentLocalization = null;
            boolean labelGroundingTimedOut = false;
            if (labels != null) {
                try {
                    independentLocalization = labels.get(Math.max(0, properties.getLabelGroundingGraceMs()), java.util.concurrent.TimeUnit.MILLISECONDS);
                } catch (java.util.concurrent.TimeoutException timeout) {
                    labelGroundingTimedOut = true;
                    labels.cancel(true);
                    independentLocalization = objectMapper.createObjectNode().put("status", "UNAVAILABLE");
                } catch (InterruptedException interrupted) {
                    labels.cancel(true);
                    Thread.currentThread().interrupt();
                    throw new BusinessException("房名定位等待被中断，请重新识别");
                } catch (java.util.concurrent.ExecutionException failure) {
                    independentLocalization = objectMapper.createObjectNode().put("status", "UNAVAILABLE");
                }
            }
            ObjectNode localization = RoomLabelGrounding.merge(modelOutput, independentLocalization, objectMapper);
            if (progress != null) progress.stage("REFINING");
            long refineStarted = System.nanoTime();
            ObjectNode semanticModelOutput = normalizeSemanticRooms(modelOutput, true);
            ObjectNode traced = refineRooms(normalizeSemanticRooms(modelOutput, false), image, localization);
            if (traced.path("rooms").isArray()) traced.set("rooms", withoutNonSpatialRooms(traced.path("rooms")));
            if (traced.path("unresolvedSpaces").isArray()) traced.set("unresolvedSpaces", withoutNonSpatialRooms(traced.path("unresolvedSpaces")));
            if (progress != null) progress.completed("contours", refineStarted);
            ObjectNode result = adapt(traced, image, completion.requestId());
            result.put("model", model.id()).put("recognitionSource", model.source())
                .put("recognitionGateway", model.gatewayId());
            if (completion.responseModel() != null) result.put("providerModel", completion.responseModel());
            result.set("initialModelOutput", modelOutput);
            result.set("semanticModelOutput", semanticModelOutput);
            result.put("labelGroundingTimedOut", labelGroundingTimedOut);
            if (independentLocalization != null) result.set("independentLabelLocalization", filterLocalizationLabels(independentLocalization));
            if (labelGroundingTimedOut) result.withArray("warnings").add("独立房名定位超过等待上限，已使用主请求文字定位，请复核名称和轮廓");
            if (traced.has("contourRefinement")) result.set("contourRefinement", traced.path("contourRefinement"));
            return result;
        } catch (java.io.IOException e) {
            throw new BusinessException("模型识别结果不是有效 JSON，请重试");
        }
    }

    private ObjectNode refineRooms(JsonNode initial, VisionImagePreparer.PreparedImage image, ObjectNode localization) {
        boolean semanticOnly = false;
        for (var room : initial.path("rooms")) if (room.path("semanticOnly").asBoolean()) semanticOnly = true;
        if (!properties.isRefineRoomContours() && !semanticOnly && !initial.path("labels").isArray()) return initial.deepCopy();
        ObjectNode result = RasterWallContours.refine(initial, image, objectMapper, geometryService, localization);
        result.set("labelLocalization", localization);
        if (localization.path("primaryFallbackCount").asInt() > 0) {
            result.withArray("warnings").add("部分房名使用主请求文字定位生成墙线候选，独立定位未证实，请复核名称和轮廓");
        }
        return result;
    }

    /** Independent text grounding: polygon centres are not evidence of where a room name appears. */
    private ObjectNode locateRoomLabels(VisionImagePreparer.PreparedImage image, FloorPlanVisionClient.Model model) {
        ArrayNode content = objectMapper.createArrayNode();
        content.addObject().put("type", "text").put("text", ROOM_LABELS_PROMPT.body());
        content.addObject().put("type", "image_url").putObject("image_url").put("url", image.dataUri());
        try {
            var completion = floorPlanVision.complete(model, content, 4096);
            JsonNode parsed = objectMapper.readTree(stripFence(completion.content()));
            if (parsed == null || !parsed.isObject() || !parsed.path("labels").isArray() || parsed.path("labels").size() > 200) throw new IllegalArgumentException();
            ObjectNode result = parsed.deepCopy();
            result.put("providerRequestId", completion.requestId());
            result.put("status", "DETECTED").put("coordinateSystem", "NORMALIZED_1000");
            return result;
        } catch (BusinessException | java.io.IOException | IllegalArgumentException failure) {
            return objectMapper.createObjectNode().put("status", "UNAVAILABLE");
        }
    }

    private String prompt(VisionImagePreparer.PreparedImage image) {
        return SPACE_PROMPT.body().formatted(image.width(), image.height());
    }

    /**
     * Convert the semantic-only response into contour candidates with empty polygons.
     * Labels-only providers remain compatible; their missing contours need wall recovery.
     * The primary hybrid response retains initial polygons when wall recovery is unavailable.
     */
    private ObjectNode normalizeSemanticRooms(JsonNode modelOutput) {
        return normalizeSemanticRooms(modelOutput, true);
    }

    private ObjectNode normalizeSemanticRooms(JsonNode modelOutput, boolean filterNonSpatial) {
        if (modelOutput == null || !modelOutput.isObject()) return objectMapper.createObjectNode();
        ObjectNode normalized = modelOutput.deepCopy();
        JsonNode labels = normalized.path("labels");
        if (normalized.path("rooms").isArray() && normalized.path("rooms").size() > 0) {
            ArrayNode retained = objectMapper.createArrayNode();
            for (var candidate : normalized.path("rooms")) {
                if (!candidate.isObject()) continue;
                String name = candidate.path("label").asText("").replaceAll("\\s+", "");
                if (filterNonSpatial && isNonSpatialLabel(name)) {
                    normalized.withArray("excludedNonSpatialLabels").add(candidate.deepCopy());
                    continue;
                }
                ObjectNode room = candidate.deepCopy();
                JsonNode polygon = room.path("polygon");
                // Some providers return ordered edge tuples instead of vertex pairs. Only
                // accept an exact, closed chain; do not guess connectivity or fill gaps.
                if (closedEdgeChain(polygon)) {
                    ArrayNode vertices = room.putArray("polygon");
                    for (var edge : polygon) vertices.addArray().add(edge.get(0).asDouble()).add(edge.get(1).asDouble());
                    room.put("polygonEncodingRecovery", "CLOSED_EDGE_CHAIN");
                } else if (flatCoordinateRing(polygon)) {
                    JsonNode coordinates = polygon.get(0);
                    ArrayNode vertices = room.putArray("polygon");
                    for (int i = 0; i < coordinates.size(); i += 2)
                        vertices.addArray().add(coordinates.get(i).asDouble()).add(coordinates.get(i + 1).asDouble());
                    room.put("polygonEncodingRecovery", "FLAT_COORDINATE_RING");
                }
                retained.add(room);
            }
            normalized.set("rooms", retained);
            return normalized;
        }
        ArrayNode rooms = normalized.path("rooms").isArray()
            ? (ArrayNode) normalized.path("rooms") : normalized.putArray("rooms");
        if (!labels.isArray()) return normalized;
        for (JsonNode label : labels) {
            if (!label.isObject()) continue;
            String text = label.path("text").isTextual() ? label.path("text").asText().trim()
                : label.path("label").isTextual() ? label.path("label").asText().trim() : "";
            if (!StringUtils.hasText(text)) continue;
            if (filterNonSpatial && isNonSpatialLabel(text.replaceAll("\s+", ""))) {
                normalized.withArray("excludedNonSpatialLabels").add(label.deepCopy());
                continue;
            }
            ObjectNode room = rooms.addObject();
            room.put("label", text);
            room.put("roomType", label.path("roomType").asText("OTHER"));
            room.put("confidence", label.path("confidence").asText("low"));
            if (RoomLabelGrounding.validBox(label.path("bbox"))) room.set("labelBbox", label.path("bbox").deepCopy());
            if (label.path("dimensionText").isTextual()) room.put("dimensionText", label.path("dimensionText").asText());
            else room.putNull("dimensionText");
            room.putArray("polygon");
            room.put("semanticOnly", true);
        }
        return normalized;
    }

    private ArrayNode withoutNonSpatialRooms(JsonNode items) {
        ArrayNode retained = objectMapper.createArrayNode();
        if (items != null && items.isArray()) {
            for (JsonNode item : items) {
                String label = item.path("label").asText("").replaceAll("\s+", "");
                if (!isNonSpatialLabel(label)) retained.add(item);
            }
        }
        return retained;
    }

    private ObjectNode filterLocalizationLabels(ObjectNode localization) {
        if (localization == null) return null;
        ObjectNode copy = localization.deepCopy();
        if (copy.path("labels").isArray()) {
            ArrayNode retained = objectMapper.createArrayNode();
            for (JsonNode label : copy.path("labels")) {
                String text = label.path("text").asText("").replaceAll("\s+", "");
                if (!isNonSpatialLabel(text)) retained.add(label);
            }
            copy.set("labels", retained);
        }
        return copy;
    }

    private boolean isNonSpatialLabel(String name) {
        return Set.of("钢琴", "文件柜", "展柜", "外机", "空调外机", "门禁", "前台桌", "沙发组合", "产品展示", "图例").contains(name)
            || name.endsWith("背景墙") || name.endsWith("文化墙") || name.endsWith("展示柜") || name.endsWith("展柜")
            || name.matches(".*(?:楼梯间?|电梯(?:间|厅)?)$")
            || name.matches(".*(?:过道|走廊|走道)$")
            || name.matches(".*强电(?:间|井)?$") || name.endsWith("断风井");
    }

    private boolean flatCoordinateRing(JsonNode polygon) {
        if (!polygon.isArray() || polygon.size() != 1 || !polygon.get(0).isArray()) return false;
        JsonNode ring = polygon.get(0);
        if (ring.size() < 6 || ring.size() > 512 || ring.size() % 2 != 0) return false;
        for (var coordinate : ring) if (!coordinate.isNumber() || !Double.isFinite(coordinate.asDouble())
            || coordinate.asDouble() < 0 || coordinate.asDouble() > 1000) return false;
        return true;
    }

    private boolean closedEdgeChain(JsonNode polygon) {
        if (!polygon.isArray() || polygon.size() < 3 || polygon.size() > 256) return false;
        for (int i = 0; i < polygon.size(); i++) {
            var edge = polygon.get(i); var next = polygon.get((i + 1) % polygon.size());
            if (!edge.isArray() || edge.size() != 4 || !next.isArray() || next.size() != 4) return false;
            for (var coordinate : edge) if (!coordinate.isNumber() || !Double.isFinite(coordinate.asDouble())
                || coordinate.asDouble() < 0 || coordinate.asDouble() > 1000) return false;
            if (edge.get(2).asDouble() != next.get(0).asDouble() || edge.get(3).asDouble() != next.get(1).asDouble()) return false;
        }
        return true;
    }

    private String dimensionPrompt(VisionImagePreparer.PreparedImage image) {
        return DIMENSION_PROMPT.body().replace("{{MODE_RULES}}",
            "普通模式逐条定位尺寸刻度端点；同一尺寸在整图与局部图重复时只保留一条。");
    }

    private String locatedDimensionPrompt() {
        return DIMENSION_PROMPT.body().replace("{{MODE_RULES}}",
            "尺寸线候选模式只读取后续 LINE-* 子图中两个红点之间的完整跨度，lineId 必须来自输入，端点由程序补充。");
    }

    private ObjectNode normalizeDimensionCrops(JsonNode output, List<VisionImagePreparer.DimensionCrop> crops, List<DimensionLineLocator.Line> lines, VisionImagePreparer.PreparedImage image) {
        ObjectNode normalized = objectMapper.createObjectNode();
        ArrayNode references = normalized.putArray("dimensionReferences");
        if (!output.path("dimensionReferences").isArray()) return normalized;
        for (JsonNode original : output.path("dimensionReferences")) {
            if (!original.isObject()) continue;
            ObjectNode reference = original.deepCopy();
            if (lines.size() >= 2) {
                var line = lines.stream().filter(candidate -> candidate.id().equals(original.path("lineId").asText())).findFirst().orElse(null);
                if (line == null) {
                    reference.putNull("start").putNull("end");
                } else {
                    reference.putArray("start").add(line.x1() * 1000.0 / image.width()).add(line.y1() * 1000.0 / image.height());
                    reference.putArray("end").add(line.x2() * 1000.0 / image.width()).add(line.y2() * 1000.0 / image.height());
                    reference.put("endpointSource", "MARGIN_STROKE");
                }
                references.add(reference);
                if (references.size() >= 64) break;
                continue;
            }
            String region = original.path("region").asText("FULL");
            var crop = crops.stream().filter(candidate -> candidate.name().equals(region)).findFirst().orElse(null);
            if (!"FULL".equals(region) && crop == null) {
                reference.putNull("start").putNull("end");
            } else if (crop != null) {
                for (String key : List.of("start", "end")) {
                    JsonNode point = original.path(key);
                    if (!point.isArray() || point.size() != 2 || !point.get(0).isNumber() || !point.get(1).isNumber() ||
                        point.get(0).asDouble() < 0 || point.get(0).asDouble() > 1000 || point.get(1).asDouble() < 0 || point.get(1).asDouble() > 1000) {
                        reference.putNull(key);
                    } else {
                        reference.putArray(key).add((crop.x() + point.get(0).asDouble() * crop.width() / 1000) * 1000 / image.width())
                            .add((crop.y() + point.get(1).asDouble() * crop.height() / 1000) * 1000 / image.height());
                    }
                }
            }
            references.add(reference);
            if (references.size() >= 64) break;
        }
        return normalized;
    }

    private String stripFence(String text) {
        String result = text.trim();
        if (result.startsWith("```")) {
            int firstLine = result.indexOf('\n');
            if (firstLine >= 0 && result.endsWith("```")) result = result.substring(firstLine + 1, result.length() - 3).trim();
        }
        return result;
    }

    private ObjectNode adapt(JsonNode modelOutput, VisionImagePreparer.PreparedImage image, String requestId) {
        if (modelOutput == null || !modelOutput.isObject() || !modelOutput.path("rooms").isArray()
            || modelOutput.path("rooms").size() > 200) {
            throw new BusinessException("模型返回的房间数据格式无效，请重试");
        }
        ObjectNode result = objectMapper.createObjectNode();
        result.put("success", true);
        result.put("parseStatus", "NEEDS_REVIEW");
        result.put("units", "px");
        result.put("coordinateSystem", "SOURCE_PAGE");
        result.put("recognitionRunId", UUID.randomUUID().toString());
        result.put("providerRequestId", requestId);
        result.put("sourceSha256", image.sourceSha256());
        result.put("imageSha256", image.imageSha256());
        result.put("pageNumber", image.pageNumber());
        result.put("pageCount", image.pageCount());
        result.set("modelOutput", modelOutput);
        result.set("promptVersions", objectMapper.createObjectNode()
            .put("space", SPACE_PROMPT.version()).put("roomLabels", ROOM_LABELS_PROMPT.version()));
        ObjectNode bounds = objectMapper.createObjectNode().put("minX", 0).put("minY", 0)
            .put("maxX", image.width()).put("maxY", image.height());
        result.set("drawingBounds", bounds);
        ObjectNode preview = result.putObject("preview");
        preview.put("width", image.width()).put("height", image.height()).put("pngBase64", image.base64());
        preview.set("bounds", bounds.deepCopy());
        ObjectNode resolution = result.putObject("unitResolution");
        resolution.put("rawUnit", "PIXEL").put("canonicalUnit", "px").put("scaleSource", "UNKNOWN")
            .put("confirmed", false).put("scaleAssumed", false).put("confidence", "low");
        resolution.putNull("scaleToMm");
        resolution.put("pageNumber", image.pageNumber()).put("pageCount", image.pageCount());
        ArrayNode rooms = result.putArray("rooms"), unnamed = result.putArray("unnamedRegions");
        ArrayNode unresolved = result.putArray("unresolvedSpaces");
        ArrayNode issues = result.putArray("qualityIssues");
        addIssue(issues, "CALIBRATION_REQUIRED", "图像实际比例尚未校准，请核对房间轮廓并校准实际长度后确认空间");
        addIssue(issues, "VISION_REVIEW_REQUIRED", "识别候选及墙线核查轮廓需人工复核；墙厚、孔洞、柱和通行区域尚未完整提取");
        Set<String> ids = new HashSet<>();
        int index = 0;
        for (JsonNode candidate : modelOutput.path("rooms")) {
            index++;
            List<List<Double>> polygon = polygon(candidate.path("polygon"), image);
            if (polygon == null) {
                if (candidate.path("label").isTextual()) {
                    unresolved.add(candidate.deepCopy());
                    addIssue(issues, "MISSING_ROOM_CONTOUR", candidate.path("label").asText()
                        + "：已识别空间名称，但未获得有效轮廓，保留为待补画候选");
                } else {
                    addIssue(issues, "INVALID_ROOM_POLYGON", "第 " + index + " 个候选轮廓无效，已保留原始输出供复核");
                }
                continue;
            }
            SpatialGeometry geometry = new SpatialGeometry();
            geometry.setCoordinateSystem(SpatialGeometry.COORDINATE_SOURCE_PAGE);
            geometry.setOuter(polygon);
            if (!geometryService.validate(geometry).isEmpty()) {
                addIssue(issues, "INVALID_ROOM_POLYGON", "第 " + index + " 个候选轮廓退化或自交，未应用为房间");
                continue;
            }
            String fingerprint = image.imageSha256() + ":" + polygon;
            String id = "VR-" + VisionImagePreparer.sha256(fingerprint.getBytes(StandardCharsets.UTF_8)).substring(0, 20);
            if (!ids.add(id)) {
                addIssue(issues, "DUPLICATE_ROOM_POLYGON", "重复候选轮廓已合并，请复核空间清单");
                continue;
            }
            String label = candidate.path("label").isTextual() ? candidate.path("label").asText().trim() : null;
            ObjectNode room = StringUtils.hasText(label) ? rooms.addObject() : unnamed.addObject();
            room.put("roomId", id).put("label", label);
            String type = candidate.path("roomType").asText("OTHER");
            room.put("roomType", ROOM_TYPES.contains(type) ? type : "OTHER");
            String confidence = candidate.path("confidence").asText("low");
            if (properties.isRefineRoomContours() && !candidate.path("contourGrounded").asBoolean(false)) {
                confidence = "low";
                addIssue(issues, "ROOM_CONTOUR_UNVERIFIED", (StringUtils.hasText(label) ? label : "未命名空间 " + index)
                    + "：未获得可靠墙网轮廓，当前为语义候选，需复核");
            }
            room.put("confidence", Set.of("high", "mid", "low").contains(confidence) ? confidence : "low");
            room.put("dimensionSource", "uncalibrated_image");
            room.put("dimensionText", candidate.path("dimensionText").isTextual() ? candidate.path("dimensionText").asText() : null);
            room.putNull("widthMm").putNull("depthMm").putNull("areaM2");
            room.set("polygon", objectMapper.valueToTree(polygon));
            room.put("contourGrounded", candidate.path("contourGrounded").asBoolean(false));
            if (candidate.path("contourRecovery").isTextual()) room.put("contourRecovery", candidate.path("contourRecovery").asText());
            if (candidate.path("contourGroundingSource").isTextual()) room.put("contourGroundingSource", candidate.path("contourGroundingSource").asText());
            JsonNode anchor = candidate.path("labelAnchor");
            if (candidate.path("contourGrounded").asBoolean(false) && anchor.isArray() && anchor.size() == 2) room.putObject("labelPoint")
                .put("x", anchor.get(0).asDouble() * image.width() / 1000)
                .put("y", anchor.get(1).asDouble() * image.height() / 1000);
            var box = geometryService.bounds(geometry);
            room.set("bbox", objectMapper.valueToTree(box));
            room.put("widthPx", box.getMaxX() - box.getMinX()).put("depthPx", box.getMaxY() - box.getMinY());
        }
        for (JsonNode warning : modelOutput.path("warnings")) {
            if (warning.isTextual()) addIssue(issues, "MODEL_WARNING", warning.asText());
        }
        if (rooms.isEmpty() && unnamed.isEmpty()) {
            result.put("parseStatus", "PARTIAL");
            addIssue(issues, "NO_ROOMS_DETECTED", "未获得有效空间轮廓，可重试或在底图上人工描绘");
        }
        return result;
    }

    private List<List<Double>> polygon(JsonNode input, VisionImagePreparer.PreparedImage image) {
        if (!input.isArray() || input.size() < 3 || input.size() > 256) return null;
        List<List<Double>> points = new ArrayList<>();
        for (JsonNode point : input) {
            if (!point.isArray() || point.size() != 2 || !point.get(0).isNumber() || !point.get(1).isNumber()) return null;
            double x = point.get(0).asDouble(), y = point.get(1).asDouble();
            if (!Double.isFinite(x) || !Double.isFinite(y) || x < 0 || x > 1000 || y < 0 || y > 1000) return null;
            points.add(List.of(x / 1000.0 * image.width(), y / 1000.0 * image.height()));
        }
        if (points.get(0).equals(points.get(points.size() - 1))) points.remove(points.size() - 1);
        return points.size() >= 3 ? points : null;
    }

    private void addIssue(ArrayNode issues, String code, String message) {
        issues.addObject().put("level", "warn").put("code", code).put("message", message);
    }
}
