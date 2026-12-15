import { catalog } from '../data/catalog.mjs';
export function listingCover(id) {
  if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) return null;
  const image = catalog.find(game => game.id === Number(id))?.image;
  return image?.startsWith('/games/') ? `https://quest-mart.vercel.app${image}` : `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${Number(id)}/header.jpg`;
}
export function listingPhotos(input) {
  const cover = listingCover(input.steamAppId);
  return cover && Array.isArray(input.photos) ? { ...input, photos: [cover, ...input.photos.filter(url => url !== cover)] } : input;
}
