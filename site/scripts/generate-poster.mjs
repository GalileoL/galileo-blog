import { writeFile } from 'node:fs/promises';
import { fieldBounds, fieldDefaults, surfaceHeight } from '../src/lib/surface.ts';

const width = 900;
const height = 650;
const scale = 52;
const groundHeight = -1.65;
const phase = 0;
const lineCount = 57;
const yaw = Math.atan2(8, 11);
const tilt = Math.atan2(8, Math.hypot(8, 11));

function project(x, y, z) {
  const horizontal = x * Math.cos(yaw) - z * Math.sin(yaw);
  const depth = x * Math.sin(yaw) + z * Math.cos(yaw);
  return [
    (width / 2 + scale * horizontal).toFixed(1),
    (height / 2 - scale * (y * Math.cos(tilt) - depth * Math.sin(tilt))).toFixed(1),
  ].join(',');
}

function layer(lines) {
  return lines.map((points) => `<path d="M${points.join('L')}"/>`).join('\n');
}

const ground = [];
for (let coordinate = -6; coordinate <= 6; coordinate++) {
  ground.push([project(coordinate, groundHeight, -6), project(coordinate, groundHeight, 6)]);
  ground.push([project(-6, groundHeight, coordinate), project(6, groundHeight, coordinate)]);
}

const colors = ['#486b38', '#699047', '#8db64d', '#b4d96a', '#d2ee9c'];
const waves = colors.map(() => []);
for (let index = 0; index < lineCount; index++) {
  const fixed = -fieldBounds + 2 * fieldBounds * index / (lineCount - 1);
  for (const axis of ['x', 'z']) {
    let last;
    let lastY;
    for (let sample = 0; sample < lineCount; sample++) {
      const variable = -fieldBounds + 2 * fieldBounds * sample / (lineCount - 1);
      const x = axis === 'x' ? variable : fixed;
      const z = axis === 'z' ? variable : fixed;
      const y = surfaceHeight(x, z, phase, fieldDefaults);
      const point = project(x, y, z);
      if (last !== undefined) {
        const normalized = ((lastY + y) / (2 * fieldDefaults.amplitude) + 1) / 2;
        const band = Math.max(0, Math.min(colors.length - 1, Math.floor(normalized * colors.length)));
        waves[band].push(`M${last}L${point}`);
      }
      last = point;
      lastY = y;
    }
  }
}

const markers = [-1, 1].map((side) => {
  const [x, y] = project(side * fieldDefaults.separation / 2, groundHeight, 0).split(',');
  return `<ellipse cx="${x}" cy="${y}" rx="7" ry="3.6"/>`;
}).join('\n');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>Wireframe interference field</title>
<defs><radialGradient id="ground"><stop stop-color="#293724"/><stop offset="1" stop-color="#191f18"/></radialGradient></defs>
<path d="M0 0h${width}v${height}H0z" fill="url(#ground)"/>
<g fill="none" stroke="#424e39" stroke-width="1">${layer(ground)}</g>
<g fill="none" stroke="#d4f18a" stroke-width="1.5">${markers}</g>
<g fill="none" stroke-width="1.25" stroke-linecap="round">
${waves.map((segments, band) => `<path stroke="${colors[band]}" d="${segments.join('')}"/>`).join('\n')}
</g>
</svg>\n`;

await writeFile(new URL('../public/media/interference.svg', import.meta.url), svg);
