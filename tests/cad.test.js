import test from 'node:test';import assert from 'node:assert/strict';
import {demoTransform} from '../src/services/cad.service.js';import {validPolygon} from '../src/utils/errors.js';
test('CAD midpoint maps to selected demo location',()=>{let f=demoTransform([100,200,200,400],17.6868,83.2185);assert.deepEqual(f([150,300]),[83.2185,17.6868])});
test('demo placement preserves closed polygons and valid lon/lat order',()=>{let f=demoTransform([0,0,100,100],17.6868,83.2185,30,500);assert.ok(validPolygon({type:'Polygon',coordinates:[[[0,0],[100,0],[100,100],[0,100],[0,0]].map(f)]}));});
