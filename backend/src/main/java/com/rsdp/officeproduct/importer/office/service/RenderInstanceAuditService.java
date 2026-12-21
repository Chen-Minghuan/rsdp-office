package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.awt.geom.Point2D;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Observe the finished image first, then compare observations against the saved room. */
@Service
@RequiredArgsConstructor
public class RenderInstanceAuditService {
    private static final double MATCH_DISTANCE = 115;
    private final QwenVisionClient vision;

    public ObjectNode audit(byte[] image, JsonNode scene, boolean fixed) {
        String prompt = """
            对这唯一一张实际成品图做家具结构盘点。只使用可见像素，没有目标数量、外部参考或编号。
            按各排从左到右逐个枚举工位。每张完整办公桌必须能看到独立且足够宽的工作桌面，以及属于该桌的可辨认支撑腿、支撑侧板或与桌面相连的支撑柜。柜子顶板或仅宽于柜子几厘米的板不是工作桌面。只有柜体或很短的残余桌板记为 DESK / PARTIAL（如果明显是某排工位的残件）或 STORAGE。相邻工位疑似共用一块桌板、缺少真实分缝或缺独立支撑，记为 DESK / MERGED；不要凭桌上摆件、键盘、抽屉数量推算工位数，不要在同一桌面生成重复实例。若关键结构被遮挡而无法判断，使用 OCCLUDED。
            也观察其它可识别家具，盆栽、地毯、桌面摆件、墙饰和垃圾桶不属于家具。普通边几或茶几为 TABLE，不是办公桌。沙发、椅子和柜子也需有完整主体才为 COMPLETE。
            每个实例给出成图的包围盒 bbox=[左,上,右,下]，办公桌 anchor 为它自己桌面的中心（残件用可见部件中心），其他家具 anchor 为完整部件框中心。坐标按左上角原点归一化到0–1000。reason 用简体中文短句描述画面方位和实际可见的桌面、分缝及支撑证据。
            只返回 JSON：{"observations":[{"kind":"DESK|TABLE|CHAIR|SOFA|STORAGE|OTHER","state":"COMPLETE|PARTIAL|MERGED|OCCLUDED","bbox":[0,0,1,1],"anchor":[0,0],"reason":""}]}。
            """;
        return normalize(vision.auditRender(prompt, List.of(image)), scene, fixed);
    }

    ObjectNode normalize(JsonNode raw, JsonNode scene, boolean fixed) {
        if (raw == null || !raw.path("observations").isArray() || raw.path("observations").size() > 125) {
            throw new BusinessException("逐件审核响应格式无效");
        }
        var bindings = RenderFurnitureBindings.from(scene);
        ObjectNode result = JsonNodeFactory.instance.objectNode().put("version", "instance-structure-v1")
            .put("expected", bindings.items().size());
        var observed = new ArrayList<Observation>();
        var evidence = result.putArray("observations");
        boolean uncertain = false;
        for (JsonNode item : raw.path("observations")) {
            Observation detection = Observation.parse(item);
            if (detection == null || observed.stream().anyMatch(prior -> prior.overlap(detection) > .65)) { uncertain = true; continue; }
            observed.add(detection);
            var saved=evidence.addObject().put("detectionId",observed.size()).put("kind",detection.kind())
                .put("state",detection.state()).put("reason",detection.reason());
            saved.putArray("bbox").add(detection.left()).add(detection.top()).add(detection.right()).add(detection.bottom());
        }
        int expectedDesks = (int) bindings.items().stream().filter(item -> "DESK".equals(kind(item.type()))).count();
        int completeDesks = (int) observed.stream().filter(item -> "DESK".equals(item.kind()) && "COMPLETE".equals(item.state())).count();
        int occludedDesks = (int) observed.stream().filter(item -> "DESK".equals(item.kind()) && "OCCLUDED".equals(item.state())).count();
        boolean brokenDesk = observed.stream().anyMatch(item -> "DESK".equals(item.kind()) && item.broken());
        result.put("expectedDesks",expectedDesks).put("completeDesks",completeDesks);
        boolean failed = completeDesks>expectedDesks || expectedDesks>0 && (brokenDesk || completeDesks+occludedDesks<expectedDesks&&!uncertain);
        uncertain |= completeDesks<expectedDesks;
        if (fixed) {
            var matched = match(scene, bindings, observed, result);
            failed |= matched.contains("FAIL");
            uncertain |= matched.contains("UNCERTAIN");
        } else {
            // A free camera supports a completeness count but cannot locate a missing instance precisely.
            uncertain |= observed.stream().filter(item -> "COMPLETE".equals(item.state())).count()!=bindings.items().size();
        }
        result.put("status",failed?"FAIL":uncertain?"UNCERTAIN":"PASS");
        if (failed && expectedDesks != completeDesks) result.put("reason","完整办公桌应有 " + expectedDesks + " 张，成图辨认出 " + completeDesks + " 张");
        return result;
    }

    private Set<String> match(JsonNode scene, RenderFurnitureBindings.Prepared bindings, List<Observation> observed, ObjectNode result) {
        JsonNode frame = scene.at("/renderProductReferences/spatialControl/frames/guide");
        if (!frame.path("scale").isNumber() || !frame.path("flipX").asBoolean()) return Set.of("UNCERTAIN");
        var spatial = RenderSpatialControl.prepare(scene, bindings, new RenderSpatialControl.Frame(frame.path("scale").asDouble(),
            frame.path("tx").asDouble(),frame.path("ty").asDouble(),true));
        var items = result.putArray("items");
        var statuses = new HashSet<String>();
        double[][] costs = new double[spatial.furniture().size()][observed.size()];
        for (int i=0;i<costs.length;i++) {
            var furniture=spatial.furniture().get(i);
            String expectedKind=kind(furniture.type());
            var p=spatial.guideFrame().normalized(RenderSpatialControl.project(new Point2D.Double(furniture.centerXmm(),furniture.centerYmm()),
                furniture.heightMm()*(Set.of("DESK","TABLE").contains(expectedKind)?1:.55),spatial.tilt()));
            for(int j=0;j<observed.size();j++) {
                var o=observed.get(j);
                double distance=Math.hypot(o.x()-p.x(),o.y()-p.y());
                costs[i][j]=expectedKind.equals(o.kind())&&distance<=MATCH_DISTANCE?distance:1000;
            }
        }
        int[] assignment=RenderGeometryMetrics.assign(costs);
        for(int i=0;i<assignment.length;i++) {
            var f=spatial.furniture().get(i);
            int j=assignment[i];
            var item=items.addObject().put("referenceId",f.referenceId());
            String status="UNCERTAIN",reason="对应位置未找到可辨认的独立家具";
            if(j>=0&&costs[i][j]<1000) {
                var detection=observed.get(j);
                status=detection.broken()?"FAIL":"COMPLETE".equals(detection.state())?"PASS":"UNCERTAIN";
                reason=detection.reason();item.put("detectionId",j+1);
            }
            item.put("status",status).put("reason",reason);statuses.add(status);
        }
        return statuses;
    }

    private static String kind(String name) {
        if (name.contains("椅") || name.contains("凳")) return "CHAIR";
        if (name.contains("沙发")) return "SOFA";
        if (name.contains("会议桌")||name.contains("茶几")||name.contains("餐桌")) return "TABLE";
        if (name.contains("桌")||name.contains("工位")||name.contains("主管台")||name.contains("班台")) return "DESK";
        return name.contains("柜") ? "STORAGE" : "OTHER";
    }

    public ObjectNode unavailable() {
        return JsonNodeFactory.instance.objectNode().put("status","UNAVAILABLE").put("reason","逐件审核暂不可用，请人工核对");
    }

    private record Observation(String kind,String state,int left,int top,int right,int bottom,int x,int y,String reason) {
        static Observation parse(JsonNode item) {
            String kind=item.path("kind").asText(),state=item.path("state").asText();
            if(!Set.of("DESK","TABLE","CHAIR","SOFA","STORAGE","OTHER").contains(kind)
                ||!Set.of("COMPLETE","PARTIAL","MERGED","OCCLUDED").contains(state))return null;
            JsonNode box=item.path("bbox"),anchor=item.path("anchor");
            if(!valid(box,4)||!valid(anchor,2))return null;
            int l=box.get(0).asInt(),t=box.get(1).asInt(),r=box.get(2).asInt(),b=box.get(3).asInt();
            int x=anchor.get(0).asInt(),y=anchor.get(1).asInt();
            if(l>=r||t>=b||x<l||x>r||y<t||y>b)return null;
            String reason=item.path("reason").asText().replaceAll("[\\p{Cntrl}]"," ").trim();
            return new Observation(kind,state,l,t,r,b,x,y,reason.substring(0,Math.min(280,reason.length())));
        }
        private static boolean valid(JsonNode points,int length) {
            if(!points.isArray()||points.size()!=length)return false;
            for(JsonNode p:points)if(!p.isInt()||p.asInt()<0||p.asInt()>1000)return false;
            return true;
        }
        boolean broken() {return "PARTIAL".equals(state)||"MERGED".equals(state);}
        double overlap(Observation other) {
            int overlap=Math.max(0,Math.min(right,other.right)-Math.max(left,other.left))*Math.max(0,Math.min(bottom,other.bottom)-Math.max(top,other.top));
            return overlap/(double)((right-left)*(bottom-top)+(other.right-other.left)*(other.bottom-other.top)-overlap);
        }
    }
}
