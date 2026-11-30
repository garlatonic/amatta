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

function drawCharacter(index: number) {
  const sprite = sprites[Math.floor(index / coats.length)];
  const colors: Record<string, string> = {
    ...coats[index % coats.length], '#': '#403a41', e: '#302d37', '.': '#fff9e9', n: '#734953', p: '#e59a93',
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('캐릭터를 그릴 수 없습니다.');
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

function imageMime(bytes: Uint8Array) {
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte)) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const header = String.fromCharCode(...bytes);
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
  throw new Error('PNG, JPG 또는 WebP 이미지 파일을 선택하세요.');
}

export async function importCharacter(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error('8MB 이하의 이미지 파일을 선택하세요.');
  const mime = imageMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('이미지를 읽을 수 없습니다.'));
    reader.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
    reader.readAsDataURL(new Blob([file], { type: mime }));
  });
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('이미지를 열 수 없습니다. 다른 파일을 선택하세요.'));
    image.src = source;
  });
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height || width * height > 24_000_000) throw new Error('2400만 화소 이하의 이미지를 선택하세요.');
  const scale = Math.min(128 / width, 128 / height, 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이미지를 변환할 수 없습니다.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
