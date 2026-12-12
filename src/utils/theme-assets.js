import imperialBgUrl from '../assets/images/arena_sanctuary_bg_1797036338318.jpg';
import cyberBgUrl from '../assets/images/bg_cyber_arcade_1797037434342.jpg';
import sakuraBgUrl from '../assets/images/bg_sakura_temple_1797037435955.jpg';
import cosmicBgUrl from '../assets/images/bg_cosmic_observatory_1797037435589.jpg';
import casinoBgUrl from '../assets/images/bg_casino_deco_1797037435441.jpg';
import abyssBgUrl from '../assets/images/bg_abyss_kraken_1797038242219.jpg';
import infernoBgUrl from '../assets/images/bg_inferno_forge_1797038243704.jpg';
import candyBgUrl from '../assets/images/bg_candy_carnival_1797038242666.jpg';
import { resolveThemeId } from './themes.js';

export const THEME_BACKDROPS = {
  imperial: imperialBgUrl,
  cyber: cyberBgUrl,
  sakura: sakuraBgUrl,
  cosmic: cosmicBgUrl,
  casino: casinoBgUrl,
  abyss: abyssBgUrl,
  inferno: infernoBgUrl,
  candy: candyBgUrl,
};

export function getThemeBackdropUrl(themeId) {
  return THEME_BACKDROPS[resolveThemeId(themeId)] || imperialBgUrl;
}
