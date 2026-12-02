# La Ruleta Del Destino

Discord Activity interactiva para hacer sorteos, dinámicas y ruletas de decisiones dentro de tu servidor de Discord, construida con **Vite**, **Vanilla JS**, **HTML5 Canvas**, **CSS3**, **Web Audio API** y **`@discord/embedded-app-sdk`**.

## Características

- **100% compatible con la CSP de Discord:** sin CDNs externos, sin Google Fonts y sin imágenes ni audios remotos. Todo se renderiza localmente con CSS/SVG/Canvas y efectos de sonido sintetizados mediante Web Audio API.
- **Ruleta HiDPI en `<canvas>`:** renderizado nítido (`devicePixelRatio`), ajuste automático de texto para 2 hasta 30+ opciones, física de rebote en el puntero superior y cálculo exacto del ganador.
- **Gestión práctica de opciones:** agregar rápido con `Enter`, **edición en bloque** (`textarea` línea por línea), mezclar, eliminar individualmente, limpiar lista, modo eliminación automática y persistencia en `localStorage`.
- **Feedback visual y sonoro:** sonido tipo *tic* al cruzar divisores, fanfarria de victoria, botón de silenciar, confeti en `<canvas>`, modal de ganador e historial de los últimos 5 resultados.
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

La ruleta se comparte entre todos los participantes gracias a un servidor en tiempo real de **PartyKit** (`party/server.ts`). Cada cliente abre un WebSocket a `/.proxy/ws/parties/main/<instanceId>`; si esa ruta no llega a PartyKit, cada persona gira su propia ruleta local y **cada una ve un resultado distinto**. Por eso en desarrollo necesitas **dos procesos** corriendo:

1. Terminal 1 — servidor en tiempo real (puerto `1999`):

   ```bash
   npm run dev:party
   ```

2. Terminal 2 — la app (puerto `5173`). `vite.config.js` reenvía `/ws/*` a `localhost:1999`, así que un solo túnel sirve para todo:

   ```bash
   npm run dev
   ```

3. Terminal 3 — túnel temporal de Cloudflare hacia Vite:

   ```bash
   cloudflared tunnel --url http://localhost:5173
   ```

4. Copia la URL `https://*.trycloudflare.com` que genera `cloudflared`.
5. En el **Discord Developer Portal** → tu aplicación → **Activities** → **URL Mappings**:
   - Mapea la ruta raíz `/` hacia tu URL de `trycloudflare.com` (sin `https://` ni barra final).
   - Asegúrate de activar **Activities** en la configuración de la app.
6. Abre un canal de voz en un servidor de pruebas y lanza **La Ruleta Del Destino**. La píldora superior debe decir **"En vivo · N en sala"**. Si dice **"Sin conexión"**, el WebSocket no está llegando a PartyKit (revisa que `npm run dev:party` esté corriendo); mientras tanto la ruleta queda bloqueada para que nadie gire una ruleta distinta.

> Puedes probar la sincronización sin Discord abriendo `http://localhost:5173/?room=prueba` en dos pestañas.

### ¿Qué ruleta ve cada uno?

La ruleta compartida es la de **quien lanzó la actividad**: el primer participante que se conecta a la sala envía sus opciones guardadas y el servidor las adopta. Quienes se unen después reciben esa misma ruleta (no la suya local), y cualquier cambio o giro se refleja para todos. Mientras la sala no responde, la ruleta aparece atenuada y bloqueada para que nadie gire una ruleta privada.

### Solución de problemas: "cada persona ve una ruleta distinta"

- La píldora superior dice **"Sin conexión"** o la ruleta muestra *"No se puede conectar con el servidor de la sala"* → el WebSocket no llega a PartyKit:
  - En desarrollo: ¿está corriendo `npm run dev:party` además de `npm run dev`?
  - En producción: ¿hiciste `npx partykit deploy` y añadiste el URL Mapping **`/ws`** → `la-ruleta-destino.<tu-usuario>.partykit.dev`?
- Todos deben estar en la **misma instancia** de la actividad: los demás deben pulsar **"Unirse"** a la actividad que ya está en curso en el canal de voz, no lanzar una nueva.
- Si cambiaste el código, vuelve a desplegar **ambas** partes (la web y `npx partykit deploy`).

---

## 3. Despliegue en Vercel o Cloudflare Pages

### Paso previo: desplegar el servidor PartyKit

Vercel y Cloudflare Pages solo sirven archivos estáticos; el servidor en tiempo real se despliega aparte:

```bash
npx partykit deploy
```

Al terminar te mostrará un dominio como `la-ruleta-destino.<tu-usuario>.partykit.dev`. En el **Discord Developer Portal** → **Activities** → **URL Mappings** agrega, además de `/`, este mapeo:

| Prefix | Target |
| ------ | ------ |
| `/ws`  | `la-ruleta-destino.<tu-usuario>.partykit.dev` |
| `/`    | `tu-proyecto.vercel.app` (o `*.pages.dev`) |

Sin el mapeo `/ws`, cada jugador verá una ruleta diferente.

### Opción A: Vercel

1. Sube el repositorio a GitHub e impórtalo en [Vercel](https://vercel.com/).
2. Configuración del proyecto:
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. En **Environment Variables**, añade `VITE_DISCORD_CLIENT_ID` con tu Application ID de Discord.
4. Despliega y apunta el **URL Mapping** `/` de tu Discord Activity al dominio generado por Vercel (`tu-proyecto.vercel.app`).

### Opción B: Cloudflare Pages

1. Conecta tu repositorio en **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Configuración de compilación:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. En **Settings → Environment variables**, agrega `VITE_DISCORD_CLIENT_ID` con tu Application ID de Discord.
4. Despliega y actualiza el **URL Mapping** `/` en el Discord Developer Portal con la URL `*.pages.dev` resultante.
