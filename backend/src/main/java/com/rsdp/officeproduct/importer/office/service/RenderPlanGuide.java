package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.*;

/** Top-down companion to the isometric guide, using the same ground geometry and F identities. */
public final class RenderPlanGuide {
    private RenderPlanGuide() {}
    public record RenderedPlan(byte[] image) {}

    static byte[] instanceGuide(byte[] labeledScene,byte[] plan) {
        try {
            var inScene=ImageIO.read(new java.io.ByteArrayInputStream(labeledScene));
            var inPlan=ImageIO.read(new java.io.ByteArrayInputStream(plan));
            var combined=new BufferedImage(1536,1024,BufferedImage.TYPE_INT_RGB);
            Graphics2D graphics=combined.createGraphics();
            try {
                graphics.setColor(Color.WHITE);graphics.fillRect(0,0,1536,1024);
                graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                graphics.drawImage(inScene,0,161,1056,704,null);
                graphics.drawImage(inPlan,1056,350,480,320,null);
                graphics.setColor(new Color(203,212,216));graphics.drawLine(1055,180,1055,845);
            } finally {graphics.dispose();}
            var out=new ByteArrayOutputStream();ImageIO.write(combined,"png",out);return out.toByteArray();
        } catch(IOException malformed) {throw new BusinessException("实例定位图无法生成");}
    }

    public static RenderedPlan render(RenderSpatialControl.Prepared spatial) {
        return render(spatial,true);
    }

    public static RenderedPlan render(RenderSpatialControl.Prepared spatial,boolean withLabels) {
        return render(spatial,withLabels,false);
    }

    static RenderedPlan render(RenderSpatialControl.Prepared spatial,boolean withLabels,boolean semantic) {
        return render(spatial,withLabels,semantic,false);
    }

    static RenderedPlan render(RenderSpatialControl.Prepared spatial,boolean withLabels,boolean semantic,boolean orientation) {
        BufferedImage image=new BufferedImage(RenderSpatialControl.IMAGE_WIDTH,RenderSpatialControl.IMAGE_HEIGHT,BufferedImage.TYPE_INT_RGB);
        Graphics2D g=image.createGraphics();var frame=spatial.planFrame();
        try {
            g.setColor(Color.WHITE);g.fillRect(0,0,image.getWidth(),image.getHeight());
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
            g.translate(frame.tx(),frame.ty());g.scale(frame.scale(),frame.scale());
            Path2D room=path(spatial.room().worldPolygon());g.setColor(new Color(246,243,237));g.fill(room);
            g.setColor(new Color(55,55,55));g.setStroke(new BasicStroke((float)(5/frame.scale())));g.draw(room);
            if(semantic)drawArchitecture(g,spatial);
            for(var item:spatial.furniture()) {
                boolean unselected=semantic&&item.productReferenceId().isBlank();
                Path2D footprint=path(item.worldGroundPolygon());g.setColor(unselected?new Color(243,233,211):new Color(207,219,224));g.fill(footprint);
                g.setColor(new Color(54,80,94));g.setStroke(new BasicStroke((float)(3/frame.scale())));g.draw(footprint);
                if (orientation) continue;
                double angle=Math.toRadians(item.source().path("rotation").asDouble()),length=Math.min(item.widthMm(),item.depthMm())*.32;
                double x2=item.centerXmm()-Math.sin(angle)*length,y2=item.centerYmm()+Math.cos(angle)*length;
                g.setStroke(new BasicStroke((float)(4/frame.scale())));g.draw(new Line2D.Double(item.centerXmm(),item.centerYmm(),x2,y2));
                if(semantic) {
                    double head=length*.40;
                    for(double side:new double[]{-.65,.65}) {
                        g.draw(new Line2D.Double(x2,y2,x2+Math.sin(angle+side)*head,y2-Math.cos(angle+side)*head));
                    }
                }
            }
        } finally { g.dispose(); }
        if(withLabels)drawLabels(image,spatial,semantic,orientation);
        try { var bytes=new ByteArrayOutputStream();ImageIO.write(image,"png",bytes);return new RenderedPlan(bytes.toByteArray()); }
        catch(Exception failure) { throw new BusinessException("平面控制图生成失败"); }
    }

    private static void drawArchitecture(Graphics2D g,RenderSpatialControl.Prepared spatial) {
        g.setColor(new Color(131,141,143));
        for(var column:spatial.columns())g.fill(path(column.footprint()));
        g.setStroke(new BasicStroke((float)(8/spatial.planFrame().scale()),BasicStroke.CAP_BUTT,BasicStroke.JOIN_MITER));
        for(var wall:spatial.architecture().walls())for(var opening:wall.openings()) {
            double ux=(wall.b().x-wall.a().x)/wall.length(),uy=(wall.b().y-wall.a().y)/wall.length();
            g.setColor("WINDOW".equals(opening.kind())?new Color(70,149,174):new Color(187,132,76));
            g.draw(new Line2D.Double(wall.a().x+ux*opening.startMm(),wall.a().y+uy*opening.startMm(),
                wall.a().x+ux*opening.endMm(),wall.a().y+uy*opening.endMm()));
        }
    }

    private static void drawDirections(Graphics2D graphics, RenderSpatialControl.Prepared spatial, java.util.List<Rectangle2D> occupied) {
        graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        graphics.setStroke(new BasicStroke(4, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        for (var item : spatial.furniture()) {
            var direction = RenderFurnitureOrientation.from(item.source());
            var center = spatial.planFrame().pixel(new Point2D.Double(item.centerXmm(), item.centerYmm()));
            double length = Math.clamp(Math.min(item.widthMm(), item.depthMm()) * spatial.planFrame().scale() * .38, 14, 55);
            graphics.setColor(direction.axisOnly() ? new Color(54,80,94) : new Color(190,58,14));
            for (double bearing : direction.bearings()) {
                var mark = new Path2D.Double();
                mark.moveTo(0, direction.axisOnly() ? length : 0);
                mark.lineTo(0, -length);
                if (!direction.axisOnly()) {
                    double head = Math.min(11, length * .45);
                    mark.lineTo(-head * .65, -length + head);
                    mark.moveTo(0, -length);
                    mark.lineTo(head * .65, -length + head);
                }
                var transform = AffineTransform.getTranslateInstance(center.x, center.y);
                transform.rotate(Math.toRadians(bearing));
                var shape = transform.createTransformedShape(mark);
                graphics.draw(shape);
                var bounds = shape.getBounds();
                bounds.grow(4,4);
                occupied.add(bounds);
            }
        }
    }

    private static void drawLabels(BufferedImage image,RenderSpatialControl.Prepared spatial,boolean semantic,boolean orientation) {
        Graphics2D g=image.createGraphics();java.util.List<Rectangle2D> occupied=new ArrayList<>();int[][] offsets={{0,0},{0,-38},{38,-38},{-38,-38},{0,38},{48,0},{-48,0}};
        try {
            if (orientation) drawDirections(g, spatial, occupied);
            g.setFont(new Font(Font.SANS_SERIF,Font.BOLD,20));FontMetrics metrics=g.getFontMetrics();
            for(var item:spatial.furniture()) {
                Point2D.Double anchor=spatial.planFrame().pixel(new Point2D.Double(item.centerXmm(),item.centerYmm()));
                boolean unselected=semantic&&item.productReferenceId().isBlank();
                String label=item.referenceId()+(unselected?" · 未选款":"");
                if(semantic && !orientation)anchor.y-=18;
                int width=Math.max(46,metrics.stringWidth(label)+14),height=30;Rectangle2D chosen=null;
                if (orientation) {
                    int side = width / 2 + 12;
                    offsets = new int[][]{{0,-22},{0,22},{side,0},{-side,0},{0,-45},{0,45},{side,-32},{-side,-32},
                        {side,32},{-side,32},{0,-78},{0,78},{side+55,0},{-side-55,0}};
                }
                for(int[] offset:offsets) {
                    double x=Math.max(6,Math.min(image.getWidth()-width-6,anchor.x+offset[0]-width/2.0)),y=Math.max(6,Math.min(image.getHeight()-height-6,anchor.y+offset[1]-height/2.0));
                    Rectangle2D candidate=new Rectangle2D.Double(x,y,width,height);boolean clear=occupied.stream().noneMatch(candidate::intersects);chosen=candidate;if(clear)break;
                }
                if (orientation && anchor.distance(chosen.getCenterX(), chosen.getCenterY()) > 40) {
                    g.setColor(new Color(54,80,94));
                    g.setStroke(new BasicStroke(1));
                    g.draw(new Line2D.Double(anchor.x,anchor.y,chosen.getCenterX(),chosen.getCenterY()));
                }
                g.setColor(unselected?new Color(128,95,56):new Color(35,55,65,235));g.fillRoundRect((int)chosen.getX(),(int)chosen.getY(),width,height,8,8);
                g.setColor(Color.WHITE);g.drawString(label,(float)chosen.getCenterX()-metrics.stringWidth(label)/2f,(float)chosen.getCenterY()+metrics.getAscent()/2f-3);occupied.add(chosen);
            }
        } finally { g.dispose(); }
    }

    private static Path2D path(java.util.List<Point2D.Double> points) {
        Path2D.Double result=new Path2D.Double();for(int i=0;i<points.size();i++) { var point=points.get(i);if(i==0)result.moveTo(point.x,point.y);else result.lineTo(point.x,point.y); }
        result.closePath();return result;
    }
}
