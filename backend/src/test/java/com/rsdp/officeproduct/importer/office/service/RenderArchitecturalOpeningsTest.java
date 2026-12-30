package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.geom.Point2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.*;

class RenderArchitecturalOpeningsTest {
    private final ObjectMapper json=new ObjectMapper();
    private ObjectNode scene() {
        ObjectNode scene=json.createObjectNode();ObjectNode zone=scene.putObject("zone");
        zone.put("id","ROOM").put("reviewUnit","mm");zone.putArray("polygon").addArray().add(0).add(0);
        zone.withArray("polygon").addArray().add(6000).add(0);zone.withArray("polygon").addArray().add(6000).add(4000);zone.withArray("polygon").addArray().add(0).add(4000);
        zone.putArray("obstacles");scene.putArray("furniture");return scene;
    }
    private void point(ArrayNode ring,double x,double y) { ring.addArray().add(x).add(-y); }
    private void window(ObjectNode scene) {
        window(scene,4000);
    }
    private void window(ObjectNode scene,double y) {
        ObjectNode obstacle=scene.withArray("/zone/obstacles").addObject().put("obstacleId","W1").put("kind","WINDOW");
        ArrayNode ring=obstacle.putObject("geometry").putArray("outer");
        point(ring,1000,y-.5);point(ring,3000,y-.5);point(ring,3000,y+.5);point(ring,1000,y+.5);
    }
    private void doorOpening(ObjectNode scene) {
        ObjectNode obstacle=scene.withArray("/zone/obstacles").addObject().put("obstacleId","OPENING-1").put("kind","DOOR_OPENING");
        ArrayNode ring=obstacle.putObject("geometry").putArray("outer");
        point(ring,1500,-0.5);point(ring,2700,-0.5);point(ring,2700,0.5);point(ring,1500,0.5);
    }
    private void door(ObjectNode scene,double hingeX,double hingeY) {
        ObjectNode obstacle=scene.withArray("/zone/obstacles").addObject().put("obstacleId","D1").put("kind","DOOR_CLEARANCE");
        ArrayNode ring=obstacle.putObject("geometry").putArray("outer");point(ring,hingeX,hingeY);
        for(int i=0;i<=16;i++) { double angle=i*Math.PI/32;point(ring,hingeX+1000*Math.cos(angle),hingeY+1000*Math.sin(angle)); }
    }
    @Test void projectsMarkedWindowsAndDoorsOntoTheSameWallsAsWhiteModel() throws Exception {
        var scene=scene();window(scene);door(scene,0,1000);
        var result=RenderArchitecturalOpenings.from(scene);
        assertEquals(2,result.manifest().size());assertTrue(result.known());assertEquals(0,result.unresolved().size());
        assertEquals("WINDOW",result.manifest().get(0).path("kind").asText());assertEquals(2,result.manifest().get(0).path("wallIndex").asInt());
        assertEquals(2000,result.manifest().get(0).path("widthMm").asInt());assertEquals(900,result.manifest().get(0).path("bottomMm").asInt());
        assertEquals("DOOR_CLEARANCE",result.manifest().get(1).path("kind").asText());assertEquals(3,result.manifest().get(1).path("wallIndex").asInt());
        assertEquals("ESTIMATED",result.manifest().get(1).path("heightSource").asText());
        var facts=RenderLayoutContext.measure(scene);assertTrue(facts.path("openingsKnown").asBoolean());assertEquals(2,facts.path("openings").size());
        String description = RenderLayoutContext.describeArchitecture(facts, "图1");
        assertTrue(description.contains("必须保留在同一墙面"));assertFalse(description.contains("没有可靠依据的门窗"));
        assertFalse(description.contains("实体墙") || description.contains("剖视"));
        byte[] without=RenderSceneGuide.png(this.scene(),"ISOMETRIC"),with=RenderSceneGuide.png(scene,"ISOMETRIC");assertFalse(Arrays.equals(without,with));
        String example=System.getProperty("rsdp.render.openingsExample");if(example!=null) java.nio.file.Files.write(java.nio.file.Path.of(example),with);
    }
    @Test void projectsDoorOpeningWithoutInventingDoorLeaf() {
        var scene=scene();doorOpening(scene);var result=RenderArchitecturalOpenings.from(scene);
        assertTrue(result.known());assertEquals(1,result.manifest().size());assertEquals(0,result.unresolved().size());
        assertEquals("DOOR_OPENING",result.manifest().get(0).path("kind").asText());
        assertEquals(1200,result.manifest().get(0).path("widthMm").asInt());
        assertEquals(0,result.manifest().get(0).path("bottomMm").asInt());
        assertEquals(2100,result.manifest().get(0).path("topMm").asInt());
        var facts=RenderLayoutContext.measure(scene);assertTrue(facts.path("openingsKnown").asBoolean());assertEquals(1,facts.path("openings").size());
    }
    @Test void projectsSlidingDoorOpeningOntoHostWall() {
        var scene=scene();
        ObjectNode obstacle=scene.withArray("/zone/obstacles").addObject().put("obstacleId","SLIDE-1").put("kind","SLIDING_DOOR");
        ArrayNode ring=obstacle.putObject("geometry").putArray("outer");
        point(ring,1000,0);point(ring,2600,0);point(ring,2600,600);point(ring,1000,600);
        var result=RenderArchitecturalOpenings.from(scene);
        assertTrue(result.known());assertEquals(1,result.manifest().size());assertEquals(0,result.unresolved().size());
        assertEquals("SLIDING_DOOR",result.manifest().get(0).path("kind").asText());
        assertEquals(1600,result.manifest().get(0).path("widthMm").asInt());
        assertEquals(0,result.manifest().get(0).path("bottomMm").asInt());
        assertEquals(2100,result.manifest().get(0).path("topMm").asInt());
    }
    @Test void projectsDoubleDoorOpeningOntoHostWall() {
        var scene=scene();
        ObjectNode obstacle=scene.withArray("/zone/obstacles").addObject().put("obstacleId","DOUBLE-1").put("kind","DOUBLE_DOOR");
        ArrayNode ring=obstacle.putObject("geometry").putArray("outer");
        point(ring,1000,0);point(ring,1000,800);point(ring,1800,800);point(ring,1800,1);point(ring,2600,800);point(ring,2600,0);
        var result=RenderArchitecturalOpenings.from(scene);
        assertTrue(result.known());assertEquals(1,result.manifest().size());assertEquals(0,result.unresolved().size());
        assertEquals("DOUBLE_DOOR",result.manifest().get(0).path("kind").asText());
        assertEquals(1600,result.manifest().get(0).path("widthMm").asInt());
        assertEquals(0,result.manifest().get(0).path("bottomMm").asInt());
        assertEquals(2100,result.manifest().get(0).path("topMm").asInt());
    }
    @Test void minimumDoorOpeningIsAcceptedAtWallEndAndShorterLengthIsRejected() {
        var scene = scene();
        var zone = (ObjectNode) scene.path("zone");
        zone.put("kind", "zone");
        doorOpening(scene);
        var ring = (ArrayNode) zone.path("obstacles").get(0).path("geometry").path("outer");
        ring.removeAll();
        point(ring, 0, -0.5);
        point(ring, 10, -0.5);
        point(ring, 10, 0.5);
        point(ring, 0, 0.5);
        var current = json.createArrayNode().add(zone);
        assertDoesNotThrow(() -> OfficeOpeningGeometry.requireValidDoorOpeningEdits(json.createArrayNode(), current));
        var minimum = RenderArchitecturalOpenings.from(scene);
        assertEquals(1, minimum.manifest().size());
        assertEquals(0, minimum.manifest().get(0).path("startMm").asInt());
        assertEquals(10, minimum.manifest().get(0).path("widthMm").asInt());

        var previous = current.deepCopy();
        ((ArrayNode) ring.get(1)).set(0, json.getNodeFactory().numberNode(5));
        ((ArrayNode) ring.get(2)).set(0, json.getNodeFactory().numberNode(5));
        var error = assertThrows(BusinessException.class, () -> OfficeOpeningGeometry.requireValidDoorOpeningEdits(previous, current));
        assertEquals("门洞长度不能小于 10 mm", error.getMessage());
        assertDoesNotThrow(() -> OfficeOpeningGeometry.requireValidDoorOpeningEdits(current.deepCopy(), current));
        var shortOpening = RenderArchitecturalOpenings.from(scene);
        assertTrue(shortOpening.manifest().isEmpty());
        assertEquals("OPENING-1", shortOpening.unresolved().get(0).asText());
    }

    @Test void clipsWindowDoorAndOpeningToClearHeightAndSkipsWindowAtSill() {
        var scene = scene();
        var zone = (ObjectNode) scene.path("zone");
        window(scene);
        doorOpening(scene);
        door(scene, 0, 1000);

        zone.put("clearHeightMm", 1950);
        var clipped = RenderArchitecturalOpenings.from(scene);
        assertEquals(3, clipped.manifest().size());
        assertEquals(0, clipped.unresolved().size());
        clipped.manifest().forEach(opening -> assertEquals(1950, opening.path("topMm").asDouble()));
        assertEquals(3, RenderLayoutContext.measure(scene).path("openings").size());

        for (double height : new double[]{900, 850, 900.6}) {
            zone.put("clearHeightMm", height);
            var result = RenderArchitecturalOpenings.from(scene);
            assertEquals(height, result.wallHeightMm());
            assertEquals(height > 900 ? 3 : 2, result.manifest().size());
            result.manifest().forEach(opening -> {
                assertEquals(height, opening.path("topMm").asDouble());
                assertTrue(opening.path("bottomMm").asDouble() < height);
            });
            if (height <= 900) assertEquals("W1", result.unresolved().get(0).asText());
        }
    }

    @Test void doesNotInventDoorOnArbitraryWallForUnresolvedClearance() {
        var scene=scene();door(scene,2000,1500);var result=RenderArchitecturalOpenings.from(scene);
        assertFalse(result.known());assertEquals("D1",result.unresolved().get(0).asText());assertEquals(1,result.unresolved().size());
        var facts=RenderLayoutContext.measure(scene);assertFalse(facts.path("openingsKnown").asBoolean());
        assertTrue(RenderLayoutContext.describeArchitecture(facts, "图1").contains("不得在任意墙面猜测补洞"));
    }

    @Test void leavesWindowUnresolvedWhenItsMarkIsAwayFromTheWalls() {
        var scene=scene();window(scene,2000);
        var result=RenderArchitecturalOpenings.from(scene);
        assertTrue(result.manifest().isEmpty());
        assertEquals("W1",result.unresolved().get(0).asText());
    }

    @Test void attachesLegacyWindowRectangleUsingTheEdgeOnTheWall() {
        var scene=scene();
        var obstacle=scene.withArray("/zone/obstacles").addObject().put("obstacleId","OLD-WINDOW").put("kind","WINDOW");
        var ring=obstacle.putObject("geometry").putArray("outer");
        point(ring,1000,0);point(ring,2200,0);point(ring,2200,300);point(ring,1000,300);
        var result=RenderArchitecturalOpenings.from(scene);
        assertEquals(0,result.unresolved().size());
        assertEquals(1200,result.manifest().get(0).path("widthMm").asInt());
        assertEquals(0,result.manifest().get(0).path("wallIndex").asInt());
    }

    @Test void showsFullHeightOnAllFourWallsAndFitsForegroundGlassIntoTheWall() throws Exception {
        var scene=scene();
        var bindings=RenderFurnitureBindings.from(scene);
        var spatial=RenderSpatialControl.prepare(scene,bindings);
        var closed=ImageIO.read(new ByteArrayInputStream(RenderSceneGuide.render(scene,"ISOMETRIC",bindings,false,spatial).image()));
        double wallHeight=RenderArchitecturalOpenings.WALL_HEIGHT_MM;
        for(var wall:RenderArchitecturalOpenings.from(scene).walls()) {
            assertNotEquals(Color.WHITE, sample(closed,spatial,wall.center(),wallHeight-60));
        }

        var windowCenter=new Point2D.Double(2000,4000);
        var farWallColor=sample(closed,spatial,new Point2D.Double(0,2000),wallHeight-60);
        var nearWallColor=sample(closed,spatial,new Point2D.Double(5000,4000),wallHeight-60);
        assertTrue(nearWallColor.getRed()>farWallColor.getRed());

        window(scene);
        var opened=ImageIO.read(new ByteArrayInputStream(RenderSceneGuide.render(scene,"ISOMETRIC",bindings,false).image()));
        var glass=sample(opened,spatial,windowCenter,1500);
        var wall=sample(closed,spatial,windowCenter,1500);
        assertTrue(glass.getBlue()-glass.getRed()>wall.getBlue()-wall.getRed());
        assertEquals(sample(closed,spatial,windowCenter,2400),sample(opened,spatial,windowCenter,2400));
        assertEquals(sample(closed,spatial,windowCenter,450),sample(opened,spatial,windowCenter,450));
    }

    private Color sample(BufferedImage image,RenderSpatialControl.Prepared spatial,Point2D.Double world,double height) {
        var point=spatial.guideFrame().pixel(RenderSpatialControl.project(world,height,spatial.tilt()));
        return new Color(image.getRGB((int)Math.round(point.x),(int)Math.round(point.y)));
    }
}
