package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RsdpMainProperties;
import com.rsdp.officeproduct.importer.dto.response.ProductDetailDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import com.rsdp.officeproduct.importer.office.product.LocalProductService;
import com.rsdp.officeproduct.importer.service.RenderInputCache;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import com.rsdp.officeproduct.importer.service.VisionImagePreparer;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.client.RestTemplate;

import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.net.URI;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Product reference assembly with deterministic F/P facts and optional cached visual understanding. */
@Service
@RequiredArgsConstructor
public class RenderProductReferences {
    public static final String VERSION = "selected-products-multiview-v10-clean-spatial-observer";
    private final OfficeService office;
    private final RsdpCatalogGateway catalogGateway;
    private final RestTemplate restTemplate;
    private final RsdpMainProperties mainProperties;
    private final ProductVisualUnderstandingService understanding;
    private final LocalProductService localProducts;
    private final RenderInputCache<String, List<ProductDetailDto.Image>> publicGalleries =
        new RenderInputCache<>(Duration.ofMinutes(5), 128, ignored -> 1);
    private final RenderInputCache<ImageKey, CandidateImage> referencePhotos =
        new RenderInputCache<>(Duration.ofMinutes(5), 64 * 1024 * 1024,
            photo -> photo.source().png().length + photo.image().getWidth() * photo.image().getHeight() * 4);
    private final ThreadPoolExecutor warmups = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(8), Thread.ofVirtual().name("render-reference-").factory(), new ThreadPoolExecutor.DiscardPolicy());
    private final ThreadPoolExecutor collectors = new ThreadPoolExecutor(4,4,0,TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(72),Thread.ofVirtual().name("decor-photos-",1).factory());

    public record ProductBoard(byte[] bytes, List<JsonNode> groups) {
        public ProductBoard { groups = List.copyOf(groups); }
    }
    public record Prepared(List<ProductBoard> boards, ObjectNode understanding) {
        public Prepared { boards = List.copyOf(boards); }
        public static Prepared empty() { return new Prepared(List.of(), emptyUnderstanding()); }
        public List<byte[]> images() { return boards.stream().map(ProductBoard::bytes).toList(); }
        public ArrayNode manifest() {
            var items = JsonNodeFactory.instance.arrayNode();
            boards.forEach(board -> items.addAll(board.groups()));
            return items;
        }
        private static ObjectNode emptyUnderstanding() { return JsonNodeFactory.instance.objectNode().put("status","NOT_REQUIRED"); }
    }
    private record CandidateImage(ProductVisualUnderstandingService.SourceImage source,BufferedImage image) { }
    private record ImageKey(String productId, String url) { }
    record ProductBound(String productId, String rspuId, String name, String imageUrl) { }
    private record ProductGroupImage(String referenceId,List<String> instanceRefs,BufferedImage image) { }
    private record PreparedView(ProductVisualUnderstandingService.SourceImage source,BufferedImage image,RenderSubjectCropper.Result isolation) { }
    private record CandidateProduct(OfficeProductDto product,String name,String variant,String referenceId,List<RenderFurnitureBindings.Binding> bindings,
                                    List<CandidateImage> images,List<String> warnings,int availableImageCount) { }

    public Prepared prepare(JsonNode scene) { return prepare(scene,RenderFurnitureBindings.from(scene)); }

    /** Compatibility overload; new rendering always uses the shared semantic bindings. */
    @Deprecated
    public Prepared prepare(JsonNode scene, boolean guided) { return prepare(scene); }

    public Prepared prepare(JsonNode scene, RenderFurnitureBindings.Prepared bindings) {
        return prepareDecor(scene,bindings,null);
    }

    /** Standalone product board for free combinations: no fabricated room or layout guide is submitted. */
    public Prepared prepareStandalone(JsonNode scene) {
        return prepareDecor(scene, RenderFurnitureBindings.from(scene), null);
    }

    Prepared prepareDecor(JsonNode scene, RenderFurnitureBindings.Prepared bindings, ObjectNode timing) {
        Map<String,JsonNode> furnitureById=new LinkedHashMap<>();
        Map<String,Integer> furnitureNumbers=new LinkedHashMap<>();
        int furnitureIndex=0;
        for(JsonNode item:scene.path("furniture")) { furnitureIndex++;furnitureById.put(item.path("id").asText(),item);furnitureNumbers.put(item.path("id").asText(),furnitureIndex); }
        LinkedHashMap<String,List<RenderFurnitureBindings.Binding>> chosen=new LinkedHashMap<>();
        Map<String,JsonNode> selections=new HashMap<>();
        for(var binding:bindings.items()) {
            if(binding.productId().isBlank()) continue;
            JsonNode item=furnitureById.get(binding.furnitureId());
            if(item==null || !binding.productId().equals(item.path("productId").asText())) throw new BusinessException("家具商品绑定关系已变化，请重新保存排版后生成");
            JsonNode selected=item.path("productSelection").path("product");
            String selectedId=selected.path("id").asText(binding.productId());
            if(!binding.productId().equals(selectedId)) throw new BusinessException("模块绑定商品与选品记录不一致，请重新选品");
            JsonNode prior=selections.putIfAbsent(binding.productId(),selected);
            if(prior!=null) {
                String parent=selected.path("rspuId").asText("");
                String priorParent=prior.path("rspuId").asText("");
                if(!parent.isBlank()&&!priorParent.isBlank()&&!parent.equals(priorParent)) {
                    throw new BusinessException("同一规格的商品主档不一致，请重新选品");
                }
                if(priorParent.isBlank()&&!parent.isBlank()) selections.put(binding.productId(),selected);
            }
            chosen.computeIfAbsent(binding.productId(),key->new ArrayList<>()).add(binding);
        }
        if(chosen.isEmpty()) return Prepared.empty();
        if(chosen.size()>12) throw new BusinessException("三图空间控制模式单次最多支持 12 种商品，请分空间生成");
        long collectionStarted=System.currentTimeMillis();
        var candidates=collect(chosen,selections,timing!=null);
        long collected=System.currentTimeMillis();
        var batch=understanding.understandAll(candidates.stream().map(this::request).toList());
        if (timing!=null) timing.put("collectionMs",collected-collectionStarted).put("understandingMs",System.currentTimeMillis()-collected);

        List<JsonNode> groups = new ArrayList<>();
        List<ProductGroupImage> photos=new ArrayList<>();
        for(CandidateProduct candidate:candidates) {
            OfficeProductDto product=candidate.product();String referenceId=candidate.referenceId();
            var agentResult=batch.forProduct(product.getId());
            if(agentResult!=null && "INVALID_RESPONSE".equals(agentResult.status()))
                throw new BusinessException("商品参考图构成或目标未通过校验，请上传清晰单品图或核对套组目标："+candidate.name());
            ObjectNode profile=agentResult!=null && agentResult.usable()?agentResult.profile():null;
            var sources=candidate.images().stream().map(CandidateImage::source).toList();
            var selection=RenderReferencePlanner.select(sources,profile,candidate.name());
            Map<String,CandidateImage> decodedById=candidate.images().stream().collect(Collectors.toMap(image->image.source().imageId(),Function.identity()));
            List<PreparedView> views=new ArrayList<>();
            for(var source:selection.images()) {
                CandidateImage sourceImage=decodedById.get(source.imageId());
                var isolation=RenderSubjectCropper.prepare(sourceImage.image(),profileView(profile,source),candidate.name(),profile!=null);
                views.add(new PreparedView(source,isolation.image(),isolation));
            }
            photos.add(new ProductGroupImage(referenceId,candidate.bindings().stream().map(RenderFurnitureBindings.Binding::referenceId).toList(),
                productViews(views.stream().map(PreparedView::image).toList())));

            ObjectNode entry=JsonNodeFactory.instance.objectNode();
            groups.add(entry);
            entry.put("referenceId",referenceId).put("productId",product.getId()).put("name",candidate.name()).put("variant",candidate.variant());
            entry.put("agentStatus",agentResult==null?"UNAVAILABLE":agentResult.status());
            if(profile!=null) entry.set("visualProfile",profile);
            ArrayNode allImages=entry.putArray("candidateImages");candidate.images().forEach(image->imageMetadata(allImages,image.source()));
            ArrayNode used=entry.putArray("images");views.forEach(image->imageMetadata(used,image));
            ArrayNode warnings=entry.putArray("warnings");candidate.warnings().forEach(warnings::add);selection.warnings().forEach(warnings::add);
            views.forEach(image->image.isolation().warnings().forEach(warnings::add));
            if(agentResult!=null) agentResult.warnings().forEach(warnings::add);
            entry.put("imageUrl",selection.images().get(0).imageUrl()).put("imageSha256",selection.images().get(0).imageSha256());
            entry.put("generationImageSha256",used.path(0).path("generationImageSha256").asText());
            entry.put("availableImageCount",candidate.availableImageCount()).put("candidateImageCount",candidate.images().size()).put("usedImageCount",selection.images().size());
            entry.put("quantity",candidate.bindings().size());
            var numbers=entry.putArray("furnitureNumbers");candidate.bindings().forEach(binding->numbers.add(furnitureNumbers.get(binding.furnitureId())));
            var furnitureReferences=entry.putArray("furnitureReferenceIds");candidate.bindings().forEach(binding->furnitureReferences.add(binding.referenceId()));
        }
        List<ProductBoard> boards = new ArrayList<>();
        for (int start = 0; start < photos.size(); start += 12) {
            int end = Math.min(start + 12, photos.size());
            boards.add(new ProductBoard(sheet(photos.subList(start, end)), groups.subList(start, end)));
        }
        return new Prepared(boards, batch.manifest(understanding.maxNewProductsPerRender()));
    }

    private CandidateProduct candidates(String productId,List<RenderFurnitureBindings.Binding> bindings,JsonNode selected) {
        OfficeProductDto product=checkedProduct(productId,selected);
        String name=selected.path("name").asText(product.getName());
        String variant=selected.path("variant").asText(product.getVariant());
        String referenceId=bindings.get(0).productReferenceId();
        LinkedHashSet<String> urls=new LinkedHashSet<>();
        if(product.getImageUrl()!=null && !product.getImageUrl().isBlank()) urls.add(product.getImageUrl());
        List<String> warnings=new ArrayList<>();
        if (LocalProductReference.isLocal(product.getRspuId())) {
            var detail = localProducts.detail(LocalProductReference.productId(product.getRspuId()));
            detail.images().forEach(asset -> urls.add(LocalProductReference.imagePath(asset.id())));
        } else if(product.getRspuId()!=null) {
            List<ProductDetailDto.Image> assets;
            try { assets=publicGallery(product.getRspuId()); }
            catch(BusinessException unavailable) {
                if(unavailable.getCode()==401 || unavailable.getCode()==403 || unavailable.getCode()==404 || urls.isEmpty()) {
                    throw new BusinessException(503,"暂时无法读取商品参考图，请稍后重试："+name);
                }
                assets=List.of();warnings.add("商品图库暂不可用，使用可读取的主图");
            }
            if(assets!=null) for(var asset:assets) {
                if(asset.getVariantId()!=null && !asset.getVariantId().isBlank() && !Objects.equals(asset.getVariantId(),product.getVariantId())) continue;
                if(asset.getStorageUrl()!=null && !asset.getStorageUrl().isBlank()) urls.add(asset.getStorageUrl());
            }
        }
        String savedImage=selected.path("imageUrl").asText("");
        if(urls.remove(savedImage)) urls.addFirst(savedImage);
        List<CandidateImage> images=new ArrayList<>();Set<String> hashes=new HashSet<>();
        for(String url:urls) {
            if(images.size()>=4) break;
            try {
                var photo=photo(new ImageKey(productId,url),name);
                if(hashes.add(photo.source().imageSha256())) images.add(photo);
            } catch(BusinessException unavailable) { warnings.add("一张商品图片不可读，已尝试其他可用图片"); }
        }
        if(images.isEmpty()) throw new BusinessException("所选商品没有可用图片，请核对参考图后生成："+name);
        return new CandidateProduct(product,name,variant,referenceId,bindings,images,warnings,urls.size());
    }

    private List<CandidateProduct> collect(Map<String,List<RenderFurnitureBindings.Binding>> chosen,
                                           Map<String,JsonNode> selections,boolean parallel) {
        if (!parallel) return chosen.entrySet().stream()
            .map(choice->candidates(choice.getKey(),choice.getValue(),selections.get(choice.getKey()))).toList();
        String actor=CurrentUserContext.currentUsername();
        try {
            var tasks=chosen.entrySet().stream().map(choice->CompletableFuture.supplyAsync(()->{
                CurrentUserContext.set(actor);
                try { return candidates(choice.getKey(),choice.getValue(),selections.get(choice.getKey())); }
                finally { CurrentUserContext.clear(); }
            },collectors)).toList();
            return tasks.stream().map(CompletableFuture::join).toList();
        } catch (CompletionException failure) {
            if (failure.getCause() instanceof RuntimeException cause) throw cause;
            throw failure;
        } catch (RejectedExecutionException busy) {
            throw new BusinessException("商品图片准备任务较多，请稍后重试");
        }
    }

    void recheckProducts(JsonNode scene) {
        Set<String> checked = new HashSet<>();
        for (var item : scene.path("furniture")) {
            String id = item.path("productId").asText("");
            if (!id.isBlank() && checked.add(id)) checkedProduct(id,item.at("/productSelection/product"),true);
        }
    }

    private OfficeProductDto checkedProduct(String productId, JsonNode selected) {
        return checkedProduct(productId,selected,false);
    }

    private OfficeProductDto checkedProduct(String productId, JsonNode selected, boolean refresh) {
        String description=selected.path("name").asText(productId);
        String variant=selected.path("variant").asText("");
        if(!variant.isBlank()) description+="（"+variant+"）";
        OfficeProductDto product;
        try {
            String parent=selected.path("rspuId").asText(null);
            product=refresh ? office.renderProductVariant(parent,productId,true) : office.renderProductVariant(parent,productId);
        } catch(AccessDeniedException denied) {
            throw new BusinessException(403,"当前工作区无权使用所选商品："+description);
        } catch(BusinessException unavailable) {
            if(unavailable.getCode()==404 && unavailable.getMessage().startsWith("该款式由 Office 本地商品提供")) {
                throw new BusinessException(409,"所选公共商品已由本地同款覆盖，请重新选品："+description);
            }
            throw new BusinessException(503,"暂时无法核验所选商品，请稍后重试："+description);
        }
        if(product==null) throw new BusinessException(409,"当前目录中没有此有效商品规格，请核对选品："+description);
        return product;
    }

    private List<ProductDetailDto.Image> publicGallery(String rspuId) {
        var cached=publicGalleries.get(rspuId);
        if(cached!=null) return cached;
        var gallery=List.copyOf(catalogGateway.renderProductImages(rspuId));
        publicGalleries.put(rspuId,gallery);
        return gallery;
    }

    private CandidateImage photo(ImageKey key,String name) {
        var cached=referencePhotos.get(key);
        if(cached!=null) return cached;
        byte[] bytes=readImage(key.url(),name);
        String hash=VisionImagePreparer.sha256(bytes);
        BufferedImage decoded=decode(bytes,name);
        var prepared=new CandidateImage(new ProductVisualUnderstandingService.SourceImage(
            "IMG-"+hash.substring(0,16),key.url(),hash,png(decoded,name)),decoded);
        referencePhotos.put(key,prepared);
        return prepared;
    }

    /** The approved public primary image can be prepared after the binding commits. */
    @TransactionalEventListener
    public void warmPublicReference(ProductBound event) {
        if(event.rspuId()==null||LocalProductReference.isLocal(event.rspuId())||!isMainImageUrl(event.imageUrl())) return;
        var key=new ImageKey(event.productId(),event.imageUrl());
        if(referencePhotos.get(key)!=null) return;
        warmups.execute(()->{
            try { photo(key,event.name()); }
            catch(BusinessException unavailable) { /* A later render can retry or use an auxiliary image. */ }
        });
    }

    @PreDestroy void stopWarmups() { warmups.shutdownNow(); collectors.shutdown(); }

    private ProductVisualUnderstandingService.Request request(CandidateProduct candidate) {
        OfficeProductDto product=candidate.product();
        return new ProductVisualUnderstandingService.Request(product.getId(),product.getRspuId(),product.getVariantId(),candidate.name(),
            candidate.images().stream().map(CandidateImage::source).toList());
    }
    private static void imageMetadata(ArrayNode target,ProductVisualUnderstandingService.SourceImage image) {
        target.addObject().put("viewId",image.imageId()).put("imageUrl",image.imageUrl()).put("imageSha256",image.imageSha256());
    }
    private void imageMetadata(ArrayNode target,PreparedView view) {
        ObjectNode entry=target.addObject().put("viewId",view.source().imageId()).put("imageUrl",view.source().imageUrl())
            .put("imageSha256",view.source().imageSha256()).put("sourceImageSha256",view.source().imageSha256())
            .put("generationImageSha256",VisionImagePreparer.sha256(png(view.image(),view.source().imageId())))
            .put("isolationMethod",view.isolation().method()).put("requiresManualReview",!view.isolation().warnings().isEmpty());
        var sourceBbox=entry.putArray("targetBbox");view.isolation().sourceBbox().forEach(sourceBbox::add);
        var crop=entry.putArray("appliedCropPixels");view.isolation().appliedCropPixels().forEach(crop::add);
    }
    private static JsonNode profileView(JsonNode profile,ProductVisualUnderstandingService.SourceImage source) {
        if(profile==null) return null;
        for(JsonNode view:profile.path("views")) if(source.imageId().equals(view.path("imageId").asText())) return view;
        for(JsonNode view:profile.path("views")) if(source.imageSha256().equals(view.path("imageSha256").asText())) return view;
        return null;
    }

    byte[] readImage(String url,String name) {
        try {
            if(url==null || url.isBlank()) throw new IOException();
            if(isMainImageUrl(url)) {
                ResponseEntity<byte[]> response=restTemplate.getForEntity(url,byte[].class);byte[] body=response.getBody();
                if(body==null || body.length==0 || body.length>10_000_000) throw new IOException();
                return body;
            }
            if (url.startsWith(LocalProductReference.imagePath(""))) {
                String id = url.substring(LocalProductReference.imagePath("").length());
                return localProducts.image(id).content();
            }
            String path=URI.create(url).getPath();
            if(path==null || !path.matches("/uploads/images/[A-Za-z0-9_.-]+\\.(?i:png|jpg|jpeg|webp)")) throw new IOException();
            Path root=imageDirectory().toRealPath();Path file=root.resolve(path.substring("/uploads/images/".length())).toRealPath();
            if(!file.startsWith(root) || Files.size(file)>10_000_000) throw new IOException();
            return Files.readAllBytes(file);
        } catch(BusinessException e) { throw e; }
        catch(Exception e) { throw new BusinessException("所选商品图片缺失或无法读取，请补齐图片后生成："+name,e); }
    }

    private boolean isMainImageUrl(String url) {
        String base=mainProperties.getBaseUrl();if(base==null || base.isBlank()) return false;
        return url!=null && url.startsWith(base.replaceAll("/+$","")+"/api/v1/images/");
    }
    Path imageDirectory() { return Path.of(System.getProperty("user.dir"),"uploads","images"); }

    private BufferedImage decode(byte[] bytes,String name) {
        try(var stream=ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers=ImageIO.getImageReaders(stream);if(!readers.hasNext()) throw new IOException();
            var reader=readers.next();
            try {
                reader.setInput(stream);int w=reader.getWidth(0),h=reader.getHeight(0);
                if(w<1 || h<1 || w>8000 || h>8000 || (long)w*h>32_000_000) throw new IOException();
                var param=reader.getDefaultReadParam();int step=Math.max(1,(int)Math.ceil(Math.max(w,h)/1024.0));param.setSourceSubsampling(step,step,0,0);
                return reader.read(0,param);
            } finally { reader.dispose(); }
        } catch(Exception e) { throw new BusinessException("所选商品图片格式无法用作外观参考，请补充 PNG/JPG 图片："+name); }
    }
    private byte[] png(BufferedImage image,String name) {
        try { var output=new ByteArrayOutputStream();ImageIO.write(image,"png",output);return output.toByteArray(); }
        catch(IOException e) { throw new BusinessException("商品理解参考图转换失败："+name); }
    }

    private BufferedImage productViews(List<BufferedImage> views) {
        if(views.size()==1) return views.get(0);
        BufferedImage tile=new BufferedImage(1024,1024,BufferedImage.TYPE_INT_RGB);Graphics2D g=tile.createGraphics();
        try {
            g.setColor(Color.WHITE);g.fillRect(0,0,1024,1024);g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            for(int i=0;i<views.size();i++) {
                BufferedImage view=views.get(i);int x=i==0?0:704,y=i==0?0:(i-1)*(1024/(views.size()-1));
                int areaW=i==0?704:320,areaH=i==0?1024:1024/(views.size()-1);
                double scale=Math.min((areaW-16.0)/view.getWidth(),(areaH-16.0)/view.getHeight());int w=(int)(view.getWidth()*scale),h=(int)(view.getHeight()*scale);
                g.drawImage(view,x+(areaW-w)/2,y+(areaH-h)/2,w,h,null);
            }
        } finally { g.dispose(); }
        return tile;
    }

    private byte[] sheet(List<ProductGroupImage> photos) {
        int columns=Math.min(3,photos.size()),rows=(photos.size()+columns-1)/columns;
        int width=1536,height=rows==1?1024:2048;BufferedImage board=new BufferedImage(width,height,BufferedImage.TYPE_INT_RGB);Graphics2D g=board.createGraphics();
        try {
            g.setColor(Color.WHITE);g.fillRect(0,0,width,height);g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            int cellW=width/columns,cellH=height/rows;
            for(int i=0;i<photos.size();i++) {
                int x=i%columns*cellW,y=i/columns*cellH;ProductGroupImage group=photos.get(i);BufferedImage photo=group.image();
                g.setColor(new Color(35,55,65));g.setFont(new Font(Font.SANS_SERIF,Font.BOLD,30));g.drawString(group.referenceId(),x+16,y+38);
                int captionHeight=drawInstanceCaption(g,group.instanceRefs(),x+16,y+61,cellW-32);
                int photoTop=54+captionHeight;
                double scale=Math.min((cellW-32.0)/photo.getWidth(),(cellH-photoTop-16.0)/photo.getHeight());int w=(int)(photo.getWidth()*scale),h=(int)(photo.getHeight()*scale);
                g.drawImage(photo,x+(cellW-w)/2,y+photoTop+(cellH-photoTop-16-h)/2,w,h,null);
            }
        } finally { g.dispose(); }
        try { var output=new ByteArrayOutputStream();ImageIO.write(board,"png",output);return output.toByteArray(); }
        catch(IOException e) { throw new BusinessException("商品外观参考图无法生成"); }
    }

    private int drawInstanceCaption(Graphics2D graphics,List<String> refs,int x,int y,int width) {
        graphics.setFont(new Font(Font.SANS_SERIF,Font.PLAIN,19));
        var metrics=graphics.getFontMetrics();
        String prefix="×"+refs.size()+"  ";
        String line=prefix;
        int lines=1;
        for(String ref:refs) {
            String next=line+ref+" ";
            if(metrics.stringWidth(next)>width) {
                graphics.drawString(line,x,y+(lines-1)*22);
                line=ref+" ";lines++;
            } else line=next;
        }
        graphics.drawString(line,x,y+(lines-1)*22);
        return 10+lines*22;
    }

}
