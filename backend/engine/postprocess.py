from PIL import Image


def _center_crop_to_ratio(image: Image.Image, target_ratio: float) -> Image.Image:
    width, height = image.size
    source_ratio = width / height
    if abs(source_ratio - target_ratio) < 1e-4:
        return image
    if source_ratio > target_ratio:
        new_width = max(1, int(round(height * target_ratio)))
        left = (width - new_width) // 2
        return image.crop((left, 0, left + new_width, height))
    new_height = max(1, int(round(width / target_ratio)))
    top = (height - new_height) // 2
    return image.crop((0, top, width, top + new_height))


def _quantize_rgb(image: Image.Image, colors: int) -> Image.Image:
    """Flatten soft gradients and anti-aliasing into a crisp pixel-art palette."""
    alpha = image.getchannel("A")
    rgb = image.convert("RGB").quantize(
        colors=max(2, int(colors)),
        method=Image.Quantize.MEDIANCUT,
        dither=Image.Dither.NONE,
    ).convert("RGB")
    if alpha.getextrema()[0] < 255:
        rgb.putalpha(alpha)
    return rgb


def downscale_nearest(image: Image.Image, width: int, height: int) -> Image.Image:
    """Crop to the target aspect, then hard-downscale so pixels stay crisp."""
    width = max(1, int(width))
    height = max(1, int(height))
    cropped = _center_crop_to_ratio(image.convert("RGBA"), width / height)
    return cropped.resize((width, height), Image.NEAREST)


def finish_pixel_art(image: Image.Image, width: int, height: int) -> Image.Image:
    """Land on a clean pixel grid and flatten colours for crisp pixel art.

    Large canvases (>= 384px on the long edge) snap to a half-resolution pixel
    grid and are then nearest-upscaled, so pixels read as intentional 2px blocks
    instead of soft SDXL gradients. Colours are quantized without dithering to
    remove anti-aliasing haze.
    """
    width = max(1, int(width))
    height = max(1, int(height))
    long_edge = max(width, height)

    cropped = _center_crop_to_ratio(image.convert("RGBA"), width / height)
    pixel_scale = 2 if long_edge >= 384 else 1
    core_w = max(1, width // pixel_scale)
    core_h = max(1, height // pixel_scale)

    core = cropped.resize((core_w, core_h), Image.NEAREST)
    output = core.resize((width, height), Image.NEAREST) if pixel_scale > 1 else core

    colors = 20 if long_edge <= 64 else 24 if long_edge <= 128 else 32
    return _quantize_rgb(output, colors)
