import test from 'node:test';
import assert from 'node:assert/strict';
import {slugify,validPolygon,pageParams} from '../src/utils/errors.js';
test('slugify removes unsafe characters',()=>assert.equal(slugify('Green Valley!'), 'green-valley'));
test('valid geographic polygon is accepted',()=>assert.equal(validPolygon({type:'Polygon',coordinates:[[[78,17],[78.001,17],[78.001,17.001],[78,17]]]}),true));
test('reject unclosed polygon',()=>assert.equal(validPolygon({type:'Polygon',coordinates:[[[78,17],[79,17],[79,18],[78,18]]]}),false));
test('reject impossible geographic coordinate',()=>assert.equal(validPolygon({type:'Polygon',coordinates:[[[200,17],[79,17],[79,18],[200,17]]]}),false));
test('pagination bounded',()=>assert.deepEqual(pageParams({page:'2',limit:'900'}),{page:2,limit:100,offset:100}));
