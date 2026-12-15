import test from 'node:test';
import assert from 'node:assert/strict';
import { listingCover, listingPhotos } from '../lib/listing-cover.mjs';
import { validateListingInput } from '../lib/listing-validation.mjs';
test('library cover is fixed first, supports no uploads, and preserves seller photo order', () => {
 const input = {steamAppId:1245620,title:'ELDEN RING',platform:'PS5',format:'disc',condition:'good',pricePaise:10000,description:'Original copy in good condition.',photos:[]};
 const cover=listingCover(input.steamAppId);
 assert.deepEqual(listingPhotos(input).photos,[cover]);
 assert.equal(validateListingInput(listingPhotos(input)).success,true);
 const uploads=['https://example.com/a.jpg','https://example.com/b.jpg'];
 assert.deepEqual(listingPhotos({...input,cover:'https://evil.test/fake.jpg',photos:uploads}).photos,[cover,...uploads]);
 assert.deepEqual(listingPhotos({...input,photos:[cover,...uploads]}).photos,[cover,...uploads]);
 assert.equal(validateListingInput(listingPhotos({...input,photos:Array(5).fill(uploads[0])})).success,false);
});
