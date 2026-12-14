"""Deterministic preprocessing solely for reading the original menu pixels."""
from PIL import Image, ImageOps
import sys
with Image.open(sys.argv[1]) as source:
    image = ImageOps.autocontrast(source.convert('L'))
    # BlueBell prints light text over a dark photograph. Read the same pixels
    # at two scales so small units can be verified without guessing characters.
    scale = {"enhanced": 2, "inverse": 2, "inverse-large": 2.5}
    mode = sys.argv[3] if len(sys.argv) > 3 else "enhanced"
    size = tuple(round(n * scale[mode]) for n in image.size)
    image = image.resize(size, Image.Resampling.LANCZOS)
    if mode.startswith("inverse"):
        image = ImageOps.invert(image)
    image.save(sys.argv[2])
