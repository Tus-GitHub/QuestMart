import test from 'node:test';
import assert from 'node:assert/strict';
import { sellerErrors } from '../lib/seller-validation.mjs';
const form={title:'',price:'',description:'',photos:[],cover:null,platform:'PS5',format:'disc',condition:'good'};
test('publish lists all required corrections without demanding optional uploads',()=>{
 const errors=sellerErrors(form);
 assert.equal(errors.length,3);
 assert.ok(errors.some(e=>e.includes('Select a game')));
 assert.ok(errors.some(e=>e.includes('price')));
 assert.ok(errors.some(e=>e.includes('Description')));
 assert.ok(!errors.some(e=>e.includes('photo')));
});
test('selected game with cover and no seller uploads can publish',()=>{
 assert.deepEqual(sellerErrors({...form,title:'Game',gameToken:'selection',price:'100',description:'Original physical copy in good condition.',cover:'https://example.com/cover.jpg'}),[]);
});
