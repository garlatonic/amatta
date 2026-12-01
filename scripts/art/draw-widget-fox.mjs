// Run with Node 22.12+ to redraw the bundled PNG. Coordinates are in 48px tiles.
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const tile = 48, columns = 6, poses = 4, width = tile * columns, height = tile * poses;
const rgba = Buffer.alloc(width * height * 4);
const colors = {
  ink: '442e36', umber: '945040', rust: 'cb693e', orange: 'ed914d',
  sun: 'ffb568', gold: 'ffce87', cream: 'fff0cf', shade: 'ebc6a5',
  blush: 'ec9690', blue: '347477', mint: '82c7af', eye: '342936',
};
const palette = Object.fromEntries(Object.entries(colors).map(([name, hex]) =>
  [name, Buffer.from(hex + 'ff', 'hex')]));

function drawFrame(row, frame) {
  function dot(x, y, color) {
    palette[color].copy(rgba, ((row * tile + y) * width + frame * tile + x) * 4);
  }
  // Fill along pixel centers, keeping every edge crisp at widget size.
  function polygon(color, points, dy = 0) {
    for (let y = 0; y < tile; y++) {
      const scan = y + 0.5 - dy, crossings = [];
      for (let i = 0; i < points.length; i += 2) {
        const j = (i + 2) % points.length;
        const [x1, y1] = [points[i], points[i + 1]];
        const [x2, y2] = [points[j], points[j + 1]];
        if ((y1 > scan) !== (y2 > scan)) crossings.push(x1 + (scan - y1) * (x2 - x1) / (y2 - y1));
      }
      crossings.sort((a, b) => a - b);
      for (let i = 0; i < crossings.length; i += 2) {
        for (let x = Math.ceil(crossings[i] - 0.5); x < crossings[i + 1] - 0.5; x++) dot(x, y, color);
      }
    }
  }
  function rect(color, x, y, w, h) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) dot(i, j, color);
  }
  const request = row === 1, nod = row === 2;
  const chin = nod ? [1, -1, 2, 3, 1, 0][frame] : request ? [-1, 1, -2, -1, -2, 0][frame] : 0;
  const tip = [
    [0, -2, -3, -1, 1, 0],  // idle
    [-2, 1, -4, -2, -3, 0], // request
    [0, -1, 1, 2, 1, 0],    // stop
    [0, -4, -7, -5, -1, 2], // working
  ][row][frame];

  // A curved brush tail swings from a fixed base behind the right haunch.
  polygon('ink', [23,39, 27,31, 32,30, 34,27+tip, 39,27+tip, 43,21+tip, 45,22+tip, 47,28+tip, 47,33+tip, 44,38, 39,42, 33,44, 26,44]);
  polygon('rust',[25,38, 30,32, 35,31+tip, 39,29+tip, 44,24+tip, 45,29+tip, 45,33+tip, 41,38, 35,41, 27,42]);
  polygon('orange',[28,37, 32,32, 37,31+tip, 43,26+tip, 44,30+tip, 42,35, 38,38, 32,40, 27,40]);
  polygon('cream',[34,30+tip, 39,28+tip, 44,23+tip, 45,28+tip, 45,32+tip, 43,35+tip, 42,31+tip, 39,34+tip, 39,31+tip, 36,33+tip]);

  // Planted hind paws and a small neckerchief, visible below the broad face.
  polygon('ink',[12,27, 26,26, 30,30, 33,35, 32,40, 30,42, 29,45, 21,45, 20,43, 17,45, 9,45, 9,42, 10,39, 9,35]);
  polygon('rust',[13,29, 25,28, 30,32, 31,37, 29,41, 26,42, 22,42, 18,40, 12,43, 11,41, 12,38, 11,35]);
  polygon('orange',[13,29, 24,29, 28,32, 28,37, 24,40, 20,40, 15,39, 12,41, 12,36]);
  polygon('cream',[14,31, 24,31, 23,36, 20,38, 18,37, 17,39, 14,36]);
  rect('umber',11,42,5,2); rect('umber',22,42,6,2);
  rect('rust',12,42,2,1); rect('rust',23,42,2,1);
  polygon('ink',[24,30, 32,30, 34,33, 31,33, 34,36, 29,35, 26,33]);
  polygon('blue',[25,31, 31,31, 32,32, 29,32, 31,34, 28,33]);
  polygon('blue',[10,28, 27,28, 28,31, 22,33, 16,36, 11,33]);
  polygon('mint',[11,29, 25,29, 22,31, 15,33, 12,32]);

  const head = (color, points) => polygon(color, points, chin);
  const left = request ? -1 : 0, right = !row && [1,2].includes(frame) ? 2 : 0;
  // Ears are articulated independently of the cheeks and muzzle.
  head('ink',[6,19, 5,13, 4,6+left, 6,4+left, 12,7+left, 16,12, 23,12, 29,6+right, 33,4+right, 34,6+right, 33,16, 31,20]);
  head('orange',[7,18, 6,7+left, 10,8+left, 15,13, 12,18]);
  head('orange',[23,14, 30,8+right, 32,7+right, 31,16, 27,19]);
  head('umber',[8,15, 7,9+left, 13,14, 12,17]);
  head('blush',[9,15, 8,11+left, 12,14, 11,16]);
  head('umber',[26,14, 31,9+right, 30,16, 27,17]);
  head('blush',[27,15, 30,12+right, 29,16, 27,17]);
  head('ink',[5,18, 10,13, 15,11, 21,11, 22,9, 24,11, 27,11, 26,13, 31,15, 34,19, 34,21, 36,22, 33,24, 35,25, 30,27, 28,30, 22,32, 13,32, 9,30, 7,28, 3,27, 5,25, 2,24, 4,21]);
  head('orange',[6,18, 11,14, 16,12, 21,12, 22,11, 23,12, 25,12, 24,14, 29,15, 32,18, 33,22, 31,25, 26,28, 19,30, 12,29, 7,26, 5,24]);
  head('sun',[7,18, 12,14, 17,13, 19,13, 16,15, 12,16, 9,19]);
  head('rust',[30,16, 33,19, 33,22, 29,24, 30,21]);
  head('shade',[4,24, 10,24, 16,26, 21,26, 27,24, 34,22, 32,25, 33,25, 28,27, 27,29, 21,31, 14,31, 9,29, 8,27, 5,26, 7,25]);
  head('cream',[4,23, 9,22, 13,24, 16,25, 20,25, 26,23, 32,22, 30,24, 33,24, 27,26, 25,28, 21,30, 15,30, 11,28, 10,27, 6,26, 8,25]);
  rect('blush',6,24+chin,3,1); rect('blush',26,24+chin,3,1);
  const blink = nod ? [1,0,1,2,1,0][frame] : row === 0 ? [0,0,0,1,2,0][frame] : 0;
  const look = !row && frame >= 2 && frame <= 4 ? 1 : 0;
  for (const x of [10+look,23+look]) {
    const y = 20+chin;
    if (blink === 2) {
      rect('eye',x,y+2,3,1); dot(x+3,y+1,'eye');
    } else {
      rect('eye',x,y+blink,3,4-blink*2);
      if (!blink) dot(x,y,'cream');
    }
  }
  rect('eye',16,25+chin,3,1); dot(17,26+chin,'eye');
  if (request && frame !== 5) {
    dot(17,28+chin,'umber');
    const paw = [0,3,-2,1,-2,3][frame];
    polygon('ink',[25,36, 27,32+paw, 29,29+paw, 32,29+paw, 34,31+paw, 33,34+paw, 29,38, 26,38]);
    polygon('sun',[26,36, 29,32+paw, 30,30+paw, 32,30+paw, 33,32+paw, 31,34+paw, 28,37]);
    rect('umber',30,31+paw,2,2);
  }
}

for (let row = 0; row < poses; row++) for (let col = 0; col < columns; col++) drawFrame(row, col);

function chunk(type, bytes) {
  const buffer = Buffer.alloc(bytes.length + 12);
  buffer.writeUInt32BE(bytes.length);
  buffer.write(type, 4);
  bytes.copy(buffer, 8);
  buffer.writeUInt32BE(crc32(buffer.subarray(4, -4)), buffer.length - 4);
  return buffer;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(width);
header.writeUInt32BE(height, 4);
header.set([8, 6], 8); // 8-bit RGBA
const stride = width * 4;
const rows = Buffer.alloc((stride + 1) * height);
for (let y = 0; y < height; y++) rgba.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
writeFileSync(new URL('../../src/renderer/assets/amatta-pet.png', import.meta.url), Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
]));
