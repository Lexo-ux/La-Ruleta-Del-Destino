/**
 * Curated Discord-ready wheel presets ("Mazos del Destino") and custom saved-wheel storage.
 */

const SAVED_WHEELS_KEY = 'ruleta_del_destino_saved_wheels_v1';

export const PRESET_DECKS = [
  {
    id: 'gaming-night',
    name: '¿Qué jugamos hoy?',
    category: 'Gaming',
    description: 'Decide en segundos el próximo juego con el squad.',
    mode: 'classic',
    options: [
      { label: 'Valorant', weight: 2 },
      { label: 'Minecraft', weight: 2 },
      { label: 'League of Legends', weight: 1 },
      { label: 'Lethal Company', weight: 2 },
      { label: 'Rocket League', weight: 1 },
      { label: 'Among Us', weight: 1 },
    ],
  },
  {
    id: 'voice-dares',
    name: 'Retos de Voz',
    category: 'Fiesta',
    description: 'Castigos divertidos para noches en canal de voz.',
    mode: 'dramatic',
    options: [
      { label: 'Cantar 15 segundos', weight: 2 },
      { label: 'Hablar con acento 5 min', weight: 2 },
      { label: 'Cambiar foto de perfil 24h', weight: 1 },
      { label: 'Imitar a alguien del chat', weight: 2 },
      { label: 'Contar una anécdota épica', weight: 2 },
      { label: '¡Te salvaste!', weight: 1 },
    ],
  },
  {
    id: 'community-giveaway',
    name: 'Sorteo del Servidor',
    category: 'Comunidad',
    description: 'Premios con probabilidades ajustadas (VIP y premios raros).',
    mode: 'dramatic',
    options: [
      { label: 'Nitro 1 Mes', weight: 1 },
      { label: 'Rol VIP 7 Días', weight: 2 },
      { label: 'Elegir música del canal', weight: 3 },
      { label: 'Giro Extra', weight: 2 },
      { label: 'Mención Honorífica', weight: 3 },
      { label: 'Premio Misterioso', weight: 1 },
    ],
  },
  {
    id: 'battle-royale-squad',
    name: 'Supervivencia del Squad',
    category: 'Torneo',
    description: 'Elimina uno a uno hasta coronar al último sobreviviente.',
    mode: 'royale',
    options: [
      { label: 'Jugador 1', weight: 1 },
      { label: 'Jugador 2', weight: 1 },
      { label: 'Jugador 3', weight: 1 },
      { label: 'Jugador 4', weight: 1 },
      { label: 'Jugador 5', weight: 1 },
      { label: 'Jugador 6', weight: 1 },
    ],
  },
  {
    id: 'movie-night',
    name: 'Noche de Películas',
    category: 'Cine',
    description: 'Elige el género sin discutir media hora en el catálogo.',
    mode: 'classic',
    options: [
      { label: 'Ciencia Ficción', weight: 2 },
      { label: 'Terror Psicológico', weight: 1 },
      { label: 'Comedia', weight: 2 },
      { label: 'Anime / Animación', weight: 2 },
      { label: 'Thriller', weight: 2 },
      { label: 'Acción Clásica', weight: 1 },
    ],
  },
  {
    id: 'oracle-yes-no',
    name: 'Oráculo Rápido',
    category: 'Decisión',
    description: 'Deja que el destino responda tus dudas al instante.',
    mode: 'classic',
    options: [
      { label: '¡Sí, sin dudarlo!', weight: 3 },
      { label: 'Ni lo pienses', weight: 3 },
      { label: 'Hazlo bajo tu riesgo', weight: 2 },
      { label: 'Gira una vez más', weight: 1 },
    ],
  },
];

export function loadSavedWheels() {
  try {
    const raw = window.localStorage.getItem(SAVED_WHEELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Array.isArray(item.options) &&
          item.options.length > 0
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function persistSavedWheels(wheels) {
  try {
    window.localStorage.setItem(SAVED_WHEELS_KEY, JSON.stringify(wheels.slice(0, 12)));
  } catch {
    // Ignore storage quota errors inside sandboxed iframes
  }
}
