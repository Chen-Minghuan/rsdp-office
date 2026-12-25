package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;

import java.awt.geom.Point2D;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** Attaches manual window and door markings to the room perimeter for the rendering guide. */
public final class RenderArchitecturalOpenings {
    public static final double WALL_HEIGHT_MM=2800,WALL_THICKNESS_MM=120,DOOR_HEIGHT_MM=2100,WINDOW_BASE_MM=900,WINDOW_HEIGHT_MM=1200;
    private RenderArchitecturalOpenings() { }

    public record Opening(String obstacleId,String kind,double startMm,double endMm,double bottomMm,double topMm) { }
    public record Wall(int index,Point2D.Double a,Point2D.Double b,double length,List<Opening> openings) {
        public Wall { openings=new ArrayList<>(openings); }
        public Point2D.Double center() { return new Point2D.Double((a.x+b.x)/2,(a.y+b.y)/2); }
    }
    public record Result(List<Wall> walls,ArrayNode manifest,ArrayNode unresolved,double wallHeightMm) {
        public boolean known() { return !manifest.isEmpty(); }
    }
    private record Choice(Wall wall,double start,double end,double distance) { }

    /** 净高度由设计师在房间设置中填写；旧快照缺字段时回退默认示意高度。 */
    public static double wallHeightMm(JsonNode scene) {
        JsonNode value=scene.path("zone").path("clearHeightMm");
        double height=value.isNumber()?value.asDouble():WALL_HEIGHT_MM;
        return Double.isFinite(height) && height>0?height:WALL_HEIGHT_MM;
    }

    public static Result from(JsonNode scene) {
        JsonNode ring=scene.path("zone").path("polygon");List<Wall> walls=new ArrayList<>();
        for(int i=0;i<ring.size();i++) {
            JsonNode a=ring.get(i),b=ring.get((i+1)%ring.size());
            Point2D.Double pa=new Point2D.Double(a.get(0).asDouble(),a.get(1).asDouble()),pb=new Point2D.Double(b.get(0).asDouble(),b.get(1).asDouble());
            if(pa.distance(pb)>=1) walls.add(new Wall(walls.size(),pa,pb,pa.distance(pb),new ArrayList<>()));
        }
        double wallHeight = wallHeightMm(scene);
        ArrayNode unresolved=JsonNodeFactory.instance.arrayNode();
        for(JsonNode obstacle:scene.path("zone").path("obstacles")) {
            String kind=obstacle.path("kind").asText(),id=obstacle.path("obstacleId").asText();
            if(!"WINDOW".equals(kind) && !"DOOR_CLEARANCE".equals(kind) && !"DOUBLE_DOOR".equals(kind) && !"SLIDING_DOOR".equals(kind) && !"DOOR_OPENING".equals(kind)) continue;
            boolean resolved="WINDOW".equals(kind)?window(walls,obstacle,id,wallHeight):"DOOR_OPENING".equals(kind)?doorOpening(walls,obstacle,id,wallHeight):"DOUBLE_DOOR".equals(kind)?doubleDoor(walls,obstacle,id,wallHeight):"SLIDING_DOOR".equals(kind)?slidingDoor(walls,obstacle,id,wallHeight):door(walls,obstacle,id,wallHeight);
            if(!resolved) unresolved.add(id);
        }
        ArrayNode manifest=JsonNodeFactory.instance.arrayNode();
        for(Wall wall:walls) for(Opening opening:wall.openings()) {
            manifest.addObject().put("obstacleId",opening.obstacleId()).put("kind",opening.kind()).put("wallIndex",wall.index())
                .put("startMm",Math.round(opening.startMm())).put("endMm",Math.round(opening.endMm())).put("widthMm",Math.round(opening.endMm()-opening.startMm()))
                .put("bottomMm",opening.bottomMm()).put("topMm",opening.topMm()).put("heightSource","ESTIMATED").put("geometrySource","MANUAL");
        }
        return new Result(walls,manifest,unresolved,wallHeight);
    }

    private static boolean window(List<Wall> walls,JsonNode obstacle,String id,double wallHeight) {
        JsonNode outer = obstacle.path("geometry").path("outer");
        List<Point2D.Double> line = OfficeOpeningGeometry.wallLine(outer);
        if (line.isEmpty()) return false;
        var closest = choices(walls, line, "WINDOW").stream().min(Comparator.comparingDouble(Choice::distance));
        List<Point2D.Double> ring = points(outer);
        if (closest.isEmpty() && ring.size() == 4) {
            var a = ring.get(0);
            var b = ring.get(1);
            var c = ring.get(2);
            var d = ring.get(3);
            var edges = a.distance(b) >= b.distance(c)
                ? List.of(List.of(a, b), List.of(d, c))
                : List.of(List.of(a, d), List.of(b, c));
            closest = edges.stream().flatMap(edge -> choices(walls, edge, "WINDOW").stream())
                .min(Comparator.comparingDouble(Choice::distance));
        }
        Choice choice = closest.orElse(null);
        if(choice==null) return false;
        double start=Math.max(.1,choice.start()),end=Math.min(choice.wall().length()-.1,choice.end());if(end-start<10) return false;
        return addOpening(choice.wall(), id, "WINDOW", start, end, WINDOW_BASE_MM, WINDOW_HEIGHT_MM, wallHeight);
    }

    private static boolean doorOpening(List<Wall> walls,JsonNode obstacle,String id,double wallHeight) {
        List<Point2D.Double> line=OfficeOpeningGeometry.wallLine(obstacle.path("geometry").path("outer"));if(line.isEmpty()) return false;
        Choice choice=choices(walls,line,"DOOR_OPENING").stream().min(Comparator.comparingDouble(Choice::distance)).orElse(null);
        if(choice==null) return false;
        return addOpening(choice.wall(), id, "DOOR_OPENING", choice.start(), choice.end(), 0, DOOR_HEIGHT_MM, wallHeight);
    }

    private static boolean doubleDoor(List<Wall> walls,JsonNode obstacle,String id,double wallHeight) {
        List<Point2D.Double> ring=points(obstacle.path("geometry").path("outer"));if(ring.size()<6) return false;
        Choice choice=choices(walls,List.of(ring.get(0),ring.get(ring.size()-1)),"DOUBLE_DOOR").stream().min(Comparator.comparingDouble(Choice::distance)).orElse(null);
        if(choice==null) return false;
        return addOpening(choice.wall(), id, "DOUBLE_DOOR", choice.start(), choice.end(), 0, DOOR_HEIGHT_MM, wallHeight);
    }

    private static boolean slidingDoor(List<Wall> walls,JsonNode obstacle,String id,double wallHeight) {
        List<Point2D.Double> ring=points(obstacle.path("geometry").path("outer"));if(ring.size()!=4) return false;
        Choice choice=choices(walls,List.of(ring.get(0),ring.get(1)),"SLIDING_DOOR").stream().min(Comparator.comparingDouble(Choice::distance)).orElse(null);
        if(choice==null) return false;
        return addOpening(choice.wall(), id, "SLIDING_DOOR", choice.start(), choice.end(), 0, DOOR_HEIGHT_MM, wallHeight);
    }

    private static boolean door(List<Wall> walls,JsonNode obstacle,String id,double wallHeight) {
        List<Point2D.Double> ring=points(obstacle.path("geometry").path("outer"));if(ring.size()<5) return false;
        Point2D.Double hinge=ring.get(0);List<Point2D.Double> ends=List.of(ring.get(1),ring.get(ring.size()-1));
        List<Choice> choices=new ArrayList<>();
        for(Point2D.Double end:ends) choices.addAll(choices(walls,List.of(hinge,end),"DOOR_CLEARANCE"));
        Choice choice=choices.stream().min(Comparator.comparingDouble(Choice::distance)).orElse(null);
        if(choice==null) return false;
        return addOpening(choice.wall(), id, "DOOR_CLEARANCE", choice.start(), choice.end(), 0, DOOR_HEIGHT_MM, wallHeight);
    }

    private static boolean addOpening(Wall wall, String id, String kind, double start, double end,
                                      double bottom, double estimatedHeight, double wallHeight) {
        double top = Math.min(wallHeight, bottom + estimatedHeight);
        if (top <= bottom) return false;
        wall.openings().add(new Opening(id, kind, start, end, bottom, top));
        return true;
    }

    private static List<Choice> choices(List<Wall> walls,List<Point2D.Double> line,String kind) {
        boolean doorOpening="DOOR_OPENING".equals(kind);
        List<Choice> result=new ArrayList<>();
        for(Wall wall:walls) {
            double dx=wall.b().x-wall.a().x,dy=wall.b().y-wall.a().y,ux=dx/wall.length(),uy=dy/wall.length();
            double[] ts=new double[2],distances=new double[2];
            for(int i=0;i<2;i++) {
                Point2D.Double p=line.get(i);ts[i]=Math.max(0,Math.min(wall.length(),(p.x-wall.a().x)*ux+(p.y-wall.a().y)*uy));
                distances[i]=Math.hypot(p.x-wall.a().x-ts[i]*ux,p.y-wall.a().y-ts[i]*uy);
            }
            double start=Math.min(ts[0],ts[1]),end=Math.max(ts[0],ts[1]),max=Math.max(distances[0],distances[1]);
            if((doorOpening ? OfficeOpeningGeometry.validDoorOpeningLength(end-start) : end-start>=10) && (doorOpening || max<=WALL_THICKNESS_MM)) result.add(new Choice(wall,start,end,distances[0]+distances[1]));
        }
        return result;
    }

    private static List<Point2D.Double> points(JsonNode input) {
        List<Point2D.Double> result=new ArrayList<>();
        for(JsonNode point:input) if(point.isArray() && point.size()==2) result.add(new Point2D.Double(point.get(0).asDouble(),-point.get(1).asDouble()));
        return result;
    }
}
