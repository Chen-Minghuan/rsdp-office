package com.rsdp.officeproduct.importer.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** 效果图文件由 RenderPreviewAssetController 按楼层读取权限提供，这里只保留跨域声明。 */
@Configuration
public class RenderWebConfig implements WebMvcConfigurer {
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/uploads/render-previews/**").allowedOriginPatterns("*").allowedMethods("GET");
    }
}
