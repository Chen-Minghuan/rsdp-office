在同一份核对 JSON 的每个已选商品 items 条目中，另外返回 visibility 和 resultBbox1000。只定位图1实际成图像素，不要照抄图2或商品板的位置。
沿图2的 F 实例和相邻关系核对图1中的商品。每个已选 F 仅返回一次，同款不同实例不要合并，不得为多生成的家具分配 F。
若商品身份及可见范围都明确，visibility 为 VISIBLE，resultBbox1000 为 [左,上,右,下] 四个整数，按图1左上角为原点，横纵分别归一化到 0～1000。紧贴该件商品可见部分，不含阴影、周边物体、装饰或被遮挡的推测区域。
完全遮挡、出画、未生成或无法可靠区分时 visibility 分别为 OCCLUDED、OUTSIDE、MISSING 或 UNCERTAIN，resultBbox1000 为 null，不得猜测。逐件 reason 尽量简短。
