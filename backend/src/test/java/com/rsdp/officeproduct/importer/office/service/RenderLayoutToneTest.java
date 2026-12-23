package com.rsdp.officeproduct.importer.office.service;

import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

class RenderLayoutToneTest {
    @Test void gradesTheReferenceAndRetainsItsDimensionsAndDeskSeparators() throws Exception {
        var reference=new BufferedImage(80,60,BufferedImage.TYPE_INT_RGB);
        var generated=new BufferedImage(40,30,BufferedImage.TYPE_INT_RGB);
        for (int y=0;y<reference.getHeight();y++)for(int x=0;x<reference.getWidth();x++) {
            reference.setRGB(x,y,x==20||x==40?0:0x898989);
        }
        for (int y=0;y<generated.getHeight();y++)for(int x=0;x<generated.getWidth();x++)generated.setRGB(x,y,0xc4aa78);

        var result=ImageIO.read(new ByteArrayInputStream(RenderLayoutTone.apply(png(reference),png(generated))));
        assertEquals(80,result.getWidth());assertEquals(60,result.getHeight());
        assertEquals(reference.getRGB(20,30),result.getRGB(20,30));
        assertEquals(reference.getRGB(40,30),result.getRGB(40,30));
        assertNotEquals(reference.getRGB(19,30),result.getRGB(19,30));
    }

    private byte[] png(BufferedImage image) throws Exception {
        var out=new ByteArrayOutputStream();ImageIO.write(image,"png",out);return out.toByteArray();
    }
}
