"""Pasa los horneados hdr_*.hdr a luz_*.png (sRGB, 8 bits) con tramado para que los tonos oscuros no hagan bandas.
Cada mapa se divide por su ganancia K, que va como «Emission Strength» en los materiales B_ de Blender. Uso: python preparar_luz.py"""
import sys
import numpy as np
from PIL import Image

def leer_hdr(ruta):
    d = open(ruta, 'rb').read()
    i = d.index(b'\n\n') + 2
    j = d.index(b'\n', i)
    _, h, _, w = d[i:j].split()
    h, w, p = int(h), int(w), j + 1
    out = np.empty((h, 4, w), np.uint8)
    for y in range(h):
        p += 4  # cabecera RLE de la fila
        for c in range(4):
            x, fila = 0, bytearray()
            while x < w:
                n = d[p]
                if n > 128:
                    fila += d[p + 1:p + 2] * (n - 128); x += n - 128; p += 2
                else:
                    fila += d[p + 1:p + 1 + n]; x += n; p += 1 + n
            out[y, c] = np.frombuffer(fila, np.uint8)
    esc = np.ldexp(1.0, out[:, 3].astype(int) - 136).astype(np.float32)
    return np.stack([out[:, c] * esc for c in range(3)], -1)

rng = np.random.default_rng(1)
for nom in sys.argv[1:] or ('muros', 'muebles', 'piso'):
    a = leer_hdr(f'hdr_{nom}.hdr')
    a = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)  # Blender guarda la imagen flotante ya en sRGB
    luz = a.max(-1)
    k = round(float(np.clip(np.percentile(luz[luz > 0], 99.7), 0.05, 2.0)), 3)
    a = np.clip(a / k, 0, 1)
    s = np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055) * 255
    s += rng.random(s.shape[:2])[..., None] - rng.random(s.shape[:2])[..., None]  # tramado triangular
    Image.fromarray(np.clip(np.rint(s), 0, 255).astype(np.uint8)).save(f'luz_{nom}.png')
    print(nom, a.shape, 'K =', k, 'mediana', round(float(np.median(luz[luz > 0])), 4))
