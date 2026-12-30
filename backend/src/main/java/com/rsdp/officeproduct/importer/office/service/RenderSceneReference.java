package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.service.VisionImagePreparer;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Validates the visual attachment. The persisted geometry remains the source for all design facts. */
record RenderSceneReference(byte[] png, BufferedImage image, RenderSpatialControl.Frame frame,
                            List<RenderPreviewRequest.SceneReference.LabelPoint> labelPoints) {
    private static final String PREFIX="data:image/png;base64,";
    private static final int MAX_BYTES=2*1024*1024;
    private static final double MAX_LABEL_COORDINATE=100_000;

    static RenderSceneReference decode(RenderPreviewRequest.SceneReference input) {
        if(input==null)return null;
        var coordinates=input.frame();
        String encoded=input.png();
        if(coordinates==null || !Double.isFinite(coordinates.originX()) || !Double.isFinite(coordinates.originY())
            || !Double.isFinite(coordinates.scale()) || coordinates.scale()<=0 || coordinates.scale()>100
            || encoded==null || !encoded.startsWith(PREFIX) || encoded.length()>PREFIX.length()+((MAX_BYTES+2)/3)*4) {
            throw invalidReference();
        }
        try {
            return fromPng(input, Base64.getDecoder().decode(encoded.substring(PREFIX.length())));
        } catch (IllegalArgumentException malformed) { throw invalidReference(); }
    }

    static RenderSceneReference fromPng(RenderPreviewRequest.SceneReference input, byte[] bytes) {
        var coordinates = input.frame();
        try {
            if(bytes.length>MAX_BYTES)throw invalidReference();
            try(var stream=ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
                var readers=ImageIO.getImageReaders(stream);
                if(!readers.hasNext())throw invalidReference();
                var reader=readers.next();
                try {
                    reader.setInput(stream,true,true);
                    if(!"png".equalsIgnoreCase(reader.getFormatName()) || reader.getWidth(0)!=RenderSpatialControl.IMAGE_WIDTH
                        || reader.getHeight(0)!=RenderSpatialControl.IMAGE_HEIGHT)throw invalidReference();
                    return new RenderSceneReference(bytes,reader.read(0),new RenderSpatialControl.Frame(coordinates.scale(),coordinates.originX(),coordinates.originY(),true),input.labelPoints());
                } finally { reader.dispose(); }
            }
        } catch(IOException|IllegalArgumentException malformed) { throw invalidReference(); }
    }

    String imageHash() { return VisionImagePreparer.sha256(png); }

    void requireFrameFor(RenderSpatialControl.Prepared spatial) {
        for(var corner:spatial.room().worldPolygon()) {
            requireVisible(frame.pixel(RenderSpatialControl.project(corner,0,spatial.tilt())));
            requireVisible(frame.pixel(RenderSpatialControl.project(corner,RenderArchitecturalOpenings.WALL_HEIGHT_MM,spatial.tilt())));
        }
    }

    static void requireValidLabelPointValues(List<RenderPreviewRequest.SceneReference.LabelPoint> points) {
        if(points==null || points.isEmpty())throw invalidLabels();
        for(var point:points) {
            if(point==null || point.furnitureId()==null || point.furnitureId().isBlank()
                || !Double.isFinite(point.x()) || !Double.isFinite(point.y())
                || Math.abs(point.x())>MAX_LABEL_COORDINATE || Math.abs(point.y())>MAX_LABEL_COORDINATE) throw invalidLabels();
        }
    }

    /** Pixel anchors come from the browser camera; F identities always come from backend furniture bindings. */
    void requireLabelPointsFor(RenderSpatialControl.Prepared spatial) {
        requireValidLabelPointValues(labelPoints);
        if(labelPoints.size()>spatial.furniture().size())throw invalidLabels();
        Set<String> known=new HashSet<>();for(var item:spatial.furniture())known.add(item.furnitureId());
        Set<String> seen=new HashSet<>();
        for(var point:labelPoints) {
            if(!known.contains(point.furnitureId()) || !seen.add(point.furnitureId()))throw invalidLabels();
        }
    }

    private static void requireVisible(java.awt.geom.Point2D.Double point) {
        if(!Double.isFinite(point.x) || !Double.isFinite(point.y) || point.x<0 || point.y<0
            || point.x>RenderSpatialControl.IMAGE_WIDTH || point.y>RenderSpatialControl.IMAGE_HEIGHT)throw invalidReference();
    }

    private static BusinessException invalidReference() { return new BusinessException("白模参考图或固定机位无效，请重新生成参考图"); }
    private static BusinessException invalidLabels() { return new BusinessException("视角编号定位数据无效，请重新生成参考图"); }
}
