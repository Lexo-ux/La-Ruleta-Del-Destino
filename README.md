# La Ruleta Del Destino

Discord Activity interactiva para hacer sorteos, dinámicas y ruletas de decisiones dentro de tu servidor de Discord, construida con **Vite**, **Vanilla JS**, **HTML5 Canvas**, **CSS3**, **Web Audio API** y **`@discord/embedded-app-sdk`**.

## Características

- **100% compatible con la CSP de Discord:** sin CDNs externos, sin Google Fonts y sin imágenes ni audios remotos. Todo se renderiza localmente con CSS/SVG/Canvas, y los efectos de sonido (generados con ElevenLabs) se empaquetan con Vite y se sirven desde el mismo dominio.
- **Ruleta HiDPI en `<canvas>`:** renderizado nítido (`devicePixelRatio`), ajuste automático de texto para 2 hasta 30+ opciones, física de rebote en el puntero superior y cálculo exacto del ganador.
- **Gestión práctica de opciones:** agregar rápido con `Enter`, **edición en bloque** (`textarea` línea por línea), mezclar, eliminar individualmente, limpiar lista, modo eliminación automática y persistencia en `localStorage`.
- **Feedback visual y sonoro:** *tic* y fanfarria de victoria propios de cada tema, carga de energía, impactos anime con onomatopeyas, latido de suspenso, botón de silenciar, confeti en `<canvas>`, modal de ganador e historial de los últimos 5 resultados.
- **Detección automática de entorno:** funciona conectado a Discord (`frame_id` presente) o en **Modo Local** directamente desde cualquier navegador.

---

## 1. Instalación y configuración de `.env`

1. Instala las dependencias:

   ```bash
   npm install
   ```

2. Crea tu archivo `.env` a partir de `.env.example`:

   ```bash
   cp .env.example .env
   ```

3. Edita `.env` y coloca el **Application ID (Client ID)** de tu aplicación en el [Discord Developer Portal](https://discord.com/developers/applications):

   ```env
   VITE_DISCORD_CLIENT_ID=123456789012345678
   ```

4. Inicia el servidor de desarrollo local:

   ```bash
   npm run dev
   ```

   > Si abres la URL directamente en el navegador sin parámetros de Discord, la aplicación se iniciará automáticamente en **Modo Local**.

---

## 2. Probar dentro de Discord con `cloudflared`

La ruleta se comparte entre todos los participantes a través del endpoint **`/api/room`** de la propia app (una Vercel Function en `api/room.js`). Cada participante consulta la sala de su instancia de Discord (`instanceId`) varias veces por segundo, así que todos ven la misma ruleta, los mismos cambios y el mismo giro. No hace falta ningún servidor adicional ni URL Mappings extra.

En desarrollo, `npm run dev` ya sirve `/api/room` (con memoria local):

1. Terminal 1 — la app (puerto `5173`):

   ```bash
   npm run dev
   ```

2. Terminal 2 — túnel temporal de Cloudflare hacia Vite:

   ```bash
   cloudflared tunnel --url http://localhost:5173
   ```

3. Copia la URL `https://*.trycloudflare.com` que genera `cloudflared`.
4. En el **Discord Developer Portal** → tu aplicación → **Activities** → **URL Mappings**, mapea la ruta raíz `/` hacia tu URL de `trycloudflare.com` (sin `https://` ni barra final).
5. Abre un canal de voz y lanza **La Ruleta Del Destino**. La píldora superior debe decir **"En vivo · N en sala"**.

> Puedes probar la sincronización sin Discord abriendo `http://localhost:5173/?room=prueba` en dos pestañas.

### ¿Qué ruleta ve cada uno?

La ruleta compartida es la de **quien lanzó la actividad**: el primer participante que se conecta a la sala envía sus opciones guardadas y el servidor las adopta. Quienes se unen después reciben esa misma ruleta (no la suya local), y cualquier cambio o giro se refleja para todos. Mientras la sala no responde, la ruleta aparece atenuada y bloqueada para que nadie gire una ruleta privada.

---

## 3. Despliegue en Vercel

1. Importa el repositorio en [Vercel](https://vercel.com/) (preset **Vite**, build `npm run build`, salida `dist`). La carpeta `api/` se despliega sola como Vercel Function.
2. En **Environment Variables**, añade `VITE_DISCORD_CLIENT_ID` con tu Application ID de Discord.
3. Apunta el **URL Mapping** `/` de tu Discord Activity al dominio de **producción** (`tu-proyecto.vercel.app`). Ojo: Discord usa lo que esté en producción, es decir, la rama `main`.
4. *(Recomendado)* Instala **Upstash Redis** desde **Vercel → Storage / Marketplace** y conéctalo al proyecto. Si las variables `KV_REST_API_URL`/`KV_REST_API_TOKEN` (o `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`) existen, las salas se guardan ahí con escrituras atómicas. Sin Redis, se usa el **Runtime Cache** de Vercel, que funciona sin configuración pero es efímero.

### Solución de problemas: "cada persona ve una ruleta distinta"

- La píldora superior dice **"Sin conexión"** → `/api/room` no responde. Abre `https://tu-proyecto.vercel.app/api/room?id=prueba` en el navegador: debe devolver un JSON con `state`.
- Asegúrate de que los cambios están en **producción** (rama `main`); los despliegues *preview* no los usa Discord.
- Todos deben estar en la **misma instancia** de la actividad: los demás deben pulsar **"Unirse"** a la actividad que ya está en curso en el canal de voz, no lanzar una nueva.

## Efectos de sonido

Los sonidos viven en `src/assets/sfx/` y se detectan solos (`src/utils/sfx-manifest.js`). Convención de nombres:

- Compartidos: `ui-click`, `launch`, `launch-dramatic`, `impact`, `heartbeat`, `charge-loop`, `champion`.
- Por tema: `tick-<perfil>` y `victory-<perfil>` (perfiles: `imperial`, `cyber`, `sakura`, `cosmic`, `casino`, `abyss`, `inferno`, `candy`).

Para reemplazar un sonido basta con dejar un `.mp3` con el mismo nombre. Si falta alguno, `src/audio.js` usa el sintetizador de Web Audio como respaldo.
