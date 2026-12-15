import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { signListingGame, selectedListingGame } from '../lib/listing-game.mjs';
test('library selection uses authenticated canonical identity and rejects forged or expired selections', () => {
  const old = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-library-secret-'.repeat(3);
  try {
    const token = signListingGame({id:1245620,name:'ELDEN RING'});
    assert.deepEqual(selectedListingGame(token),{title:'ELDEN RING',steamAppId:1245620});
    assert.throws(() => selectedListingGame(null), /Select a game/);
    const parts = token.split('.');
    parts[1] = Buffer.from(JSON.stringify({title:'Fake game',gameId:1})).toString('base64url');
    assert.throws(() => selectedListingGame(parts.join('.')), /Select a game/);
    const expired = jwt.sign({gameId:1,title:'Game'},process.env.JWT_SECRET,{audience:'listing-game',issuer:'questmart',expiresIn:-1});
    assert.throws(() => selectedListingGame(expired),/Select a game/);
    const session = jwt.sign({gameId:1,title:'Game'},process.env.JWT_SECRET,{audience:'questmart-web',issuer:'questmart'});
    assert.throws(() => selectedListingGame(session),/Select a game/);
  } finally { if (old === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = old; }
});
