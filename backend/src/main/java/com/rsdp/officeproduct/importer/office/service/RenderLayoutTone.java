package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

/** Apply a global color grade from the AI result without moving any pixel in the 3D reference. */
final class RenderLayoutTone {
    private RenderLayoutTone() {}

    static byte[] apply(byte[] reference,byte[] generated) {
        try {
            var base=ImageIO.read(new ByteArrayInputStream(reference));
            var sample=ImageIO.read(new ByteArrayInputStream(generated));
            if(base==null||sample==null)throw new IOException("invalid image");
            double[] from=midtones(base),to=midtones(sample);
            var output=new BufferedImage(base.getWidth(),base.getHeight(),BufferedImage.TYPE_INT_RGB);
            for(int y=0;y<base.getHeight();y++)for(int x=0;x<base.getWidth();x++) {
                int rgb=base.getRGB(x,y),colored=0;
                for(int i=0;i<3;i++) {
                    int channel=(rgb>>(16-i*8))&255;
                    double shift=Math.clamp((to[i]-from[i])*.65,-24,24);
                    double midtoneWeight=4.0*channel*(255-channel)/(255*255);
                    colored=(colored<<8)|Math.clamp((int)Math.round(channel+shift*midtoneWeight),0,255);
                }
                output.setRGB(x,y,colored);
            }
            var bytes=new ByteArrayOutputStream();ImageIO.write(output,"png",bytes);return bytes.toByteArray();
        } catch(IOException error) {throw new BusinessException("保留排版预览配色处理失败");}
    }

    private static double[] midtones(BufferedImage image) {
        long[] sum=new long[3];int count=0;
        for(int y=0;y<image.getHeight();y+=4)for(int x=0;x<image.getWidth();x+=4) {
            int rgb=image.getRGB(x,y),red=(rgb>>16)&255,green=(rgb>>8)&255,blue=rgb&255;
            if(red>242&&green>242&&blue>242 || red+green+blue<96)continue;
            sum[0]+=red;sum[1]+=green;sum[2]+=blue;count++;
        }
        if(count==0)return new double[]{128,128,128};
        return new double[]{sum[0]/(double)count,sum[1]/(double)count,sum[2]/(double)count};
    }
}
