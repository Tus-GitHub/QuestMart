import jwt from 'jsonwebtoken';
import { ApiError } from './http.mjs';
function secret() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('Catalog signing is not configured.');
  return process.env.JWT_SECRET;
}
export function signListingGame(game) {
  return jwt.sign({ gameId: game.id, title: game.name }, secret(), { algorithm: 'HS256', issuer: 'questmart', audience: 'listing-game', expiresIn: '1d' });
}
export function selectedListingGame(token) {
  try {
    if (typeof token !== 'string' || token.length > 4096) throw new Error();
    const value = jwt.verify(token, secret(), { algorithms: ['HS256'], issuer: 'questmart', audience: 'listing-game' });
    if (!Number.isSafeInteger(value.gameId) || value.gameId < 1 || typeof value.title !== 'string' || value.title.length < 2 || value.title.length > 120) throw new Error();
    return { title: value.title, steamAppId: value.gameId };
  } catch { throw new ApiError(400, 'Select a game from the library. If your selection expired, search and select it again.'); }
}
