import { getTheme } from './themes.js';
import { formatProbability } from './wheel-math.js';

/**
 * Generates a crisp, shareable PNG proclamation card styled to match the active theme (light or dark).
 */
export function downloadWinnerCard({
  label,
  color,
  probability,
  isChampion = false,
  themeId = 'imperial',
}) {
  const width = 960;
  const height = 520;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const theme = getTheme(themeId);
  const isLight = theme.appearance === 'light';
  const displayFont = theme.fontFamily;
  const lightAccent = theme.wheel.hubTextActive || '#c92a38';
  const lightSubtleInk = theme.id === 'candy' ? '#58476e' : '#5c4549';
  const lightTitleInk = theme.id === 'candy' ? '#251936' : '#231719';

  const bg = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    40,
    width * 0.5,
    height * 0.5,
    580
  );
  if (isLight) {
    if (theme.id === 'candy') {
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.65, '#fff4f7');
      bg.addColorStop(1, '#eaf8f5');
    } else {
      bg.addColorStop(0, '#fffaf2');
      bg.addColorStop(0.65, '#f4e7d8');
      bg.addColorStop(1, '#e8d4c3');
    }
  } else {
    bg.addColorStop(0, theme.wheel.rimStops[0]);
    bg.addColorStop(0.55, theme.wheel.rimStops[1]);
    bg.addColorStop(1, '#07090f');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Outer engraved frame
  ctx.strokeStyle = isLight ? lightAccent : theme.wheel.innerBezel;
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, width - 48, height - 48);

  ctx.strokeStyle = isLight ? 'rgba(92, 60, 72, 0.22)' : 'rgba(255, 232, 170, 0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(34, 34, width - 68, height - 68);

  // Top winner color accent bar
  ctx.fillStyle = color || theme.wheel.innerBezel;
  ctx.fillRect(24, 24, width - 48, 8);

  // Title kicker
  ctx.fillStyle = isLight ? lightAccent : theme.wheel.hubTextActive;
  ctx.font = `700 22px ${displayFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    isChampion ? 'LA RULETA DEL DESTINO · GRAN CAMPEÓN' : 'LA RULETA DEL DESTINO',
    width / 2,
    112
  );

  // Subtitle
  ctx.fillStyle = isLight ? lightSubtleInk : 'rgba(245, 235, 214, 0.74)';
  ctx.font = "500 18px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText(
    isChampion ? 'Último sobreviviente en pie' : 'El destino ha dictado sentencia',
    width / 2,
    158
  );

  // Winner Name
  let fontSize = 68;
  ctx.font = `700 ${fontSize}px ${displayFont}`;
  while (ctx.measureText(label).width > width - 150 && fontSize > 30) {
    fontSize -= 2;
    ctx.font = `700 ${fontSize}px ${displayFont}`;
  }
  ctx.fillStyle = isLight ? lightTitleInk : '#faf3e3';
  if (!isLight) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 14;
  }
  ctx.fillText(label, width / 2, 268);
  ctx.shadowBlur = 0;

  // Hairline divider
  ctx.strokeStyle = isLight ? lightAccent : theme.wheel.innerBezel;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(width * 0.34, 342);
  ctx.lineTo(width * 0.66, 342);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Metadata footer
  const probLabel =
    typeof probability === 'number' && Number.isFinite(probability)
      ? `Probabilidad: ${formatProbability(probability)}`
      : theme.name;
  ctx.fillStyle = isLight ? lightSubtleInk : 'rgba(245, 235, 214, 0.78)';
  ctx.font = "600 17px 'JetBrains Mono', monospace";
  ctx.fillText(`${probLabel}  ·  ${theme.name}`, width / 2, 396);

  const link = document.createElement('a');
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);
  link.download = `ruleta-ganador-${slug || 'resultado'}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  return true;
}
