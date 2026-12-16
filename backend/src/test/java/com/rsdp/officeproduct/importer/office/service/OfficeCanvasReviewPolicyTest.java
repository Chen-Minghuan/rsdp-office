package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class OfficeCanvasReviewPolicyTest {
    private final ObjectMapper json = new ObjectMapper();

    private Map<String, Object> room(String id, boolean confirmed, String unit, List<List<Integer>> polygon) {
        return Map.of("id", id, "kind", "zone", "confirmed", confirmed, "reviewUnit", unit, "polygon", polygon);
    }
    private List<List<Integer>> rect(int x, int y, int width, int depth) {
        return List.of(List.of(x, y), List.of(x + width, y), List.of(x + width, y + depth), List.of(x, y + depth));
    }
    private JsonNode objects(Map<String, Object>... rooms) { return json.valueToTree(List.of(rooms)); }

    @Test void allowsUnreviewedRoomsSharingAnEdge() {
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(room("A", false, "mm", rect(0, 0, 6000, 4000)), room("B", false, "mm", rect(6000, 0, 3000, 4000))), "A"));
    }
    @Test void blocksUnknownUnitsAndUnknownSelectedRoom() {
        assertThrows(BusinessException.class, () -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(room("A", true, "source", rect(0, 0, 6000, 4000))), "A"));
        assertThrows(BusinessException.class, () -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(room("A", true, "mm", rect(0, 0, 6000, 4000))), "MISSING"));
    }
    @Test void rejectsSelfIntersectionEvenIfClientMarksConfirmed() {
        assertThrows(BusinessException.class, () -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(room("A", true, "mm", List.of(List.of(0, 0), List.of(6000, 4000), List.of(0, 4000), List.of(6000, 0)))), "A"));
    }
    @Test void overlapAndMissingReviewFlagsAreAdvisoryOnly() {
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(
            room("A", false, "mm", rect(0, 0, 6000, 4000)), room("B", false, "mm", rect(5000, 0, 3000, 4000))), "A"));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(Map.of(
            "id", "A", "kind", "zone", "reviewUnit", "mm", "polygon", rect(0, 0, 6000, 4000))), "A"));
    }
    @Test void rejectsDuplicateIdsAndMissingOrDegenerateGeometry() {
        assertThrows(BusinessException.class, () -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(
            room("A", false, "mm", rect(0, 0, 6000, 4000)), room("A", false, "mm", rect(7000, 0, 3000, 4000))), "A"));
        assertThrows(BusinessException.class, () -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(room("A", false, "mm", List.of())), "A"));
        assertThrows(BusinessException.class, () -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(room("A", false, "mm", rect(0, 0, 0, 4000))), "A"));
    }
    @Test void retainsConcaveFootprintAndAllowsRoomInItsNotch() {
        var concave = List.of(List.of(0, 0), List.of(6000, 0), List.of(6000, 2000), List.of(2000, 2000), List.of(2000, 6000), List.of(0, 6000));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireLayoutReady(objects(room("A", true, "mm", concave), room("B", true, "mm", rect(2000, 2000, 4000, 4000))), "A"));
    }

    @Test void requireSpacesReviewConfirmedAllowsLegacyConfirmedAndOverlappingZones() {
        var z1 = new java.util.HashMap<String, Object>(room("Z1", true, "mm", rect(0, 0, 4000, 3000)));
        z1.put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var z2 = new java.util.HashMap<String, Object>(room("Z2", true, "mm", rect(2000, 2000, 4000, 3000)));
        z2.put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireSpacesReviewConfirmed(objects(z1, z2)));
    }

    @Test void requireSpacesReviewConfirmedAllowsTinyOverlapWithinTolerance() {
        // 与上例相同，但重叠带仅 10mm × 3000mm = 30,000 mm²（占 Z1 面积 12M mm² 的 0.25% < 1% 容差）→ 放行。
        var z1 = new java.util.HashMap<String, Object>(room("Z1", true, "mm", rect(0, 0, 4000, 3000)));
        z1.put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var z2 = new java.util.HashMap<String, Object>(room("Z2", true, "mm", rect(3990, 0, 4000, 3000)));
        z2.put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireSpacesReviewConfirmed(objects(z1, z2)));
    }

    @Test void requireZoneNoOverlapWithOthersIgnoresUncalibratedZones() {
        var mmZone = room("Z1", false, "mm", rect(0, 0, 2500, 3230));
        var uncalibratedZone = room("Z2", false, "source", rect(0, 0, 2500, 3230));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireZoneNoOverlapWithOthers(
            json.valueToTree(mmZone), objects(mmZone, uncalibratedZone)));
    }

    @Test void requireZoneNoOverlapWithOthersAllowsExactOnePercentBoundary() {
        // 两个 2500 × 3230 mm 房间重叠 25 mm，重叠面积 80,750 mm² 恰好等于 1% 容差阈值。
        var z1 = room("Z1", false, "mm", rect(0, 0, 2500, 3230));
        var z2 = room("Z2", false, "mm", rect(2475, 0, 2500, 3230));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireZoneNoOverlapWithOthers(
            json.valueToTree(z1), objects(z1, z2)));
    }

    @Test void reviewAllowsExactOnePercentBoundaryFarFromDrawingOrigin() {
        var z1 = room("Z1", false, "mm", rect(400_000_000, 500_000_000, 2500, 3001));
        var z2 = room("Z2", false, "mm", rect(400_002_475, 500_000_000, 2500, 3001));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireZoneValid(json.valueToTree(z1)));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireZoneNoOverlapWithOthers(
            json.valueToTree(z1), objects(z1, z2)));
    }

    @Test void requireZoneNoOverlapWithOthersRejectsJustOverOnePercentBoundary() {
        // 两个 2500 × 3230 mm 房间重叠 26 mm，重叠面积 83,980 mm² > 80,750 mm² → 拒绝。
        var z1 = room("Z1", false, "mm", rect(0, 0, 2500, 3230));
        var z2 = room("Z2", false, "mm", rect(2474, 0, 2500, 3230));
        BusinessException error = assertThrows(BusinessException.class,
            () -> OfficeCanvasReviewPolicy.requireZoneNoOverlapWithOthers(
                json.valueToTree(z1), objects(z1, z2)));
        assertTrue(error.getMessage().contains("边界重叠"), error.getMessage());
    }

    @Test void requireZoneLayoutReadyAndConfirmedAllowTargetWhenOtherRoomsUncalibrated() {
        var z1 = new java.util.HashMap<String, Object>(room("Z1", true, "mm", rect(0, 0, 4000, 3000)));
        z1.put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var z2 = room("Z2", false, "source", rect(5000, 0, 3000, 3000));
        var payload = objects(z1, z2);
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireZoneLayoutReady(payload, "Z1"));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(payload, "Z1"));
    }

    @Test void requireZoneReviewConfirmedRejectsUnconfirmedAndAllowsOverlappingTarget() {
        var z1Unconfirmed = room("Z1", false, "mm", rect(0, 0, 4000, 3000));
        var z2 = room("Z2", false, "mm", rect(6000, 0, 3000, 3000));
        assertThrows(BusinessException.class,
            () -> OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(objects(z1Unconfirmed, z2), "Z1"));

        var z1Confirmed = new java.util.HashMap<String, Object>(room("Z1", true, "mm", rect(0, 0, 4000, 3000)));
        z1Confirmed.put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var z2Overlapping = room("Z2", false, "mm", rect(2000, 1000, 4000, 3000));
        assertDoesNotThrow(() -> OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(objects(z1Confirmed, z2Overlapping), "Z1"));
    }
}
