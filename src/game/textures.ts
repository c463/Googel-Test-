import * as THREE from 'three';

/**
 * Procedural CanvasTexture generators (zero external files, zero 404s).
 */

export function createRunwayTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark weathered asphalt base
  ctx.fillStyle = '#313740';
  ctx.fillRect(0, 0, w, h);

  // Subtle asphalt aggregate grain
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const v = 38 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle longitudinal tire wear bands
  ctx.fillStyle = 'rgba(18, 22, 28, 0.24)';
  ctx.fillRect(0, h * 0.36, w, h * 0.08);
  ctx.fillRect(0, h * 0.56, w, h * 0.08);

  // Crisp edge lines (left & right edges of runway width)
  ctx.fillStyle = '#e5e9f0';
  ctx.fillRect(0, 12, w, 11);
  ctx.fillRect(0, h - 23, w, 11);

  // Repeating dashed centerline (one dash per tile -> ~25m dash, ~25m gap)
  ctx.fillRect(64, h / 2 - 5, 256, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(36, 1); // 2000m / 36 = ~55m per tile (zero stretching!)
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createRunwayDesignatorTexture(label: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'bold 148px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createGrassBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 6500; i++) {
    const v = 90 + Math.floor(Math.random() * 75);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(6, 12, 20, 0.58)');
  grad.addColorStop(0.55, 'rgba(6, 12, 20, 0.24)');
  grad.addColorStop(1, 'rgba(6, 12, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createCallsignSprite(text: string, colorHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(11, 22, 34, 0.85)';
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 3;
  const r = 12;
  ctx.beginPath();
  ctx.moveTo(16 + r, 10);
  ctx.lineTo(240 - r, 10);
  ctx.quadraticCurveTo(240, 10, 240, 10 + r);
  ctx.lineTo(240, 54 - r);
  ctx.quadraticCurveTo(240, 54, 240 - r, 54);
  ctx.lineTo(16 + r, 54);
  ctx.quadraticCurveTo(16, 54, 16, 54 - r);
  ctx.lineTo(16, 10 + r);
  ctx.quadraticCurveTo(16, 10, 16 + r, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(8, 2, 1);
  return sprite;
}
