package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class QwenVisionClientTest {
    private static final String GATEWAY_BASE = "https://drawing-gateway.example.test";
    private final ObjectMapper mapper = new ObjectMapper();
    private VisionProperties properties;
    private OpenAiGatewayProperties sharedGateway;
    private RestTemplate restTemplate;
    private MockRestServiceServer server;
    private QwenVisionClient client;
    private VisionTaskExecutors executors;
    @org.junit.jupiter.api.AfterEach
    void stopExecutors() { executors.destroy(); }

    @BeforeEach
    void setup() {
        properties = new VisionProperties();
        sharedGateway = new OpenAiGatewayProperties();
        properties.setApiKey("test-key");
        properties.setDrawingModel(FloorPlanVisionClient.QWEN_MAX);
        sharedGateway.setApiKey("gateway-test-key");
        sharedGateway.setBaseUrl(GATEWAY_BASE + "/v1/");
        properties.setRefineRoomContours(false);
        restTemplate = new RestTemplate();
        server = MockRestServiceServer.bindTo(restTemplate).ignoreExpectOrder(true).build();
        executors = new VisionTaskExecutors();
        client = new QwenVisionClient(restTemplate, properties, mapper,
            new VisionImagePreparer(properties), new SpatialGeometryService(), executors,
            new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway));
    }

    @Test
    void magpieKeepsDrawingAndLayoutOptionsStableWhileRoutingEachRequest() throws Exception {
        properties.setBaseUrl("https://magpie-office.internal:8443/v1");
        properties.setModel("qwen3-vl-plus");
        sharedGateway.setApiKey("");
        var drawing = new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway);
        assertEquals(List.of("qwen4-max"), drawing.modelOptions().models());
        assertEquals(List.of("qwen3-vl-plus"), client.listLayoutReferenceModels().models());
        var endpoint = properties.getBaseUrl() + "/chat/completions";
        server.expect(requestTo(endpoint))
            .andExpect(jsonPath("$.model").value("group/office-drawing"))
            .andExpect(jsonPath("$.enable_thinking").value(false))
            .andExpect(jsonPath("$.max_tokens").value(8192))
            .andRespond(withSuccess(completion("{}"), MediaType.APPLICATION_JSON));
        server.expect(requestTo(endpoint))
            .andExpect(jsonPath("$.model").value("group/office-layout"))
            .andExpect(jsonPath("$.max_tokens").value(6000))
            .andExpect(jsonPath("$.enable_thinking").value(false))
            .andExpect(jsonPath("$.reasoning_effort").doesNotExist())
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));

        var content = mapper.createArrayNode();
        content.addObject().put("type", "text").put("text", "读取尺寸");
        assertEquals("{}", drawing.complete(drawing.select("qwen4-max"), content, 8192).content());
        assertTrue(client.recognizeFurniture(image(), List.of(), null, "qwen3-vl-plus").isEmpty());
        server.verify();
    }

    @Test
    void magpiePreservesDrawingOptionsAndDefaultPrecedence() {
        properties.setBaseUrl(OfficeMagpie.BASE);
        sharedGateway.setBaseUrl(OfficeMagpie.BASE);
        properties.setDrawingModel("");
        properties.setModel("qwen3-vl-plus");
        var vision = new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway);
        assertEquals(List.of("qwen4-max", "gemini-4-neon", "gpt-6.2-sol", "gpt-6.2-astra"), vision.modelOptions().models());
        assertEquals("gpt-6.2-astra", vision.modelOptions().defaultModel());
        assertEquals("gpt-6.2-astra", vision.defaultModel().id());
        properties.setModel("gemini-4-neon");
        assertEquals("gemini-4-neon", vision.defaultModel().id());
        properties.setDrawingModel("gpt-6.2-sol");
        assertEquals("gpt-6.2-sol", vision.defaultModel().id());
        assertThrows(BusinessException.class, () -> vision.select("group/office-drawing-sol"));
    }

    @ParameterizedTest
    @CsvSource({
        "qwen4-max,     office-drawing,       12288",
        "gemini-4-neon, office-drawing-neon,  28672",
        "gpt-6.2-sol,   office-drawing-sol,   12288",
        "gpt-6.2-astra, office-drawing-astra, 12288"
    })
    void magpieDrawingsKeepTheSelectedModelAndItsProtocol(String modelId, String group, int tokens) throws Exception {
        properties.setBaseUrl(OfficeMagpie.BASE);
        sharedGateway.setBaseUrl(OfficeMagpie.BASE);
        sharedGateway.setApiKey("test-key");
        boolean sol = "gpt-6.2-sol".equals(modelId);
        boolean lowReasoning = sol || "gemini-4-neon".equals(modelId);
        server.expect(requestTo(OfficeMagpie.BASE + "/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("group/" + group))
            .andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath(sol ? "$.max_completion_tokens" : "$.max_tokens").value(tokens))
            .andExpect(sol ? jsonPath("$.temperature").doesNotExist() : jsonPath("$.temperature").value(0))
            .andExpect(lowReasoning ? jsonPath("$.reasoning_effort").value("low") : jsonPath("$.reasoning_effort").doesNotExist())
            .andExpect("qwen4-max".equals(modelId) ? jsonPath("$.enable_thinking").value(false) : jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(completion("{\"rooms\":[]}"), MediaType.APPLICATION_JSON));
        var vision = new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway);
        var result = client.recognize(image(), 1, vision.select(modelId));
        assertEquals(modelId, result.path("model").asText());
        server.verify();
    }

    @Test
    void magpieRoutesAuditUnderstandingAndImportIndependently() throws Exception {
        properties.setBaseUrl("https://magpie-office.internal:8443/v1");
        properties.setModel("qwen3-vl-plus");
        for (var group : List.of("office-audit", "office-product-understanding", "office-product-import")) {
            server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
                .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
                .andExpect(jsonPath("$.model").value("group/" + group))
                .andExpect(jsonPath("$.enable_thinking").value(false))
                .andRespond(withSuccess(completion("{\"status\":\"PASS\"}"), MediaType.APPLICATION_JSON));
        }
        var pictures = List.of(image().getBytes());
        var audit = client.auditRender("审核效果图", pictures);
        assertEquals("magpie-office.internal", audit.at("/route/gatewayHost").asText());
        assertEquals("group/office-audit", audit.at("/route/requestedModel").asText());
        assertEquals("PASS", client.understandProduct("商品理解", pictures).path("status").asText());
        assertEquals("PASS", client.suggestProductImport("导入", mapper.createObjectNode()).path("status").asText());
        assertEquals("qwen3-vl-plus", properties.getModel());
        server.verify();
    }

    @Test
    void selectsOnlyConfiguredDrawingModels() {
        var vision = new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway);
        sharedGateway.setApiKey("");
        assertEquals(List.of("qwen4-max"), vision.modelOptions().models());
        assertEquals("qwen4-max", vision.defaultModel().id());
        assertThrows(BusinessException.class, () -> vision.select("gpt-6.2-sol"));
        sharedGateway.setApiKey("gateway-test-key");
        assertEquals(List.of("qwen4-max", "gemini-4-neon", "gpt-6.2-sol", "gpt-6.2-astra"), vision.modelOptions().models());
        assertEquals("qwen4-max", vision.modelOptions().defaultModel());
        assertThrows(BusinessException.class, () -> vision.select("qwen3-vl-plus"));
        properties.setApiKey("");
        assertEquals(List.of("gemini-4-neon", "gpt-6.2-sol", "gpt-6.2-astra"), vision.modelOptions().models());
        assertEquals("gemini-4-neon", vision.modelOptions().defaultModel());
        assertEquals("gemini-4-neon", vision.defaultModel().id());
        assertTrue(assertThrows(BusinessException.class, () -> vision.select("qwen4-max"))
            .getMessage().contains("DASHSCOPE_API_KEY"));
        sharedGateway.setBaseUrl("https://drawing-gateway.example.test?key=untrusted");
        assertTrue(vision.modelOptions().models().isEmpty());
        assertNull(vision.modelOptions().defaultModel());
        properties.setApiKey("test-key");
        sharedGateway.setBaseUrl(GATEWAY_BASE);
        properties.setUrl("https://recognition.example.test/recognize");
        assertTrue(vision.modelOptions().models().isEmpty());
    }

    @Test
    void drawingUsesSharedConnectionAndNeverMixesPartialOverrides() throws Exception {
        properties.setApiKey("");
        sharedGateway.setApiKey("shared-test-key");
        sharedGateway.setBaseUrl("https://shared-gateway.example.test/v1");
        var vision = new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway);
        assertEquals(List.of("gemini-4-neon", "gpt-6.2-sol", "gpt-6.2-astra"), vision.modelOptions().models());

        server.expect(requestTo("https://shared-gateway.example.test/v1/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer shared-test-key"))
            .andExpect(jsonPath("$.model").value("gpt-6.2-sol"))
            .andRespond(withSuccess(completion("{\"rooms\":[]}"), MediaType.APPLICATION_JSON));
        client.recognize(image(), 1, vision.select("gpt-6.2-sol"));

        sharedGateway.setBaseUrl("https://new-gateway.example.test");
        sharedGateway.setApiKey("");
        assertTrue(vision.modelOptions().models().isEmpty());
        sharedGateway.setApiKey("shared-test-key");
        properties.setOpenAiBaseUrl("https://dedicated-gateway.example.test");
        assertTrue(vision.modelOptions().models().isEmpty());
        properties.setOpenAiApiKey("dedicated-test-key");
        assertEquals("dedicated-gateway.example.test", vision.requireConfigured(vision.select("gpt-6.2-sol")).gatewayHost());
        server.verify();
    }

    @Test
    void geminiUsesGatewayChatProtocolForRoomsAndLabels() throws Exception {
        properties.setRefineRoomContours(true);
        for (boolean labels : new boolean[]{false, true}) {
            var response = mapper.createObjectNode().put("id", labels ? "gemini-labels" : "gemini-rooms")
                .put("model", "gemini-4-neon");
            var parts = response.putArray("choices").addObject().put("finish_reason", "stop")
                .putObject("message").putArray("content");
            parts.addObject().put("type", "text").put("text", labels ? "{\"labels\":[]}" : "{\"rooms\":[]}");
            server.expect(requestTo(GATEWAY_BASE + "/v1/chat/completions"))
                .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer gateway-test-key"))
                .andExpect(jsonPath("$.model").value("gemini-4-neon"))
                .andExpect(jsonPath("$.response_format.type").value("json_object"))
                .andExpect(jsonPath("$.max_tokens").value(labels ? 20480 : 28672))
                .andExpect(jsonPath("$.reasoning_effort").value("low"))
                .andExpect(jsonPath("$.messages[0].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/png;base64,")))
                .andRespond(withSuccess(response.toString(), MediaType.APPLICATION_JSON));
        }
        var vision = new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway);
        var result = client.recognize(image(), 1, vision.select("gemini-4-neon"));
        assertEquals("gemini-4-neon", result.path("model").asText());
        assertEquals("openai-compatible", result.path("recognitionGateway").asText());
        assertEquals("gemini-4-neon", result.path("providerModel").asText());
        assertEquals("gemini-rooms", result.path("providerRequestId").asText());
        assertEquals("gemini-labels", result.path("independentLabelLocalization").path("providerRequestId").asText());
        server.verify();
    }

    @Test
    void solUsesReasoningChatParametersAndRecordsItsModel() throws Exception {
        sharedGateway.setBaseUrl(GATEWAY_BASE);
        server.expect(requestTo(GATEWAY_BASE + "/v1/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer gateway-test-key"))
            .andExpect(jsonPath("$.model").value("gpt-6.2-sol"))
            .andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath("$.max_completion_tokens").value(12288))
            .andExpect(jsonPath("$.reasoning_effort").value("low"))
            .andExpect(jsonPath("$.temperature").doesNotExist())
            .andExpect(jsonPath("$.enable_thinking").doesNotExist())
            .andExpect(jsonPath("$.messages[0].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/png;base64,")))
            .andRespond(withSuccess(completion("{\"rooms\":[]}"), MediaType.APPLICATION_JSON));
        var vision = new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway);
        var result = client.recognize(image(), 1, vision.select("gpt-6.2-sol"));
        assertEquals("openai", result.path("recognitionSource").asText());
        assertEquals("gpt-6.2-sol", result.path("model").asText());
        server.verify();
    }

    @Test
    void referenceFurnitureUsesCropNormalizedCoordinatesAndRejectsInvalidBoxes() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.max_tokens").value(6000))
            .andExpect(content().string(containsString("正交空间俯视图")))
            .andExpect(content().string(containsString("不是室内透视照片、立面图或轴测图")))
            .andRespond(withSuccess(completion("""
                {"furniture":[
                  {"templateId":"desk-manager","categoryId":"workstation","group":"office","bbox":[100,200,350,300],"featureDirection":"LEFT","longAxis":"VERTICAL","confidence":"high"},
                  {"templateId":"chair-office","categoryId":"workstation","group":"office","bbox":[1,2,1400,400],"confidence":"high"},
                  {"templateId":"cabinet-entry","categoryId":"entry","group":"bad group","bbox":[700,50,800,150],"featureDirection":"SIDEWAYS","longAxis":"HORIZONTAL","rotation":42,"confidence":"high"}
                ]}
                """), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image());
        assertEquals(2, marks.size());
        assertEquals(0.1, marks.get(0).x(), 1e-9);
        assertEquals(0.25, marks.get(0).width(), 1e-9);
        assertEquals(90, marks.get(0).rotation());
        assertEquals("low", marks.get(1).confidence());
        assertEquals(0, marks.get(1).rotation());
        server.verify();
    }

    @Test
    void referenceFurnitureMapsDirectionEvidenceAndDowngradesUnreliableOrientation() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andRespond(withSuccess(completion("""
                {"furniture":[
                  {"templateId":"desk-l","categoryId":"workstation","group":"g","bbox":[100,100,200,200],"featureDirection":"DOWN","longAxis":"NONE","confidence":"high"},
                  {"templateId":"desk-manager-l","categoryId":"workstation","group":"g","bbox":[100,100,200,200],"featureDirection":"LEFT","longAxis":"NONE","confidence":"high"},
                  {"templateId":"desk-executive-l","categoryId":"workstation","group":"g","bbox":[100,100,200,200],"featureDirection":"UP","longAxis":"NONE","confidence":"high"},
                  {"templateId":"desk-l","categoryId":"workstation","group":"g","bbox":[100,100,200,200],"featureDirection":"RIGHT","longAxis":"NONE","confidence":"high"},
                  {"templateId":"coffee-rect","categoryId":"sofa","group":"g","bbox":[100,100,300,200],"featureDirection":"NONE","longAxis":"HORIZONTAL","confidence":"high"},
                  {"templateId":"coffee-rect","categoryId":"sofa","group":"g","bbox":[100,100,200,300],"featureDirection":"NONE","longAxis":"VERTICAL","confidence":"high"},
                  {"templateId":"coffee-round","categoryId":"sofa","group":"g","bbox":[100,100,200,200],"featureDirection":"NONE","longAxis":"NONE","confidence":"mid"},
                  {"templateId":"desk-manager-l","categoryId":"workstation","group":"g","bbox":[100,100,200,300],"featureDirection":"UNKNOWN","longAxis":"VERTICAL","confidence":"high"},
                  {"templateId":"desk-manager-l","categoryId":"workstation","group":"g","bbox":[100,100,200,300],"rotation":270,"confidence":"high"},
                  {"templateId":"chair-office","categoryId":"workstation","group":"g","bbox":[100,100,200,200],"featureDirection":"SIDEWAYS","longAxis":"HORIZONTAL","confidence":"high"},
                  {"templateId":"coffee-round","categoryId":"sofa","group":"g","bbox":[100,100,200,200],"featureDirection":"NONE","longAxis":"UNKNOWN","confidence":"high"},
                  {"templateId":"chair-meeting-mid-back","categoryId":"meeting","group":"g","bbox":[100,100,200,200],"featureDirection":"DOWN","longAxis":"NONE","confidence":"high"},
                  {"templateId":"chair-office","categoryId":"workstation","group":"g","bbox":[100,100,200,200],"featureDirection":"NONE","longAxis":"NONE","confidence":"high"}
                ]}
                """), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image(), List.of(),
            new QwenVisionClient.SpaceContext(4000, 2000, null, null, null));
        assertEquals(List.of(0, 90, 180, 270, 0, 90, 0, 90, 0, 0, 0, 180, 0),
            marks.stream().map(QwenVisionClient.FurnitureMark::rotation).toList());
        assertEquals(List.of("low", "low", "low", "low", "high", "high", "mid", "low", "low", "low", "low", "high", "low"),
            marks.stream().map(QwenVisionClient.FurnitureMark::confidence).toList());
        server.verify();
    }

    @Test
    void referenceFurnitureSupportsObliqueDirectionAngleDeg() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andRespond(withSuccess(completion("""
                {"furniture":[
                  {"templateId":"chair-visitor","categoryId":"dining","group":"1","bbox":[100,100,200,200],"featureDirection":"DOWN","directionAngleDeg":30,"longAxis":"NONE","confidence":"high"},
                  {"templateId":"chair-visitor","categoryId":"dining","group":"1","bbox":[300,100,400,200],"featureDirection":"UP","directionAngleDeg":150,"longAxis":"NONE","confidence":"mid"},
                  {"templateId":"chair-meeting-mid-back","categoryId":"meeting","group":"1","bbox":[500,100,600,200],"featureDirection":"DOWN","directionAngleDeg":30,"longAxis":"NONE","confidence":"high"},
                  {"templateId":"desk-l","categoryId":"workstation","group":"2","bbox":[600,100,800,300],"featureDirection":"DOWN","directionAngleDeg":45,"longAxis":"NONE","confidence":"high"}
                ]}
                """), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image(), List.of(),
            new QwenVisionClient.SpaceContext(4000, 2000, null, null, null));
        assertEquals(List.of(30, 150, 210, 45),
            marks.stream().map(QwenVisionClient.FurnitureMark::rotation).toList());
        assertEquals(List.of("high", "mid", "high", "low"),
            marks.stream().map(QwenVisionClient.FurnitureMark::confidence).toList());
        server.verify();
    }

    @Test
    void referenceFurniturePassesMirrorXAndRotatesSeriesMeetingChairs() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andRespond(withSuccess(completion("""
                {"furniture":[
                  {"templateId":"desk-executive-l","categoryId":"workstation","group":"1","bbox":[100,100,300,300],"featureDirection":"LEFT","longAxis":"NONE","confidence":"high","mirrorX":true},
                  {"templateId":"desk-l","categoryId":"workstation","group":"2","bbox":[400,100,600,300],"featureDirection":"DOWN","longAxis":"NONE","confidence":"high","mirrorX":false},
                  {"templateId":"chair-meeting-booth","categoryId":"meeting","group":"3","bbox":[700,100,800,200],"featureDirection":"DOWN","longAxis":"NONE","confidence":"high"},
                  {"templateId":"counter-l","categoryId":"bar","group":"4","bbox":[100,400,300,600],"featureDirection":"UP","longAxis":"NONE","confidence":"high","mirrorX":false},
                  {"templateId":"counter-l","categoryId":"bar","group":"5","bbox":[400,400,600,600],"featureDirection":"UP","longAxis":"NONE","confidence":"high","mirrorX":true}
                ]}
                """), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image(), List.of(),
            new QwenVisionClient.SpaceContext(4000, 2000, null, null, null));
        assertEquals(Boolean.TRUE, marks.get(0).mirrorX());
        assertNull(marks.get(1).mirrorX());
        assertEquals(180, marks.get(2).rotation());
        assertEquals(Boolean.TRUE, marks.get(3).mirrorX());
        assertNull(marks.get(4).mirrorX());
        server.verify();
    }

    @Test
    void referenceFurnitureFallbackGroupsAvoidExistingAndFutureIds() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andRespond(withSuccess(completion("""
                {"furniture":[
                  {"templateId":"coffee-round","categoryId":"sofa","group":"item-1","bbox":[100,100,200,200],"featureDirection":"NONE","longAxis":"NONE","confidence":"high"},
                  {"templateId":"coffee-round","categoryId":"sofa","group":"bad group","bbox":[300,100,400,200],"featureDirection":"NONE","longAxis":"NONE","confidence":"high"},
                  {"templateId":"coffee-round","categoryId":"sofa","group":"item-2","bbox":[500,100,600,200],"featureDirection":"NONE","longAxis":"NONE","confidence":"high"}
                ]}
                """), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image());
        assertEquals(List.of("item-1", "item-3", "item-2"), marks.stream().map(QwenVisionClient.FurnitureMark::group).toList());
        server.verify();
    }

    @Test
    void referenceFurniturePromptDefinesDirectionEvidence() throws Exception {
        String systemPath = "$.messages[0].content";
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.messages[0].role").value("system"))
            .andExpect(jsonPath("$.messages[1].role").value("user"))
            .andExpect(jsonPath(systemPath).value(containsString("featureDirection 只描述家具在图像中的可见方向证据")))
            .andExpect(jsonPath(systemPath).value(containsString("L 型桌看突出部分方向")))
            .andExpect(jsonPath(systemPath).value(containsString("不得输出或换算 rotation")))
            .andExpect(jsonPath(systemPath).value(containsString("longAxis 取 HORIZONTAL/VERTICAL/NONE/UNKNOWN")))
            .andExpect(jsonPath(systemPath).value(containsString("不能因 bbox 为正方形就把 featureDirection 写成 NONE")))
            .andExpect(jsonPath(systemPath).value(containsString("featureDirection=UNKNOWN 且 confidence=low")))
            .andExpect(jsonPath(systemPath).value(containsString("该家具的宽深必须固定为这条记录的 widthMm/depthMm")))
            .andExpect(jsonPath(systemPath).value(containsString("同一 templateId 有多条规格时也必须选定其中最接近的一条")))
            .andExpect(jsonPath(systemPath).value(containsString("不得因为图上画得偏大、偏小、遮挡或边缘裁切而缩放、拉伸或另造尺寸")))
            .andExpect(jsonPath(systemPath).value(containsString("先由可见家具占地外框确定中心，再按固定宽深生成同中心的 bbox")))
            .andExpect(jsonPath(systemPath).value(containsString("\"bbox\":[600,150,760,330],\"featureDirection\":\"RIGHT\",\"longAxis\":\"VERTICAL\"")))
            .andExpect(jsonPath(systemPath).value(not(containsString("\"rotation\":"))))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        assertEquals(0, client.recognizeFurniture(image()).size());
        server.verify();
    }

    @Test
    void referenceFurniturePromptEmbedsLegendHints() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(content().string(containsString("定制演示桌 999×888mm")))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image(), List.of(
            new QwenVisionClient.LegendHint("desk-straight", "workstation", "定制演示桌", 999, 888)));
        assertEquals(0, marks.size());
        server.verify();
    }

    @Test
    void referenceFurniturePromptEmbedsCropScaleAndRoomContext() throws Exception {
        String promptPath = "$.messages[1].content[0].text";
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.messages[0].role").value("system"))
            .andExpect(jsonPath("$.messages[1].role").value("user"))
            .andExpect(content().string(containsString("200×100 px")))
            .andExpect(content().string(containsString("4000×2000 mm")))
            .andExpect(content().string(containsString("20.00 mm/px")))
            .andExpect(content().string(containsString("7.2 m²")))
            .andExpect(content().string(containsString("bbox 仍是唯一输出几何依据")))
            .andExpect(jsonPath(promptPath).value(containsString("featureDirection 为 DOWN/UP 时旋转后占地为所选记录的 widthMm×depthMm，为 LEFT/RIGHT 时为 depthMm×widthMm")))
            .andExpect(jsonPath(promptPath).value(containsString("bbox 宽度=(右-左)=旋转后占地宽/裁图实际宽×1000")))
            .andExpect(jsonPath(promptPath).value(containsString("保持可见占地中心，由中心和固定宽深计算左上、右下")))
            .andExpect(jsonPath(promptPath).value(containsString("禁止继续使用观测 bbox 的宽深或为贴合外框而缩放家具")))
            .andExpect(jsonPath(promptPath).value(containsString("只输出方向证据，不输出 rotation")))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image(), List.of(),
            new QwenVisionClient.SpaceContext(4000, 2000, 3800.0, 1900.0, 7.2));
        assertEquals(0, marks.size());
        server.verify();
    }

    @Test
    void referenceFurnitureFallsBackToLowWithoutScaleContext() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(content().string(containsString("未提供裁图与房间的实际尺度")))
            .andExpect(content().string(containsString("不得编造换算比例")))
            .andExpect(content().string(containsString("所有家具 confidence=low")))
            .andExpect(content().string(not(containsString("mm/px"))))
            .andRespond(withSuccess(completion("""
                {"furniture":[{"templateId":"chair-office","categoryId":"workstation","group":"1",
                  "bbox":[100,100,200,200],"featureDirection":"DOWN","longAxis":"NONE","confidence":"high"}]}
                """), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image());
        assertEquals(List.of("low"), marks.stream().map(QwenVisionClient.FurnitureMark::confidence).toList());
        server.verify();
    }

    @Test
    void referenceFurnitureFallsBackToLowForAspectMismatchedScaleContext() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(content().string(containsString("未提供裁图与房间的实际尺度")))
            .andExpect(content().string(not(containsString("4000×6000 mm"))))
            .andRespond(withSuccess(completion("""
                {"furniture":[{"templateId":"coffee-rect","categoryId":"sofa","group":"1",
                  "bbox":[100,100,200,300],"featureDirection":"NONE","longAxis":"VERTICAL","confidence":"mid"}]}
                """), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image(), List.of(),
            new QwenVisionClient.SpaceContext(4000, 6000, null, null, null));
        assertEquals(List.of("low"), marks.stream().map(QwenVisionClient.FurnitureMark::confidence).toList());
        assertEquals(90, marks.getFirst().rotation());
        server.verify();
    }

    @Test
    void referenceFurnitureAcceptsAspectWithinTolerance() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(content().string(containsString("4040×2000 mm")))
            .andExpect(content().string(containsString("20.20 mm/px")))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        client.recognizeFurniture(image(), List.of(),
            new QwenVisionClient.SpaceContext(4040, 2000, null, null, null));
        server.verify();
    }

    @Test
    void referenceFurnitureIgnoresImpossibleRoomArea() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(content().string(containsString("未提供裁图与房间的实际尺度")))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        var marks = client.recognizeFurniture(image(), List.of(),
            new QwenVisionClient.SpaceContext(4000, 2000, 3800.0, 1900.0, 20.0));
        assertEquals(0, marks.size());
        server.verify();
    }

    @Test
    void referenceFurnitureAcceptsJpegWithoutReencodingToPng() throws Exception {
        var img = new BufferedImage(200, 100, BufferedImage.TYPE_INT_RGB);
        var out = new ByteArrayOutputStream();
        ImageIO.write(img, "jpg", out);
        var jpeg = new MockMultipartFile("file", "room.jpg", "image/jpeg", out.toByteArray());
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.messages[0].role").value("system"))
            .andExpect(jsonPath("$.messages[1].role").value("user"))
            .andExpect(jsonPath("$.messages[1].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/jpeg;base64,")))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        assertEquals(0, client.recognizeFurniture(jpeg).size());
        server.verify();
    }

    @Test
    void listLayoutReferenceModelsUsesUnifiedRegistry() {
        var gpt = new VisionProperties.ModelConfig();
        gpt.setModelId("gpt-5-id");
        gpt.setModelName("gpt-5-mini");
        gpt.setBaseUrl("https://relay.example.com");
        gpt.setApiKey("relay-key");
        gpt.setEnabled(true);
        gpt.setLayoutReference(true);
        var disabled = new VisionProperties.ModelConfig();
        disabled.setModelId("disabled-id");
        disabled.setModelName("qwen3-vl-max");
        disabled.setBaseUrl("https://relay.example.com");
        disabled.setApiKey("relay-key");
        disabled.setEnabled(false);
        var embedding = new VisionProperties.ModelConfig();
        embedding.setModelName("text-embedding-v4");
        embedding.setBaseUrl("https://relay.example.com");
        embedding.setApiKey("relay-key");
        properties.getModels().put("open-ai", List.of(gpt, disabled, embedding));
        var registryClient = new QwenVisionClient(restTemplate, properties, mapper,
            new VisionImagePreparer(properties), new SpatialGeometryService(), executors,
            new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway));
        var result = registryClient.listLayoutReferenceModels();
        assertEquals("registry", result.source());
        assertEquals("gpt-5-id", result.defaultModel());
        assertEquals(List.of("gpt-5-id"), result.models());
        assertThrows(BusinessException.class, () -> registryClient.recognizeFurniture(image(), List.of(), null, "text-embedding-v4"));
    }

    @Test
    void relayReasoningModelsReceiveLowReasoningEffort() throws Exception {
        var gpt = new VisionProperties.ModelConfig();
        gpt.setModelId("gpt-5-id");
        gpt.setModelName("gpt-5-mini");
        gpt.setBaseUrl("https://relay.example.com");
        gpt.setApiKey("relay-key");
        gpt.setEnabled(true);
        gpt.setLayoutReference(true);
        var o3 = new VisionProperties.ModelConfig();
        o3.setModelId("o3-id");
        o3.setModelName("o3-mini");
        o3.setBaseUrl("https://relay.example.com");
        o3.setApiKey("relay-key");
        o3.setEnabled(true);
        o3.setLayoutReference(true);
        properties.getModels().put("open-ai", List.of(gpt, o3));
        var registryClient = new QwenVisionClient(restTemplate, properties, mapper,
            new VisionImagePreparer(properties), new SpatialGeometryService(), executors,
            new FloorPlanVisionClient(restTemplate, properties, mapper, sharedGateway));
        server.expect(requestTo("https://relay.example.com/v1/chat/completions"))
            .andExpect(jsonPath("$.model").value("gpt-5-mini"))
            .andExpect(jsonPath("$.reasoning_effort").value("low"))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://relay.example.com/v1/chat/completions"))
            .andExpect(jsonPath("$.model").value("o3-mini"))
            .andExpect(jsonPath("$.reasoning_effort").value("low"))
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));
        assertEquals(0, registryClient.recognizeFurniture(image()).size());
        assertEquals(0, registryClient.recognizeFurniture(image(), List.of(), null, "o3-id").size());
        server.verify();
    }

    @Test
    void obliqueMarkRetainsOnlyVerifiedLegendDimensions() throws Exception {
        var hints = List.of(new QwenVisionClient.LegendHint("desk-straight", "workstation", "职员桌", 1600, 700));
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andRespond(withSuccess(completion("""
                {"furniture":[
                  {"templateId":"desk-straight","categoryId":"workstation","legendIndex":0,
                   "bbox":[100,100,300,300],"featureDirection":"DOWN","directionAngleDeg":30,"confidence":"high"},
                  {"templateId":"desk-straight","categoryId":"workstation","legendIndex":12,
                   "bbox":[350,100,550,300],"featureDirection":"DOWN","directionAngleDeg":30,"confidence":"high"}
                ]}
                """), MediaType.APPLICATION_JSON));
        var result = client.recognizeFurniture(image(), hints, null);
        assertEquals(30, result.getFirst().rotation());
        assertEquals(1600, result.getFirst().localWidthMm());
        assertEquals(700, result.getFirst().localDepthMm());
        assertNull(result.get(1).localWidthMm());
        assertEquals("low", result.get(1).confidence());
        server.verify();
    }

    @Test
    void ungroundedModelConfidenceIsLoweredEvenWhenNoWallCorrectionWasAttempted() throws Exception {
        properties.setRefineRoomContours(true);
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("qwen4-max"))
            .andExpect(jsonPath("$.max_tokens").value(4096))
            .andRespond(withSuccess(completion("{\"labels\":[]}"), MediaType.APPLICATION_JSON));
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("qwen4-max"))
            .andExpect(jsonPath("$.max_tokens").value(12288))
            .andRespond(withSuccess(completion("""
                {"rooms":[{"label":"开放办公区","roomType":"OPEN_OFFICE","confidence":"high",
                "polygon":[[100,100],[900,100],[900,900],[100,900]]}]}
                """), MediaType.APPLICATION_JSON));
        var result = client.recognize(image(), 1);
        assertEquals("low", result.path("rooms").get(0).path("confidence").asText());
        assertFalse(result.path("rooms").get(0).path("contourGrounded").asBoolean());
        assertTrue(result.path("qualityIssues").toString().contains("ROOM_CONTOUR_UNVERIFIED"));
        assertEquals("high", result.path("initialModelOutput").path("rooms").get(0).path("confidence").asText());
        server.verify();
    }

    @Test
    void actualOverflowResponseStillImportsTheMainOfficeAndAllSixSupervisorRooms() throws Exception {
        properties.setRefineRoomContours(true);
        JsonNode fixture; byte[] png;
        try (var json = getClass().getResourceAsStream("/floorplans/overflow-open-floor.json");
             var image = getClass().getResourceAsStream("/floorplans/thin-partitions.png")) {
            fixture = mapper.readTree(json); png = image.readAllBytes();
        }
        server.expect(jsonPath("$.max_tokens").value(12288))
            .andRespond(withSuccess(completion(fixture.path("initialModelOutput").toString()), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096))
            .andRespond(withSuccess(completion(fixture.path("labelLocalization").toString()), MediaType.APPLICATION_JSON));
        var result = client.recognize(new MockMultipartFile("file", "7.png", "image/png", png), 1);
        int open = 0, offices = 0;
        for (var room : result.path("rooms")) {
            if ("OPEN_OFFICE".equals(room.path("roomType").asText())) {
                open++; assertEquals("开放办公区(38人)", room.path("label").asText());
                assertTrue(room.path("polygon").size() > 4, "保留左侧凹角和柱角");
                for (var point : room.path("polygon")) {
                    assertTrue(point.get(0).asDouble() >= 0 && point.get(0).asDouble() <= 1849);
                    assertTrue(point.get(1).asDouble() >= 0 && point.get(1).asDouble() <= 1270);
                }
            }
            if ("主管室".equals(room.path("label").asText())) offices++;
        }
        assertEquals(1, open); assertEquals(6, offices);
        assertEquals(1175, result.path("initialModelOutput").path("rooms").get(13).path("polygon").get(1).get(0).asInt(), "原始错误响应保留");
        assertFalse(result.path("unitResolution").path("confirmed").asBoolean());
        server.verify();
    }

    @Test
    void actualMixedOfficeResponseRetainsMissingRoomsEvenWithClosedEdgeTupleEncoding() throws Exception {
        properties.setRefineRoomContours(true);
        for (String fixtureName : java.util.List.of("mixed-office-hybrid", "mixed-office-flat")) {
            JsonNode fixture; byte[] png;
            try (var json = getClass().getResourceAsStream("/floorplans/" + fixtureName + ".json");
                 var image = getClass().getResourceAsStream("/floorplans/mixed-office.png")) {
                fixture = mapper.readTree(json); png = image.readAllBytes();
            }
            assertEquals(fixture.path("sourceImageSha256").asText(), VisionImagePreparer.sha256(png));
            server.expect(jsonPath("$.max_tokens").value(12288))
                .andRespond(withSuccess(completion(fixture.path("initialModelOutput").toString()), MediaType.APPLICATION_JSON));
            server.expect(jsonPath("$.max_tokens").value(4096))
                .andRespond(withSuccess(completion(fixture.path("labelLocalization").toString()), MediaType.APPLICATION_JSON));
            var result = client.recognize(new MockMultipartFile("file", "8.png", "image/png", png), 1);
            var names = new java.util.HashSet<String>();
            for (var room : result.path("rooms")) {
                names.add(room.path("label").asText());
                assertTrue(room.path("polygon").size() >= 3);
                assertTrue(room.path("widthMm").isNull());
                if (!room.path("contourGrounded").asBoolean()) assertEquals("low", room.path("confidence").asText());
            }
            assertEquals(22, result.path("rooms").size(), names.toString());
            assertTrue(names.containsAll(java.util.Set.of("会议室", "办公区", "展厅", "总经室", "财务室", "技术部", "副总办公室", "文印", "储物间", "休闲茶室")), names.toString());
            assertFalse(names.contains("钢琴")); assertFalse(names.contains("外机"));
            assertEquals(fixture.path("initialModelOutput"), result.path("initialModelOutput"), "保留原始错误编码");
            assertEquals(2, result.path("semanticModelOutput").path("rooms").get(0).path("polygon").get(0).size());
            assertFalse(result.path("unitResolution").path("confirmed").asBoolean());
            if (fixtureName.equals("mixed-office-hybrid")) {
                var tea = java.util.stream.StreamSupport.stream(result.path("rooms").spliterator(), false)
                    .filter(room -> "休闲茶室".equals(room.path("label").asText())).findFirst().orElseThrow();
                assertFalse(tea.path("contourGrounded").asBoolean(), "不能把茶室扩张到楼梯核心区");
                assertEquals(fixture.path("initialModelOutput").path("rooms").get(22).path("polygon").get(0).get(0).asDouble() * 1894 / 1000,
                    tea.path("polygon").get(0).get(0).asDouble(), .001);
            }
            server.verify(); server.reset();
        }
    }

    @Test
    void disconnectedEdgeTuplesAreNotGuessedIntoRoomPolygons() throws Exception {
        server.expect(jsonPath("$.max_tokens").value(12288))
            .andRespond(withSuccess(completion("""
                {"rooms":[{"label":"会议室","polygon":[[10,10,50,10],[60,10,50,50],[50,50,10,10]]}]}
                """), MediaType.APPLICATION_JSON));
        var result = client.recognize(image(), 1);
        assertEquals(0, result.path("rooms").size());
        assertEquals("会议室", result.path("unresolvedSpaces").get(0).path("label").asText());
        server.verify();
    }

    @Test
    void independentRequestsOverlapBeforeEitherResponseIsReleased() throws Exception {
        properties.setRefineRoomContours(true);
        var entered = new java.util.concurrent.CountDownLatch(2);
        String labelsResponse = completion("{\"labels\":[]}");
        String roomsResponse = completion("{\"rooms\":[]}");
        var transport = new RestTemplate();
        transport.getInterceptors().add((request, body, execution) -> {
            int tokens = mapper.readTree(body).path("max_tokens").asInt();
            entered.countDown();
            try { assertTrue(entered.await(5, java.util.concurrent.TimeUnit.SECONDS), "两个请求必须同时在途，不能等待前一个返回"); }
            catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new java.io.IOException(interrupted); }
            return new org.springframework.mock.http.client.MockClientHttpResponse(
                (tokens == 4096 ? labelsResponse : roomsResponse).getBytes(java.nio.charset.StandardCharsets.UTF_8), HttpStatus.OK);
        });
        var parallel = new QwenVisionClient(transport, properties, mapper, new VisionImagePreparer(properties), new SpatialGeometryService(), executors,
            new FloorPlanVisionClient(transport, properties, mapper, sharedGateway));
        var stages = new java.util.ArrayList<String>();
        var progress = new RecognitionProgress(mapper, value -> stages.add(value.path("stage").asText()));
        var result = parallel.recognizePrepared(new VisionImagePreparer(properties).prepare(image(), 1), progress);
        assertNotNull(result);
        assertTrue(progress.snapshot().path("timingsMs").has("spaces"));
        assertTrue(progress.snapshot().path("timingsMs").has("labels"));
        assertTrue(progress.snapshot().path("timingsMs").has("contours"));
        assertEquals("RECOGNIZING", stages.get(0));
        assertEquals("REFINING", stages.get(stages.size() - 1));
        progress.stage("FAILED");
        progress.completed("late", System.nanoTime());
        progress.stage("DONE");
        assertEquals("FAILED", progress.snapshot().path("stage").asText());
        assertFalse(progress.snapshot().path("timingsMs").has("late"));
    }

    @Test
    void usesDirectDashScopeQwenAndSameImageForPreviewWithoutInventingPhysicalDimensions() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(method(HttpMethod.POST))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("qwen4-max"))
            .andExpect(jsonPath("$.enable_thinking").value(false))
            .andExpect(jsonPath("$.reasoning_effort").doesNotExist())
            .andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath("$.messages[0].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/png;base64,")))
            .andRespond(withSuccess(completion("""
                {"rooms":[{"label":"会议室","roomType":"MEETING_ROOM","confidence":"high",
                 "widthMm":9999,"areaM2":9999,
                 "polygon":[[0,0],[1000,0],[1000,500],[500,500],[500,1000],[0,1000]]}]}
                """), MediaType.APPLICATION_JSON));
        JsonNode result = client.recognize(image(), 1);
        assertEquals("qwen", result.path("recognitionSource").asText());
        assertEquals("dashscope", result.path("recognitionGateway").asText());
        assertEquals("px", result.path("units").asText());
        assertEquals("NEEDS_REVIEW", result.path("parseStatus").asText());
        assertFalse(result.path("unitResolution").path("confirmed").asBoolean());
        assertTrue(result.path("unitResolution").path("scaleToMm").isNull());
        JsonNode room = result.path("rooms").get(0);
        assertEquals(6, room.path("polygon").size());
        assertEquals(200, room.path("polygon").get(1).get(0).asDouble());
        assertEquals(50, room.path("polygon").get(2).get(1).asDouble());
        assertTrue(room.path("widthMm").isNull());
        assertTrue(room.path("areaM2").isNull());
        assertEquals(9999, result.path("modelOutput").path("rooms").get(0).path("widthMm").asInt());
        assertEquals(result.path("drawingBounds"), result.path("preview").path("bounds"));
        byte[] preview = Base64.getDecoder().decode(result.path("preview").path("pngBase64").asText());
        assertEquals(200, ImageIO.read(new ByteArrayInputStream(preview)).getWidth());
        assertFalse(properties.toString().contains("test-key"));
        server.verify();
    }

    @Test
    void defaultWallGroundingLocatesLabelsIndependentlyWithoutInlineDimensions() throws Exception {
        assertTrue(new VisionProperties().isRefineRoomContours());
        properties.setRefineRoomContours(true);
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"rooms":[{"label":"办公室","roomType":"EXECUTIVE_OFFICE",
              "polygon":[[105,131],[430,131],[430,350],[105,350]]}]}
            """), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096))
            .andExpect(jsonPath("$.messages[0].content.length()").value(2))
            .andRespond(withSuccess(completion("""
                {"labels":[{"text":"办公室","bbox":[200,200,280,230]}]}
                """), MediaType.APPLICATION_JSON));
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(RasterWallContoursTest.drawing(false), "png", bytes);
        var result = client.recognize(new MockMultipartFile("file", "plan.png", "image/png", bytes.toByteArray()), 1);
        assertEquals(1, result.path("contourRefinement").path("acceptedCount").asInt());
        assertEquals("INDEPENDENT_LABEL_DETECTION", result.path("contourRefinement").path("seedSource").asText());
        assertEquals("DETECTED", result.path("modelOutput").path("labelLocalization").path("status").asText());
        assertTrue(result.path("rooms").get(0).path("contourGrounded").asBoolean());
        assertEquals(240, result.path("rooms").get(0).path("labelPoint").path("x").asDouble());
        assertEquals(4, result.path("initialModelOutput").path("rooms").get(0).path("polygon").size());
        assertEquals(6, result.path("rooms").get(0).path("polygon").size());
        assertFalse(result.has("dimensionCalibration"));
        assertFalse(result.path("unitResolution").path("confirmed").asBoolean());
        assertEquals("px", result.path("units").asText());
        assertEquals(result.path("drawingBounds"), result.path("preview").path("bounds"));
        server.verify();
    }

    @Test
    void semanticOnlyModelOutputGetsItsContourFromWallTopology() throws Exception {
        properties.setRefineRoomContours(true);
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"labels":[{"text":"办公室甲","roomType":"EXECUTIVE_OFFICE","confidence":"high"}]}
            """), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withSuccess(completion("""
            {"labels":[{"text":"办公室甲","bbox":[200,200,280,230]}]}
            """), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognize(new MockMultipartFile("file", "plan.png", "image/png",
            png(RasterWallContoursTest.drawing(false))), 1);

        assertEquals(1, result.path("rooms").size());
        assertTrue(result.path("rooms").get(0).path("polygon").size() >= 4);
        assertTrue(result.path("rooms").get(0).path("contourGrounded").asBoolean());
        assertEquals("QWEN_LABELS_ONLY", result.path("contourRefinement").path("semanticBoundaryPolicy").asText());
        assertEquals("PNG_WALL_TOPOLOGY_V1", result.path("contourRefinement").path("method").asText());
        assertTrue(result.path("semanticModelOutput").path("rooms").get(0).path("semanticOnly").asBoolean());
        assertFalse(result.path("initialModelOutput").path("labels").isMissingNode());
        server.verify();
    }

    private static byte[] png(BufferedImage image) throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(image, "png", bytes);
        return bytes.toByteArray();
    }

    @Test
    void failedIndependentDetectionUsesPrimaryTextBoxWithoutClaimingIndependentGrounding() throws Exception {
        assertPrimaryTextFallback(true);
    }

    @Test
    void disablingSecondaryDetectionStillBuildsSemanticContours() throws Exception {
        assertPrimaryTextFallback(false);
    }

    private void assertPrimaryTextFallback(boolean secondaryEnabled) throws Exception {
        properties.setRefineRoomContours(secondaryEnabled);
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"labels":[{"text":"办公室甲","bbox":[200,200,280,230],"roomType":"EXECUTIVE_OFFICE","confidence":"high"}]}
            """), MediaType.APPLICATION_JSON));
        if (secondaryEnabled) server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));
        var result = client.recognize(new MockMultipartFile("file", "plan.png", "image/png",
            png(RasterWallContoursTest.drawing(false))), 1);
        assertEquals(1, result.path("rooms").size());
        assertEquals(1, result.path("unnamedRegions").size(), "无房名的另一个封闭空间仍可保留");
        var room = result.path("rooms").get(0);
        assertTrue(room.path("polygon").size() >= 6, "墙线生成 L 形，文字框不能代替房间");
        assertEquals("PRIMARY_SEMANTIC_LABEL", room.path("contourGroundingSource").asText());
        assertFalse(room.path("contourGrounded").asBoolean());
        assertEquals("low", room.path("confidence").asText());
        assertFalse(result.path("unitResolution").path("confirmed").asBoolean());
        assertFalse(result.path("initialModelOutput").path("labels").get(0).has("polygon"));
        if (secondaryEnabled) assertEquals("UNAVAILABLE", result.path("independentLabelLocalization").path("status").asText());
        assertEquals("STRUCTURAL_PIXEL_MASK", result.path("contourRefinement").path("wallMaskSource").asText());
        assertEquals("STRUCTURAL_WALL_MASK", result.path("contourRefinement").path("stages").get(0).asText());
        assertFalse(result.has("wallSegmentation"));
        assertFalse(result.path("qualityIssues").toString().contains("未配置墙体分割模型"));
        server.verify();
    }

    @Test
    void missingAllTextPositionsRetainsSemanticsAndDiscoversUnlabelledWallRegions() throws Exception {
        properties.setRefineRoomContours(true);
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"labels":[{"text":"办公室甲","roomType":"EXECUTIVE_OFFICE"}]}
            """), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));
        var result = client.recognize(new MockMultipartFile("file", "plan.png", "image/png",
            png(RasterWallContoursTest.drawing(false))), 1);
        assertEquals(0, result.path("rooms").size(), "没有位置证据不能给未命名区域强行套房名");
        assertEquals(2, result.path("unnamedRegions").size());
        assertEquals(1, result.path("unresolvedSpaces").size());
        for (var room : result.path("unnamedRegions")) {
            assertEquals("UNLABELLED_WALL_REGION", room.path("contourRecovery").asText());
            assertFalse(room.path("contourGrounded").asBoolean());
            assertEquals("low", room.path("confidence").asText());
        }
        server.verify();
    }

    @Test
    void semanticRealImageKeepsSixOfficesAndUsesPrimaryTextEvidenceForTheCentralOpenFloor() throws Exception {
        properties.setRefineRoomContours(true);
        JsonNode fixture; byte[] bytes;
        try (var json = getClass().getResourceAsStream("/floorplans/thin-partitions.json");
             var input = getClass().getResourceAsStream("/floorplans/thin-partitions.png")) {
            fixture = mapper.readTree(json); bytes = input.readAllBytes();
        }
        var primary = mapper.createObjectNode(); var labels = primary.putArray("labels");
        // Derived semantic-only contract fixture. Existing frozen OCR plus one visually annotated
        // central text box; this is not a new live model response or a boundary gold annotation.
        var used = new java.util.HashSet<Integer>();
        for (var room : fixture.path("initialModelOutput").path("rooms")) {
            if (!room.path("label").isTextual()) continue;
            var label = labels.addObject().put("text", room.path("label").asText())
                .put("roomType", room.path("roomType").asText()).put("confidence", "high");
            if (room.has("dimensionText")) label.set("dimensionText", room.path("dimensionText").deepCopy());
            var detected = fixture.path("labelLocalization").path("labels");
            for (int i = 0; i < detected.size(); i++) if (!used.contains(i)
                && room.path("label").asText().equals(detected.get(i).path("text").asText())) {
                label.set("bbox", detected.get(i).path("bbox").deepCopy()); used.add(i); break;
            }
            if ("OPEN_OFFICE".equals(room.path("roomType").asText())) label.set("bbox", mapper.readTree("[620,650,695,670]"));
        }
        var before = primary.deepCopy();
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion(primary.toString()), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withSuccess(completion(fixture.path("labelLocalization").toString()), MediaType.APPLICATION_JSON));
        var result = client.recognize(new MockMultipartFile("file", "7.png", "image/png", bytes), 1);
        int offices = 0, open = 0;
        for (var room : result.path("rooms")) {
            if ("主管室".equals(room.path("label").asText()) && room.path("contourGrounded").asBoolean()) offices++;
            if ("OPEN_OFFICE".equals(room.path("roomType").asText())) {
                open++;
                assertEquals("low", room.path("confidence").asText());
                assertFalse(room.path("contourGrounded").asBoolean());
                assertTrue(room.path("polygon").size() > 4, "保留凹角和柱角");
                var polygon = new java.awt.geom.Path2D.Double();
                var ring = room.path("polygon");
                polygon.moveTo(ring.get(0).get(0).asDouble(), ring.get(0).get(1).asDouble());
                for (var point : ring) polygon.lineTo(point.get(0).asDouble(), point.get(1).asDouble());
                polygon.closePath();
                assertTrue(polygon.contains(1100, 650)); assertTrue(polygon.contains(1500, 800));
                assertFalse(polygon.contains(550, 750)); assertFalse(polygon.contains(1000, 300));
            }
        }
        assertEquals(6, offices); assertEquals(1, open);
        assertEquals(before, result.path("initialModelOutput"));
        assertEquals(11, result.path("contourRefinement").path("acceptedCount").asInt());
        assertFalse(result.path("unitResolution").path("confirmed").asBoolean());
        server.verify();
    }

    @Test
    void frozenLiveSemanticResponseCannotPromoteAWomensToiletStallToTheWholeRoom() throws Exception {
        properties.setRefineRoomContours(true);
        JsonNode fixture; byte[] bytes;
        try (var json = getClass().getResourceAsStream("/floorplans/semantic-labels.json");
             var input = getClass().getResourceAsStream("/floorplans/thin-partitions.png")) {
            fixture = mapper.readTree(json); bytes = input.readAllBytes();
        }
        assertEquals(fixture.path("sourceImageSha256").asText(), VisionImagePreparer.sha256(bytes));
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion(fixture.path("initialModelOutput").toString()), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withSuccess(completion(fixture.path("labelLocalization").toString()), MediaType.APPLICATION_JSON));
        var result = client.recognize(new MockMultipartFile("file", "7.png", "image/png", bytes), 1);
        var women = java.util.stream.StreamSupport.stream(result.path("rooms").spliterator(), false)
            .filter(room -> "女卫".equals(room.path("label").asText())).findFirst().orElseThrow();
        var ring = women.path("polygon"); var polygon = new java.awt.geom.Path2D.Double();
        polygon.moveTo(ring.get(0).get(0).asDouble(), ring.get(0).get(1).asDouble());
        for (var point : ring) polygon.lineTo(point.get(0).asDouble(), point.get(1).asDouble());
        polygon.closePath();
        assertTrue(polygon.contains(550, 750), "隔间部分保留");
        assertTrue(polygon.contains(620, 750), "右侧通行部分不能截掉");
        assertFalse(polygon.contains(480, 750));
        assertEquals("mid", women.path("confidence").asText());
        assertEquals(11, result.path("contourRefinement").path("acceptedCount").asInt());
        assertEquals(1, result.path("modelOutput").path("openSpaceRecovery").path("recoveredCount").asInt());
        assertEquals(fixture.path("initialModelOutput"), result.path("initialModelOutput"));
        server.verify();
    }

    @Test
    void unavailableLabelDetectionRetainsInitialRecognitionAndReportsFallback() throws Exception {
        properties.setRefineRoomContours(true);
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("{\"rooms\":[]}"), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));
        var result = client.recognize(image(), 1);
        assertEquals("UNAVAILABLE", result.path("modelOutput").path("labelLocalization").path("status").asText());
        assertTrue(result.path("qualityIssues").toString().contains("房名独立定位未完成"));
        assertTrue(result.path("initialModelOutput").path("rooms").isArray());
        server.verify();
    }

    @Test
    void missingKeyFailsBeforeRequestInsteadOfReturningDemoRooms() throws Exception {
        properties.setApiKey("");
        sharedGateway.setApiKey("");
        BusinessException error = assertThrows(BusinessException.class, () -> client.recognize(image(), 1));
        assertTrue(error.getMessage().contains("DASHSCOPE_API_KEY"));
        server.verify();
    }

    @Test
    void unnamedRoomsAreKeptAndBadPolygonsAreRejected() throws Exception {
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"rooms":[
              {"label":null,"polygon":[[0,0],[500,0],[500,500],[0,500]]},
              {"label":"越界","polygon":[[0,0],[1500,0],[0,1000]]},
              {"label":"自交","polygon":[[0,0],[1000,1000],[0,1000],[1000,0]]}
            ]}
            """), MediaType.APPLICATION_JSON));
        JsonNode result = client.recognize(image(), 1);
        assertEquals(0, result.path("rooms").size());
        assertEquals(1, result.path("unnamedRegions").size());
        assertTrue(result.path("qualityIssues").toString().contains("INVALID_ROOM_POLYGON"));
        server.verify();
    }

    @Test
    void emptyDetectionStaysEmptyAndRetainsPreview() throws Exception {
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("{\"rooms\":[]}"), MediaType.APPLICATION_JSON));
        JsonNode result = client.recognize(image(), 1);
        assertEquals("PARTIAL", result.path("parseStatus").asText());
        assertEquals(0, result.path("rooms").size());
        assertEquals(0, result.path("unnamedRegions").size());
        assertTrue(result.path("preview").path("pngBase64").isTextual());
        server.verify();
    }

    @Test
    void refusesInvalidJsonAndTruncatedOutputs() throws Exception {
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("not-json"), MediaType.APPLICATION_JSON));
        assertThrows(BusinessException.class, () -> client.recognize(image(), 1));
        server.verify();
        server.reset();
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("{\"rooms\":[]}").replace("\"stop\"", "\"length\""), MediaType.APPLICATION_JSON));
        assertThrows(BusinessException.class, () -> client.recognize(image(), 1));
        server.verify();
    }

    @Test
    void authenticationErrorDoesNotExposeProviderBody() throws Exception {
        server.expect(anything()).andRespond(withStatus(HttpStatus.UNAUTHORIZED).body("sk-private-debug"));
        BusinessException error = assertThrows(BusinessException.class, () -> client.recognize(image(), 1));
        assertTrue(error.getMessage().contains("密钥"));
        assertFalse(error.getMessage().contains("sk-private-debug"));
        server.verify();
    }

    @Test
    void customServiceStillReceivesMultipartFileAndPageNumber() throws Exception {
        properties.setUrl("https://example.test/recognize");
        properties.setApiKey(null);
        VisionRecognitionClient external = new VisionRecognitionClient(restTemplate, properties, mapper, client);
        server.expect(requestTo(properties.getUrl()))
            .andExpect(header(HttpHeaders.CONTENT_TYPE, org.hamcrest.Matchers.startsWith("multipart/form-data")))
            .andExpect(content().string(org.hamcrest.Matchers.containsString("name=\"pageNumber\"")))
            .andRespond(withSuccess("{\"rooms\":[]}", MediaType.APPLICATION_JSON));
        assertTrue(external.recognize(image(), 1).path("rooms").isArray());
        server.verify();
    }

    @Test
    void independentDimensionsComputeScaleWithoutRoomsOrAutoConfirmation() throws Exception {
        var prepared = new VisionImagePreparer(properties).prepare(image(), 1);
        server.expect(anything()).andExpect(content().string(org.hamcrest.Matchers.containsString("dimensionReferences")))
            .andRespond(withSuccess(completion("""
                {"dimensionReferences":[
                  {"text":"2000mm","confidence":"high","start":[0,0],"end":[1000,0]},
                  {"text":"1000mm","confidence":"high","start":[0,0],"end":[0,1000]}]}
                """), MediaType.APPLICATION_JSON));
        JsonNode result = client.recognizeDimensions(prepared);
        assertEquals("READY", result.path("dimensionCalibration").path("status").asText());
        assertEquals(10, result.path("dimensionCalibration").path("mmPerPixel").asDouble());
        assertFalse(result.has("rooms"));
        assertTrue(result.path("dimensionCalibration").path("confirmationId").isNull());
        server.verify();
    }

    @Test
    void dimensionOnlyUsesCachedStandardImageAndRequiresDimensionOutput() throws Exception {
        var image = new VisionImagePreparer(properties).prepare(image(), 1);
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("qwen4-max"))
            .andExpect(jsonPath("$.max_tokens").value(8192))
            .andRespond(withSuccess(completion("{\"dimensionReferences\":[]}"), MediaType.APPLICATION_JSON));
        JsonNode result = client.recognizeDimensions(image, "qwen4-max");
        assertEquals("dashscope", result.path("recognitionGateway").asText());
        assertEquals("NO_DIMENSIONS", result.path("dimensionCalibration").path("status").asText());
        assertFalse(result.has("rooms"));
        server.verify(); server.reset();
        server.expect(jsonPath("$.max_tokens").value(8192)).andRespond(withSuccess(completion("{\"rooms\":[]}"), MediaType.APPLICATION_JSON));
        assertThrows(BusinessException.class, () -> client.recognizeDimensions(image));
        server.verify();
    }

    @Test
    void locatedLineEndpointsOverrideModelCoordinatesAndUnknownIdsCannotContribute() throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        ImageIO.write(DimensionLineLocatorTest.drawing(), "png", bytes);
        var prepared = new VisionImagePreparer(properties).prepare(new MockMultipartFile("file", "plan.png", "image/png", bytes.toByteArray()), 1);
        server.expect(anything()).andExpect(content().string(org.hamcrest.Matchers.containsString("LINE-1")))
            .andRespond(withSuccess(completion("""
                {"dimensionReferences":[
                  {"lineId":"LINE-1","text":"8400mm","confidence":"high","start":[0,0],"end":[1,1]},
                  {"lineId":"LINE-2","text":"4400mm","confidence":"high"},
                  {"lineId":"LINE-999","text":"99999mm","confidence":"high"}]}
                """), MediaType.APPLICATION_JSON));
        JsonNode result = client.recognizeDimensions(prepared);
        assertEquals("READY", result.path("dimensionCalibration").path("status").asText());
        assertEquals(10, result.path("dimensionCalibration").path("mmPerPixel").asDouble(), 0.05);
        assertEquals("REJECTED", result.path("dimensionCalibration").path("references").get(2).path("status").asText());
        assertEquals("MARGIN_STROKE", result.path("dimensionModelOutput").path("dimensionReferences").get(0).path("endpointSource").asText());
        server.verify();
    }

    @Test
    void cropEndpointsMapBackToStandardImageAndUnknownRegionsAreRejected() throws Exception {
        var prepared = new VisionImagePreparer(properties).prepare(image(), 1);
        server.expect(jsonPath("$.max_tokens").value(8192)).andRespond(withSuccess(completion("""
            {"dimensionReferences":[
              {"region":"BOTTOM","text":"2000mm","confidence":"high","start":[0,0],"end":[1000,0]},
              {"region":"LEFT","text":"1000mm","confidence":"high","start":[0,0],"end":[0,1000]},
              {"region":"INVALID","text":"9999mm","confidence":"high","start":[0,0],"end":[1000,1000]}]}
            """), MediaType.APPLICATION_JSON));
        JsonNode report = client.recognizeDimensions(prepared).path("dimensionCalibration");
        assertEquals("READY", report.path("status").asText());
        assertEquals(82, report.path("references").get(0).path("start").get(1).asDouble());
        assertEquals(10, report.path("mmPerPixel").asDouble());
        assertEquals("REJECTED", report.path("references").get(2).path("status").asText());
        server.verify();
    }

    @Test
    void renderAuditUsesDeterministicJsonAndAllReferenceImages() throws Exception {
        server.expect(requestTo(properties.getBaseUrl()+"/chat/completions"))
            .andExpect(jsonPath("$.temperature").value(0)).andExpect(jsonPath("$.max_tokens").value(4096))
            .andExpect(jsonPath("$.messages[0].content[0].text").value("核对商品"))
            .andExpect(jsonPath("$.messages[0].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/png;base64,")))
            .andExpect(jsonPath("$.messages[0].content[2].image_url.url").exists())
            .andRespond(withSuccess(completion("{\"status\":\"PASS\"}"),MediaType.APPLICATION_JSON));
        var result=client.auditRender("核对商品",List.of(image().getBytes(),image().getBytes()));
        assertEquals("PASS",result.path("status").asText());assertEquals("test-request",result.path("providerRequestId").asText());
        assertEquals("dashscope.aliyuncs.com", result.at("/route/gatewayHost").asText());
        assertEquals("qwen3-vl-max", result.at("/route/requestedModel").asText());
        server.verify();
    }

    @Test
    void productUnderstandingUsesStructuredVisionRequestAndSeparateImages() throws Exception {
        server.expect(requestTo(properties.getBaseUrl()+"/chat/completions"))
            .andExpect(jsonPath("$.temperature").value(0)).andExpect(jsonPath("$.max_tokens").value(6000))
            .andExpect(jsonPath("$.enable_thinking").value(false)).andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath("$.messages[0].content[0].text").value("理解商品"))
            .andExpect(jsonPath("$.messages[0].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/png;base64,")))
            .andExpect(jsonPath("$.messages[0].content[2].image_url.url").exists())
            .andRespond(withSuccess(completion("{\"productId\":\"SKU1\"}"),MediaType.APPLICATION_JSON));
        var result=client.understandProduct("理解商品",List.of(image().getBytes(),image().getBytes()));
        assertEquals("SKU1",result.path("productId").asText());assertEquals("test-request",result.path("providerRequestId").asText());server.verify();
    }
    @Test
    void productUnderstandingSeparatesSystemRoleFromDynamicUserTask() throws Exception {
        server.expect(requestTo(properties.getBaseUrl()+"/chat/completions"))
            .andExpect(jsonPath("$.messages[0].role").value("system"))
            .andExpect(jsonPath("$.messages[0].content").value("固定商品审核职责"))
            .andExpect(jsonPath("$.messages[1].role").value("user"))
            .andExpect(jsonPath("$.messages[1].content[0].text").value("动态商品记录"))
            .andExpect(jsonPath("$.messages[1].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/png;base64,")))
            .andRespond(withSuccess(completion("{\"productId\":\"SKU1\"}"),MediaType.APPLICATION_JSON));
        var result=client.understandProduct("固定商品审核职责","动态商品记录",List.of(image().getBytes()));
        assertEquals("SKU1",result.path("productId").asText());server.verify();
    }

    @Test
    void nullModelOutputFailsAsBusinessError() throws Exception {
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("null"), MediaType.APPLICATION_JSON));
        assertThrows(BusinessException.class, () -> client.recognize(image(), 1));
        server.verify();
    }

    @Test
    void passageLabelsAreExcludedWithoutRemovingLobbiesOrFunctionalRooms() throws Exception {
        properties.setRefineRoomContours(true);
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"rooms":[
              {"label":"过道","polygon":[[0,0],[100,0],[100,100],[0,100]]},
              {"label":"干区过道","polygon":[[100,0],[200,0],[200,100],[100,100]]},
              {"label":"走廊","polygon":[[200,0],[300,0],[300,100],[200,100]]},
              {"label":"门厅","polygon":[[300,0],[400,0],[400,100],[300,100]]},
              {"label":"办公室","roomType":"OPEN_OFFICE","polygon":[[400,0],[500,0],[500,100],[400,500]]}
            ]}
            """), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withSuccess(completion("""
            {"labels":[
              {"text":"过道","bbox":[10,10,50,20]},
              {"text":"干区过道","bbox":[110,10,150,20]},
              {"text":"走廊","bbox":[210,10,250,20]},
              {"text":"门厅","bbox":[310,10,350,20]},
              {"text":"办公室","bbox":[410,10,450,20]}
            ]}
            """), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognize(image(), 1);

        assertEquals(List.of("门厅", "办公室"), result.path("rooms").findValuesAsText("label"));
        assertEquals(List.of("门厅", "办公室"), result.path("independentLabelLocalization").path("labels").findValuesAsText("text"));
        server.verify();
    }

    @Test
    void stairsAndElevatorsAreExcludedFromPrimaryAndIndependentResults() throws Exception {
        properties.setRefineRoomContours(true);
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"rooms":[
              {"label":"楼梯间","polygon":[[0,0],[100,0],[100,100],[0,100]]},
              {"label":"1电梯","polygon":[[100,0],[200,0],[200,100],[100,100]]},
              {"label":"电梯厅","polygon":[[200,0],[300,0],[300,100],[200,100]]},
              {"label":"强电","polygon":[[300,0],[400,0],[400,100],[300,100]]},
              {"label":"断风井","polygon":[[400,0],[500,0],[500,100],[400,100]]},
              {"label":"办公室","roomType":"OPEN_OFFICE","polygon":[[500,0],[600,0],[600,100],[500,100]]}
            ]}
            """), MediaType.APPLICATION_JSON));
        server.expect(jsonPath("$.max_tokens").value(4096)).andRespond(withSuccess(completion("""
            {"labels":[
              {"text":"楼梯间","bbox":[10,10,50,20]},
              {"text":"1电梯","bbox":[110,10,150,20]},
              {"text":"电梯厅","bbox":[210,10,250,20]},
              {"text":"强电","bbox":[260,10,300,20]},
              {"text":"断风井","bbox":[310,10,350,20]},
              {"text":"办公室","bbox":[510,10,550,20]}
            ]}
            """), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognize(image(), 1);

        assertEquals(List.of("办公室"), result.path("rooms").findValuesAsText("label"));
        assertEquals(List.of("办公室"), result.path("independentLabelLocalization").path("labels").findValuesAsText("text"));
        assertEquals(0, result.path("unresolvedSpaces").size());
        server.verify();
    }

    @Test
    void gptUsesStandardTokenBudgetWithoutQwenThinkingParameter() throws Exception {
        properties.setDrawingModel("gpt-6.2-astra");
        server.expect(requestTo(GATEWAY_BASE + "/v1/chat/completions"))
            .andExpect(jsonPath("$.model").value("gpt-6.2-astra"))
            .andExpect(jsonPath("$.max_tokens").value(12288))
            .andExpect(jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(completion("{\"rooms\":[],\"warnings\":[]}"), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognize(image(), 1);

        assertTrue(result.path("rooms").isArray());
        server.verify();
    }

    @Test
    void labelsOnlyResponsesAlsoExcludeCompanyBackdropText() throws Exception {
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"labels":[
              {"text":"公司背景墙","bbox":[0,0,100,20]},
              {"text":"接待区","bbox":[200,200,300,230]}
            ]}
            """), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognize(image(), 1);

        assertEquals(List.of("接待区"), result.path("semanticModelOutput").path("rooms").findValuesAsText("label"));
        assertEquals(1, result.path("semanticModelOutput").path("excludedNonSpatialLabels").size());
        server.verify();
    }

    @Test
    void companyBackdropAndDisplayObjectsAreExcludedWithoutRemovingRealSpaces() throws Exception {
        server.expect(jsonPath("$.max_tokens").value(12288)).andRespond(withSuccess(completion("""
            {"rooms":[
              {"label":"公司背景墙","polygon":[[0,0],[100,0],[100,100],[0,100]]},
              {"label":"企业文化墙","polygon":[[100,0],[200,0],[200,100],[100,100]]},
              {"label":"产品展示柜","polygon":[[200,0],[300,0],[300,100],[200,100]]},
              {"label":"接待区","polygon":[[300,0],[400,0],[400,100],[300,100]]},
              {"label":"展厅","polygon":[[400,0],[500,0],[500,100],[400,100]]}
            ]}
            """), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognize(image(), 1);

        assertEquals(List.of("接待区", "展厅"), result.path("rooms").findValuesAsText("label"));
        assertEquals(3, result.path("semanticModelOutput").path("excludedNonSpatialLabels").size());
        server.verify();
    }

    @Test
    void spaceRequestOmitsDimensionPromptAndAllDimensionImages() throws Exception {
        properties.setDrawingModel(FloorPlanVisionClient.GPT_ASTRA);
        server.expect(requestTo(GATEWAY_BASE + "/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[0].content.length()").value(2))
            .andExpect(jsonPath("$.messages[0].content[0].text").value(not(containsString("dimensionReferences"))))
            .andExpect(jsonPath("$.messages[0].content[0].text").value(not(containsString("dimensionText"))))
            .andExpect(jsonPath("$.messages[0].content[0].text").value(not(containsString("尺寸证据读取器"))))
            .andRespond(withSuccess(completion("{\"rooms\":[],\"warnings\":[]}"), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognize(image(), 1);

        assertTrue(result.path("rooms").isArray());
        assertFalse(result.has("dimensionCalibration"), "空间主请求不再内联生成尺寸报告");
        server.verify();
    }

    private String completion(String output) throws Exception {
        var response = mapper.createObjectNode().put("id", "test-request");
        response.putArray("choices").addObject().put("finish_reason", "stop")
            .putObject("message").put("role", "assistant").put("content", output);
        return response.toString();
    }

    private MockMultipartFile image() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(200, 100, BufferedImage.TYPE_INT_RGB), "png", out);
        return new MockMultipartFile("file", "plan.png", "image/png", out.toByteArray());
    }
}
