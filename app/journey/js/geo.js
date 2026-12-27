const RAD = Math.PI / 180;

export function mercY(lat) {
  return -Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD;
}

export function invMercY(y) {
  return (2 * Math.atan(Math.exp(-y * RAD)) - Math.PI / 2) / RAD;
}

export function project(lon, lat) {
  return [lon, mercY(lat)];
}

export function decode(deltas, q) {
  const out = [];
  let x = 0, y = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    x += deltas[i];
    y += deltas[i + 1];
    out.push([x / q, mercY(y / q)]);
  }
  return out;
}

export function pathData(lines, closed) {
  let d = '';
  for (const line of lines) {
    if (line.length < 2) continue;
    d += 'M' + line.map((p) => p[0].toFixed(4) + ' ' + p[1].toFixed(4)).join('L');
    if (closed) d += 'Z';
  }
  return d;
}

export function screenPath(points, view) {
  if (points.length < 2) return '';
  return 'M' + points.map((p) => {
    const s = view.toScreen(p);
    return s[0].toFixed(1) + ' ' + s[1].toFixed(1);
  }).join('L');
}

export function bboxOf(points) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

export function lonLatBox(b) {
  const [a, c] = [project(b[0], b[1]), project(b[2], b[3])];
  return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])];
}

export function interpolateZoom(p0, p1) {
  const rho = 1.4, rho2 = rho * rho, rho4 = rho2 * rho2;
  const [ux0, uy0, w0] = p0, [ux1, uy1, w1] = p1;
  const dx = ux1 - ux0, dy = uy1 - uy0, d2 = dx * dx + dy * dy;
  if (d2 < 1e-12) {
    const S = Math.log(w1 / w0) / rho;
    return { S: Math.abs(S), at: (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)] };
  }
  const d1 = Math.sqrt(d2);
  const b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1);
  const b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  const S = (r1 - r0) / rho;
  return {
    S,
    at: (t) => {
      const s = t * S;
      const c0 = Math.cosh(r0);
      const u = (w0 / (rho2 * d1)) * (c0 * Math.tanh(rho * s + r0) - Math.sinh(r0));
      return [ux0 + u * dx, uy0 + u * dy, (w0 * c0) / Math.cosh(rho * s + r0)];
    },
  };
}

export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
