package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.util.*;
import java.util.List;

/** A 45-degree volumetric guide with temporary furniture reference IDs. */
public final class RenderSceneGuide {
    private RenderSceneGuide() {}
    private record Block(List<Point2D.Double> footprint,double height,Color color,double depth,String referenceId,String furnitureId,Point2D.Double labelAnchor) {}
    public record LabelPlacement(String referenceId,String furnitureId,double x,double y) {}
    public record RenderedGuide(byte[] image,List<LabelPlacement> labels) {}
    private static Point2D.Double project(double x,double y,double z,double tilt) {
        return RenderSpatialControl.project(new Point2D.Double(x,y),z,tilt);
    }
    private static Path2D path(List<Point2D.Double> points) {
        Path2D result=new Path2D.Double();
        for(int i=0;i<points.size();i++) {var p=points.get(i); if(i==0)result.moveTo(p.x,p.y);else result.lineTo(p.x,p.y);}
        result.closePath(); return result;
    }

    /** Compatibility helper for existing diagnostic callers. */
    public static byte[] png(JsonNode scene,String view) { return render(scene,view,RenderFurnitureBindings.from(scene)).image(); }
    public static RenderedGuide render(JsonNode scene,String view,RenderFurnitureBindings.Prepared bindings) { return render(scene,view,bindings,true); }
    public static RenderedGuide render(JsonNode scene,String view,RenderFurnitureBindings.Prepared bindings,boolean withLabels) {
        return render(RenderSpatialControl.prepare(scene,bindings),withLabels,false);
    }
    public static RenderedGuide render(JsonNode scene,String view,RenderFurnitureBindings.Prepared bindings,boolean withLabels,RenderSpatialControl.Prepared spatial) {
        return render(spatial,withLabels,false);
    }
    static RenderedGuide render(RenderSpatialControl.Prepared spatial,boolean withLabels,boolean includeColumns) {
        double tilt=spatial.tilt();
        List<Point2D.Double> floor=spatial.room().worldPolygon().stream().map(point->RenderSpatialControl.project(point,0,tilt)).toList();
        var architecture=spatial.architecture();
        double wallHeight=architecture.wallHeightMm();
        var walls=architecture.walls().stream().sorted(Comparator.comparingDouble(wall->wall.center().x+wall.center().y)).toList();
        double winding=winding(spatial.room().worldPolygon());
        List<Block> blocks=furnitureBlocks(spatial);
        if(includeColumns)for(var column:spatial.columns()) {
            var points=column.footprint();
            double depth=points.stream().mapToDouble(point->point.x+point.y).average().orElse(0);
            blocks.add(new Block(points,wallHeight,new Color(206,208,200),depth,"",column.id(),null));
        }
        BufferedImage image=new BufferedImage(1536,1024,BufferedImage.TYPE_INT_RGB);
        Graphics2D g=image.createGraphics();
        double scale=spatial.guideFrame().scale(),tx=spatial.guideFrame().tx(),ty=spatial.guideFrame().ty();
        try {
            g.setColor(Color.WHITE);g.fillRect(0,0,1536,1024);
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
            g.translate(tx,ty);g.scale(scale,scale);
            g.setColor(new Color(235,231,223));g.fill(path(floor));
            g.setColor(new Color(94,126,135));g.setStroke(new BasicStroke((float)(5/scale)));
            for(Block block:blocks)if(block.labelAnchor()!=null)g.draw(path(block.footprint().stream().map(point->RenderSpatialControl.project(point,0,tilt)).toList()));
            drawWalls(g,walls,tilt,wallHeight,winding,false);
            blocks.sort(Comparator.comparingDouble(Block::depth));
            for(Block block:blocks) {
                drawVolume(g,block,tilt,scale);
            }
            drawWalls(g,walls,tilt,wallHeight,winding,true);
        } finally {g.dispose();}
        return encode(image,withLabels?drawLabels(image,blocks,spatial.guideFrame()):List.of());
    }

    static RenderedGuide annotate(RenderSceneReference capture,RenderSpatialControl.Prepared spatial) {
        return encode(capture.image(),drawLabels(capture.image(),furnitureBlocks(spatial),spatial.guideFrame()));
    }

    /** Draws F badges at caller-projected pixel anchors on a custom-camera capture, keeping backend F numbering. */
    static RenderedGuide annotate(RenderSceneReference capture,RenderSpatialControl.Prepared spatial,List<RenderPreviewRequest.SceneReference.LabelPoint> points) {
        Map<String,Point2D.Double> anchors=new HashMap<>();
        for(var point:points) anchors.put(point.furnitureId(),new Point2D.Double(point.x(),point.y()));
        List<Block> blocks=new ArrayList<>();
        for(var item:spatial.furniture()) {
            Point2D.Double anchor=anchors.get(item.furnitureId());
            if(anchor==null)continue;
            blocks.add(new Block(item.worldGroundPolygon(),item.heightMm(),new Color(221,229,228),item.centerXmm()+item.centerYmm(),item.referenceId(),item.furnitureId(),anchor));
        }
        return encode(capture.image(),drawLabels(capture.image(),blocks,new RenderSpatialControl.Frame(1,0,0,false)));
    }

    private static List<Block> furnitureBlocks(RenderSpatialControl.Prepared spatial) {
        List<Block> blocks=new ArrayList<>();
        for(var item:spatial.furniture()) {
            var center=new Point2D.Double(item.centerXmm(),item.centerYmm());
            blocks.add(new Block(item.worldGroundPolygon(),item.heightMm(),new Color(221,229,228),center.x+center.y,item.referenceId(),item.furnitureId(),
                RenderSpatialControl.project(center,item.heightMm(),spatial.tilt())));
        }
        return blocks;
    }

    private static RenderedGuide encode(BufferedImage image,List<LabelPlacement> labels) {
        try {var bytes=new ByteArrayOutputStream();ImageIO.write(image,"png",bytes);return new RenderedGuide(bytes.toByteArray(),List.copyOf(labels));}
        catch(IOException failure) {throw new com.rsdp.officeproduct.importer.common.BusinessException("空间结构参考图生成失败");}
    }
    private static void drawVolume(Graphics2D g,Block part,double tilt,double scale) {
        var bottom=part.footprint().stream().map(point->RenderSpatialControl.project(point,0,tilt)).toList();
        var top=part.footprint().stream().map(point->RenderSpatialControl.project(point,part.height(),tilt)).toList();
        double winding=winding(part.footprint());
        for(int i=0;i<bottom.size();i++) {
            int next=(i+1)%bottom.size();
            if(winding*(bottom.get(next).x-bottom.get(i).x)>=0)continue;
            var face=path(List.of(bottom.get(i),bottom.get(next),top.get(next),top.get(i)));
            boolean shaded=bottom.get(next).y>=bottom.get(i).y;
            g.setColor(part.labelAnchor()!=null
                ? (shaded?new Color(172,184,187):new Color(192,202,203))
                : shade(part.color(),shaded?.79:.89));
            g.fill(face);
        }
        var cap=path(top);
        g.setColor(part.color());g.fill(cap);
        g.setColor(shade(part.color(),.73));g.setStroke(new BasicStroke((float)(1.1/scale)));g.draw(cap);
    }

    private static Color shade(Color color,double factor) {
        return new Color((int)(color.getRed()*factor),(int)(color.getGreen()*factor),(int)(color.getBlue()*factor));
    }
    private static double winding(List<Point2D.Double> polygon) {
        if (polygon.isEmpty()) return 0;
        var origin=polygon.get(0);
        double area=0;
        for (int i=1;i+1<polygon.size();i++) {
            var a=polygon.get(i);
            var b=polygon.get(i+1);
            area+=(a.x-origin.x)*(b.y-origin.y)-(a.y-origin.y)*(b.x-origin.x);
        }
        return Math.signum(area);
    }

    private static void drawWalls(Graphics2D g,List<RenderArchitecturalOpenings.Wall> walls,double tilt,double wallHeight,double winding,boolean foreground) {
        for (var wall:walls) {
            // The projection looks from positive x+y. Classify by outward normal, including at recessed corners.
            double dx=wall.b().x-wall.a().x,dy=wall.b().y-wall.a().y;
            if ((winding*(dy-dx)>0)!=foreground) continue;
            Path2D outline=wallFace(wall,0,wall.length(),0,wallHeight,tilt);
            Area surface=new Area(outline);
            for (var opening:wall.openings()) surface.subtract(new Area(openingFace(wall,opening,tilt)));

            g.setColor(foreground?new Color(174,194,197,54):new Color(214,216,211));
            g.fill(surface);
            g.setColor(foreground?new Color(108,134,140,184):new Color(153,163,159));
            g.setStroke(new BasicStroke(18));
            g.draw(surface.isEmpty()?outline:surface);
            for (var opening:wall.openings()) drawOpening(g,wall,opening,tilt,foreground);
        }
    }

    private static Path2D openingFace(RenderArchitecturalOpenings.Wall wall,RenderArchitecturalOpenings.Opening opening,double tilt) {
        return wallFace(wall,opening.startMm(),opening.endMm(),opening.bottomMm(),opening.topMm(),tilt);
    }

    private static Path2D wallFace(RenderArchitecturalOpenings.Wall wall,double start,double end,double bottom,double top,double tilt) {
        Point2D.Double a=at(wall,start),b=at(wall,end);
        return path(List.of(project(a.x,a.y,bottom,tilt),project(b.x,b.y,bottom,tilt),project(b.x,b.y,top,tilt),project(a.x,a.y,top,tilt)));
    }

    private static void drawOpening(Graphics2D g,RenderArchitecturalOpenings.Wall wall,RenderArchitecturalOpenings.Opening opening,double tilt,boolean foreground) {
        if ("WINDOW".equals(opening.kind())) {
            var pane=openingFace(wall,opening,tilt);
            g.setColor(new Color(159,208,223,foreground?108:210));
            g.fill(pane);
            g.setColor(new Color(82,131,146));g.setStroke(new BasicStroke(24));g.draw(pane);
            return;
        }
        Point2D.Double a=at(wall,opening.startMm()),b=at(wall,opening.endMm());
        Point2D.Double ab=project(a.x,a.y,opening.bottomMm(),tilt),bb=project(b.x,b.y,opening.bottomMm(),tilt);
        Point2D.Double at=project(a.x,a.y,opening.topMm(),tilt),bt=project(b.x,b.y,opening.topMm(),tilt);
        var frame=new Path2D.Double();
        frame.moveTo(ab.x,ab.y);frame.lineTo(at.x,at.y);frame.lineTo(bt.x,bt.y);frame.lineTo(bb.x,bb.y);
        g.setColor(new Color(137,122,105));g.setStroke(new BasicStroke(28));g.draw(frame);
    }
    private static Point2D.Double at(RenderArchitecturalOpenings.Wall wall,double distance) {
        double t=distance/wall.length();return new Point2D.Double(wall.a().x+(wall.b().x-wall.a().x)*t,wall.a().y+(wall.b().y-wall.a().y)*t);
    }
    private static List<LabelPlacement> drawLabels(BufferedImage image,List<Block> blocks,RenderSpatialControl.Frame projection) {
        Graphics2D g=image.createGraphics();List<Rectangle2D> occupied=new ArrayList<>();List<LabelPlacement> result=new ArrayList<>();
        int[][] offsets={{0,0},{0,-44},{44,-44},{-44,-44},{0,44},{64,0},{-64,0}};
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
            g.setFont(new Font(Font.SANS_SERIF,Font.BOLD,24));FontMetrics metrics=g.getFontMetrics();
            for(Block block:blocks) {
                if(block.labelAnchor()==null)continue;
                var anchor=projection.pixel(block.labelAnchor());
                double anchorX=anchor.x,anchorY=anchor.y;
                int width=Math.max(52,metrics.stringWidth(block.referenceId())+18),height=34;
                Rectangle2D chosen=null;int chosenOffset=0;double bestScore=Double.MAX_VALUE;
                for(int attempt=0;attempt<offsets.length;attempt++) {
                    double x=Math.max(8,Math.min(image.getWidth()-width-8,anchorX+offsets[attempt][0]-width/2.0));
                    double y=Math.max(8,Math.min(image.getHeight()-height-8,anchorY+offsets[attempt][1]-height/2.0));
                    Rectangle2D candidate=new Rectangle2D.Double(x,y,width,height);
                    double overlap=0;
                    for(Rectangle2D other:occupied) if(candidate.intersects(other)) {
                        Rectangle2D intersection=candidate.createIntersection(other);overlap+=intersection.getWidth()*intersection.getHeight();
                    }
                    double score=overlap*1000+Math.hypot(offsets[attempt][0],offsets[attempt][1]);
                    if(score<bestScore) {chosen=candidate;chosenOffset=attempt;bestScore=score;}
                    if(overlap==0) break;
                }
                if(chosenOffset!=0) {g.setColor(new Color(45,65,72));g.setStroke(new BasicStroke(2));g.drawLine((int)Math.round(anchorX),(int)Math.round(anchorY),(int)Math.round(chosen.getCenterX()),(int)Math.round(chosen.getCenterY()));}
                g.setColor(new Color(35,55,65,235));g.fillRoundRect((int)chosen.getX(),(int)chosen.getY(),width,height,10,10);
                g.setColor(Color.WHITE);g.drawString(block.referenceId(),(float)chosen.getCenterX()-metrics.stringWidth(block.referenceId())/2f,(float)chosen.getCenterY()+metrics.getAscent()/2f-3);
                occupied.add(chosen);
                result.add(new LabelPlacement(block.referenceId(),block.furnitureId(),chosen.getCenterX(),chosen.getCenterY()));
            }
        } finally {g.dispose();}
        return result;
    }
}
