
const paths = {
  rail: 'M3 18 8 7h5l-5 11 M11 18l5-11h5l-5 11 M4.5 14h13',
  grid: 'M3.5 3.5h6.7v6.7H3.5z M13.8 3.5h6.7v6.7h-6.7z M3.5 13.8h6.7v6.7H3.5z M13.8 13.8h6.7v6.7h-6.7z',
  send: 'm3 10 18-7-7 18-3.5-7.5L3 10z M10.5 13.5 21 3',
  swap: 'M4 7h15m-4-4 4 4-4 4 M20 17H5m4-4-4 4 4 4',
  agents: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M2.5 20v-2a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v2 M16 5.2a3 3 0 0 1 0 5.6 M21 20v-2a4 4 0 0 0-3.5-4',
  activity: 'M3 12h4l3-7 4 14 3-7h4',
  settings: 'M10 3h4l.7 2.7 1.6.9 2.7-.7 2 3.5-2 2v1.8l2 2-2 3.5-2.7-.7-1.6.9-.7 2.7h-4l-.7-2.7-1.6-.9-2.7.7-2-3.5 2-2v-1.8l-2-2 2-3.5 2.7.7 1.6-.9L10 3z M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0z',
  'chevron-right': 'm9 5 7 7-7 7', 'chevron-down': 'm6 9 6 6 6-6',
  wallet: 'M19.5 7.5H5a2 2 0 0 1 0-4h12.5v4 M4 7.5h15a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6 M21 11h-5a3 3 0 0 0 0 6h5 M16 14h.1',
  arrow: 'M4 12h15m-6-6 6 6-6 6', external: 'M13 4h7v7m0-7-9 9 M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',
  plus: 'M12 5v14M5 12h14', hash: 'M10 4l-3 16m10-16-3 16M4 9h16M3 15h16',
  shield: 'm12 3 7 3v5c0 4-2.6 7.4-7 10-4.4-2.6-7-6-7-10V6l7-3z m-3 9 2 2 4-4',
  close: 'm6 6 12 12M18 6 6 18', check: 'm5 12 4 4 10-10',
  copy: 'M8 8h11v12H8z M5 16H4V4h11v1',
  menu: 'M4 6h16M4 12h16M4 18h16',
  link: 'M10 14l4-4 M8.5 16.5l-1 1a3.5 3.5 0 0 1-5-5l4.4-4.4a3.5 3.5 0 0 1 5 0 M15.5 7.5l1-1a3.5 3.5 0 0 1 5 5l-4.4 4.4a3.5 3.5 0 0 1-5 0',
  search: 'M16 10a6 6 0 1 0-12 0 6 6 0 0 0 12 0z M14.5 14.5 20 20',
  spark: 'M12 2.8 14.5 9.5 21.2 12l-6.7 2.5-2.5 6.7-2.5-6.7L2.8 12l6.7-2.5L12 2.8z'
};
const logos = {
  bnb: 'M12 2 17.4 7.4 15.6 9.2 12 5.6 8.4 9.2 6.6 7.4z M2 12l1.8-1.8L5.6 12l-1.8 1.8z M18.4 12l1.8-1.8L22 12l-1.8 1.8z M12 22l-5.4-5.4 1.8-1.8 3.6 3.6 3.6-3.6 1.8 1.8z M10.2 12l1.8-1.8 1.8 1.8-1.8 1.8z',
  usdt: 'M5 5h14v2.4h-5.7v2.2c4 .2 6.7 1 6.7 2.3 0 1.2-2.7 2-6.7 2.2v5.5h-2.6v-5.5c-4-.2-6.7-1-6.7-2.2 0-1.3 2.7-2.1 6.7-2.3V7.4H5z M5.3 11.7c0 .7 3 1.3 6.7 1.3s6.7-.6 6.7-1.3-3-1.2-6.7-1.2-6.7.5-6.7 1.2z',
  cake: 'M8.2 9c-3.2-4.4-.6-7.8 1.9-5.5 1 1 1.4 3.2 1.8 4.3h.2c.4-1.1.8-3.3 1.8-4.3 2.5-2.3 5.1 1.1 1.9 5.5 3.3 1.4 4.8 3.4 4.8 6 0 4-3.3 6-8.6 6s-8.6-2-8.6-6c0-2.6 1.5-4.6 4.8-6z M9 14a1.3 1.3 0 1 0 0 2.6A1.3 1.3 0 0 0 9 14z M15 14a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
  usdc: 'M11.4 4.8h1.2v2.1c2 .2 3.1 1.3 3.1 2.8h-1.8c0-.8-.7-1.4-1.9-1.4s-1.7.5-1.7 1.2c0 .8.8 1.1 2 1.4 1.6.4 3.5.7 3.5 2.9 0 1.5-1.1 2.7-3.2 3v2.3h-1.2v-2.3c-2.1-.2-3.4-1.3-3.4-3h1.8c0 1 1 1.6 2.2 1.6s2-.5 2-1.4c0-.8-.7-1.1-2.1-1.4-1.6-.4-3.4-.8-3.4-2.9 0-1.5 1-2.5 2.9-2.8z M6 4a10 10 0 0 0 0 16l1-1.35a8.3 8.3 0 0 1 0-13.3z M18 4l-1 1.35a8.3 8.3 0 0 1 0 13.3l1 1.35A10 10 0 0 0 18 4z'
};
const cached = new Map();

export function paintIcons(root = document) {
  for (const node of root.querySelectorAll('[data-icon]:empty')) {
    const key = node.dataset.icon;
    if (!paths[key] && !logos[key]) continue;
    if (!cached.has(key)) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 72;
      const context = canvas.getContext('2d');
      context.scale(3, 3);
      context.lineJoin = context.lineCap = 'round';
      context.lineWidth = key === 'rail' ? 2.2 : 1.65;
      if (logos[key]) context.fill(new Path2D(logos[key]), 'evenodd');
      else context.stroke(new Path2D(paths[key]));
      cached.set(key, canvas.toDataURL());
    }
    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.style.maskImage = 'url("' + cached.get(key) + '")';
    node.setAttribute('aria-hidden', 'true');
    node.append(icon);
  }
}

export function drawNetwork(canvas) {
  if (!canvas) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio, 2);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const context = canvas.getContext('2d');
  context.scale(ratio, ratio);
  const size = Math.min(width * .30, height * .66);
  const cx = width * .772;
  const cy = height * .51;
  const tau = Math.PI * 2;
  const glow = context.createRadialGradient(cx, cy, 3, cx, cy, size * 1.39);
  glow.addColorStop(0, '#aee4662a');
  glow.addColorStop(.55, '#91bc4820');
  glow.addColorStop(1, '#6bbd4000');
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  context.lineWidth = .7;
  context.strokeStyle = '#b1d27f15';
  for (let j = 24; j < height; j += 23) {
    context.beginPath();
    context.moveTo(0, j);
    context.lineTo(width, j);
    context.stroke();
  }
  for (let i = 12; i < width; i += 23) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, height);
    context.stroke();
  }

  function point(a, b) {
    const spread = .68 + .20 * Math.cos(b);
    const x = spread * Math.cos(a);
    const flat = spread * Math.sin(a);
    const rise = .20 * Math.sin(b);
    const y = flat * .60 - rise * .80;
    const depth = flat * .80 + rise * .60;
    const perspective = 1.13 + depth * .14;
    return [
      cx + (x * .904 + y * .428) * size * perspective,
      cy + (-x * .428 + y * .904) * size * perspective,
      depth
    ];
  }
  function stroke(points, tint, opacity, blur = 0) {
    for (let i = 1; i < points.length; i++) {
      const last = points[i - 1];
      const next = points[i];
      context.strokeStyle = 'rgba(' + tint + ',' + (opacity * (.58 + .42 * (next[2] + .75))).toFixed(3) + ')';
      context.shadowColor = '#bdff69';
      context.shadowBlur = blur;
      context.beginPath();
      context.moveTo(last[0], last[1]);
      context.lineTo(next[0], next[1]);
      context.stroke();
    }
  }
  context.lineWidth = .72;
  for (let i = 0; i < 20; i++) {
    const b = i / 20 * tau;
    stroke(Array.from({ length: 81 }, (_, j) => point(j / 80 * tau, b)), '181,240,104', i % 5 === 0 ? .65 : .24, i % 5 === 0 ? 5 : 0);
  }
  for (let i = 0; i < 49; i++) {
    const a = i / 49 * tau;
    stroke(Array.from({ length: 25 }, (_, j) => point(a, j / 24 * tau)), '146,216,108', i % 4 === 0 ? .38 : .20);
  }

  const coreSize = size * .105;
  const bead = context.createRadialGradient(cx - coreSize / 3, cy - coreSize / 3, 0, cx, cy, coreSize);
  bead.addColorStop(0, '#e2ffb984');
  bead.addColorStop(.5, '#b9f57b3d');
  bead.addColorStop(1, '#5e8e1f04');
  context.fillStyle = bead;
  context.beginPath();
  context.arc(cx, cy, coreSize, 0, tau);
  context.fill();
  for (let i = 0; i < 27; i++) {
    const angle = i * 2.399963;
    const radial = size * (.43 + ((i * 37) % 53) / 79);
    const x = cx + Math.cos(angle) * radial * 1.22;
    const y = cy + Math.sin(angle) * radial * .63;
    const star = i % 7 === 0;
    context.fillStyle = star ? '#d5ffa2ba' : '#c9ed8266';
    context.shadowBlur = star ? 8 : 0;
    context.beginPath();
    context.arc(x, y, star ? 1.6 : .75, 0, tau);
    context.fill();
  }
  context.shadowBlur = 0;
  context.strokeStyle = '#c1e59b61';
  for (const [x, y] of [[cx - size, cy - size * .53], [cx + size * .81, cy + size * .54], [cx + size * .85, cy - size * .55]]) {
    context.beginPath();
    context.moveTo(x - 4, y);
    context.lineTo(x + 4, y);
    context.moveTo(x, y - 4);
    context.lineTo(x, y + 4);
    context.stroke();
  }
}
