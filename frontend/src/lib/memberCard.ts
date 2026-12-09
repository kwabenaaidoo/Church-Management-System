// Draws the printable card on a canvas, so preview, download and print are identical.
import QRCode from 'qrcode';

export interface CardData {
  churchName: string;
  logo: string | null;
  photo: string | null;
  name: string;
  memberId: string;
  department: string | null;
  payload: string;
}

const load = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

export async function drawMemberCard(data: CardData): Promise<string> {
  const W = 900;
  const H = 1420;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  await document.fonts.ready;
  const SANS = "'Figtree Variable', system-ui, sans-serif";
  const SERIF = "'Fraunces Variable', Georgia, serif";

  const fit = (text: string, y: number, size: number, family: string, weight: number, color: string, x = W / 2, max = W - 80) => {
    let s = size;
    do ctx.font = `${weight} ${s}px ${family}`;
    while (ctx.measureText(text).width > max && --s > 18);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y, max);
  };

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#352a5f';
  ctx.fillRect(0, 0, W, 210);
  ctx.fillStyle = '#e8b84b';
  ctx.fillRect(0, 210, W, 10);

  const logo = data.logo ? await load(data.logo) : null;
  if (logo) {
    const scale = Math.min(130 / logo.width, 130 / logo.height);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(40, 35, 140, 140, 20);
    ctx.fill();
    ctx.drawImage(logo, 110 - (logo.width * scale) / 2, 105 - (logo.height * scale) / 2, logo.width * scale, logo.height * scale);
  }
  const textX = logo ? 540 : W / 2;
  fit(data.churchName, 108, 54, SERIF, 600, '#ffffff', textX, logo ? 660 : W - 80);
  fit('MEMBER ATTENDANCE CARD', 156, 24, SANS, 600, '#e8b84b', textX);

  const photo = data.photo ? await load(data.photo) : null;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(330, 255, 240, 240, 28);
  ctx.fillStyle = '#eeebf6';
  ctx.fill();
  ctx.clip();
  if (photo) {
    const side = Math.min(photo.width, photo.height);
    ctx.drawImage(photo, (photo.width - side) / 2, (photo.height - side) / 2, side, side, 330, 255, 240, 240);
  } else {
    const initials = data.name.split(' ').filter(Boolean).map((p) => p[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('');
    fit(initials.toUpperCase(), 408, 96, SERIF, 600, '#46357f');
  }
  ctx.restore();

  fit(data.name, 565, 56, SERIF, 600, '#1c1830');
  fit(data.memberId, 618, 36, SANS, 700, '#46357f');
  fit(data.department ?? 'No department', 662, 30, SANS, 500, '#625d78');

  const qr = await load(await QRCode.toDataURL(data.payload, { errorCorrectionLevel: 'Q', margin: 4, width: 660 }));
  ctx.drawImage(qr!, 120, 690, 660, 660);
  fit('Present this card at the entrance', 1385, 26, SANS, 500, '#625d78');

  ctx.strokeStyle = '#d6d2e4';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);
  return canvas.toDataURL('image/png');
}

export function printImage(src: string) {
  const area = document.createElement('div');
  area.className = 'print-area';
  const img = document.createElement('img');
  img.alt = 'Member card';
  area.append(img);
  document.body.append(area);
  document.body.classList.add('printing');
  const done = () => {
    area.remove();
    document.body.classList.remove('printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  img.onload = () => window.print();
  img.src = src;
}
