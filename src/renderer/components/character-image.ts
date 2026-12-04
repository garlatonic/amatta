// Each drawing uses the same small palette so the silhouette stays readable on the desktop.
const sprites = [
  [ // Cat
    '   ##          ##   ',
    '   #o#        #o#   ',
    '   #pp##    ##pp#   ',
    '   #pooo####ooop#   ',
    '  #ooossoooossooo#  ',
    ' #ooooooossooooooo# ',
    ' #oooooooooooooooo# ',
    '#oooeeooooooooeeooo#',
    '#oooe.ooooooooe.ooo#',
    '#oppoollllllllooppo#',
    ' #oooolllnnllloooo# ',
    '  #ooooollllloooo#  ',
    '  #oooooossoooooo#  ',
    '  #ooooollllooooo#  ',
    '  #oosoolllloosoo#  ',
    '   #oosollllosoo#   ',
    '   #oooo####oooo#   ',
    '    ####    ####    ',
  ],
  [ // Rabbit
    '     ##      ##     ',
    '    #oo#    #oo#    ',
    '    #op#    #po#    ',
    '    #op#    #po#    ',
    '    #op#    #po#    ',
    '    #oo######oo#    ',
    '   #ooooollooooo#   ',
    '  #oooooolloooooo#  ',
    ' #oooooooooooooooo# ',
    ' #oooeeooooooeeooo# ',
    '#ooooe.ooooooe.oooo#',
    '#oppooolllllloooppo#',
    ' #ooooollnnllooooo# ',
    '  #ooooollooooooo#  ',
    '   #ooollllllooo#   ',
    '   #osoollllooso#   ',
    '  #ooooollllooooo#  ',
    '  #ooooo####ooooo#  ',
    '   #####    #####   ',
  ],
  [ // Frog
    '    ###      ###    ',
    '   #loo#    #ool#   ',
    '  #loooo####ooool#  ',
    '  #oeeooooooooeeo#  ',
    '  #oe.ooooooooe.o#  ',
    ' #oooooooooooooooo# ',
    '#ooppoollllllooppoo#',
    '#ooooollllllllooooo#',
    ' #ooooonnnnnnooooo# ',
    '  #oooolllllloooo#  ',
    '   #sooollllooos#   ',
    '  #oooooolloooooo#  ',
    ' #ooo#oolllloo#ooo# ',
    ' #oo#oolllllloo#oo# ',
    '  ##sooollllooos##  ',
    ' #oooooo####oooooo# ',
    '  ######    ######  ',
  ],
];

const coats = [
  { o: '#e7a469', s: '#c67b53', l: '#ffe8bf' },
  { o: '#a8c8a4', s: '#7a9d80', l: '#eff1c9' },
  { o: '#b9abd4', s: '#9284b6', l: '#efe7fa' },
  { o: '#a2c5d5', s: '#749cab', l: '#e2f1ed' },
  { o: '#ead7b3', s: '#bfa988', l: '#fff2d9' },
  { o: '#d9959b', s: '#b67485', l: '#ffe2d4' },
];

function palette(coat: typeof coats[number]): Record<string, string> {
  return { ...coat, '#': '#403a41', e: '#302d37', '.': '#fff9e9', n: '#734953', p: '#e59a93' };
}

function drawCharacter(index: number) {
  const sprite = sprites[Math.floor(index / coats.length)];
  const colors = palette(coats[index % coats.length]);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('캐릭터를 그리지 못했어요.');
  const top = Math.floor((24 - sprite.length) / 2);
  sprite.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = colors[row[x]];
      if (color) {
        context.fillStyle = color;
        context.fillRect((x + 2) * 4, (y + top) * 4, 4, 4);
      }
    }
  });
  return canvas.toDataURL('image/png');
}

export function generateCharacter(previous: string | null) {
  const count = sprites.length * coats.length;
  const index = Math.floor(Math.random() * count);
  const image = drawCharacter(index);
  return image === previous ? drawCharacter((index + 1) % count) : image;
}

// Saved pets from earlier versions contain only a PNG. Match the original pixels,
// since different browser versions can encode the same drawing differently.
function matchCharacter(image: HTMLImageElement) {
  if (image.naturalWidth !== 96 || image.naturalHeight !== 96) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(image, 0, 0);
  const pixels = new DataView(context.getImageData(0, 0, 96, 96).data.buffer);
  for (const [species, sprite] of sprites.entries()) {
    const top = Math.floor((24 - sprite.length) / 2);
    const sampleY = sprite.findIndex(line => line.includes('o'));
    const sampleX = sprite[sampleY].indexOf('o');
    const fur = pixels.getUint32(((top + sampleY) * 4 * 96 + (2 + sampleX) * 4) * 4);
    const coat = coats.find(candidate => Number.parseInt(candidate.o.slice(1) + 'ff', 16) === fur);
    if (!coat) continue;
    const colors = palette(coat);
    const values = Object.fromEntries(Object.entries(colors).map(([key, hex]) => [key, Number.parseInt(hex.slice(1) + 'ff', 16)]));
    let matches = true;
    for (let y = 0; matches && y < 96; y++) {
      const line = sprite[Math.floor(y / 4) - top];
      for (let x = 0; x < 96; x++) {
        const key = line?.[Math.floor(x / 4) - 2];
        if (pixels.getUint32((y * 96 + x) * 4) !== (values[key] ?? 0)) {
          matches = false;
          break;
        }
      }
    }
    if (matches) return { species, sprite, colors };
  }
  return null;
}

// Row numbers within the three original drawings where articulated parts meet.
const anatomy = [
  { earRows: 4, eyes: 7, neck: 12 }, // cat
  { earRows: 6, eyes: 9, neck: 14 }, // rabbit
  { earRows: 2, eyes: 3, neck: 10 }, // frog
];
const raisedPaw = [' ## ', '#oo#', '#pp#', ' #o#', '  # '];

export function generatedCharacterSheet(image: HTMLImageElement): string | null {
  const pet = matchCharacter(image);
  if (!pet) return null;
  const { species, sprite, colors } = pet;
  const { earRows, eyes, neck } = anatomy[species];
  const canvas = document.createElement('canvas');
  canvas.width = 6 * 24;
  canvas.height = 4 * 24;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const top = Math.floor((24 - sprite.length) / 2);
  // Draw the feet first so the lowering chin overlaps the chest during a nod.
  const lines = sprite.map((pixels, y) => ({ pixels, y }));
  const backToFront = [...lines.slice(neck), ...lines.slice(0, neck)];
  for (let pose = 0; pose < 4; pose++) {
    for (let frame = 0; frame < 6; frame++) {
      const originX = frame * 24 + 2;
      const originY = pose * 24 + top;
      const paint = (x: number, y: number, key: string) => {
        if (!colors[key]) return;
        context.fillStyle = colors[key];
        context.fillRect(originX + x, originY + y, 1, 1);
      };
      const nod = pose === 2 ? [1, 0, 1, 2, 1, 0][frame] : 0;
      // Working pets look from side to side while their feet stay planted.
      const headX = pose === 3 ? [0, -1, -1, 0, 1, 1][frame] : 0;
      const ear = pose === 1 ? [1, 0, 2, 1, 2, 0][frame] : [0, 1, 2, 1, 0, 0][frame];
      const blink = pose === 0 ? [0, 0, 0, 1, 2, 0][frame] : pose === 2 ? [1, 0, 1, 2, 1, 0][frame] : 0;
      for (const { pixels, y } of backToFront) {
        for (let x = 0; x < pixels.length; x++) {
          let key = pixels[x];
          let dx = 0;
          if (y < earRows && x >= 10) dx = -Math.floor(ear * (earRows - 1 - y) / (earRows - 1));
          if (key === 'e' || key === '.') {
            if (blink && y === eyes) key = 'o';
            else if (blink === 2 && key === '.') key = 'e';
          }
          const head = y < neck;
          paint(x + dx + (head ? headX : 0), y + (head ? nod : 0), key);
        }
      }
      if (pose === 1 && frame < 5) {
        const lift = [1, 0, 3, 1, 2][frame];
        raisedPaw.forEach((line, y) => {
          for (let x = 0; x < line.length; x++) paint(16 + x, neck - lift + y, line[x]);
        });
      }
    }
  }
  return canvas.toDataURL('image/png');
}

function imageMime(bytes: Uint8Array) {
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte)) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const header = String.fromCharCode(...bytes);
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
  throw new Error('PNG, JPG 또는 WebP로 다시 저장하세요.');
}

export async function importCharacter(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error('파일 용량을 8MB 이하로 줄여 주세요.');
  const readError = '파일을 읽지 못했어요. 이미지를 다시 선택하세요.';
  const header = await file.slice(0, 12).arrayBuffer().catch(() => { throw new Error(readError); });
  const mime = imageMime(new Uint8Array(header));
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(readError));
    reader.onerror = () => reject(new Error(readError));
    reader.readAsDataURL(new Blob([file], { type: mime }));
  });
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('이미지를 열지 못했어요. 다른 파일을 선택하세요.'));
    image.src = source;
  });
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height) throw new Error('이미지 크기를 확인할 수 없어요. 다른 파일을 선택하세요.');
  if (width * height > 24_000_000) throw new Error('해상도를 2,400만 화소 이하로 줄여 주세요.');
  const scale = Math.min(128 / width, 128 / height, 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이미지를 위젯 크기에 맞추지 못했어요.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
