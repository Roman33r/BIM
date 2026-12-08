import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {materialNames,materialSpec,materialPatterns} from '../materials.js';

test('each named material ships its diffuse and normal maps, with inline image support for SVG export',()=>{
 for(const name of materialNames){
  const {id,tile}=materialSpec(name);
  for(const kind of ['color','normal'])assert.ok(existsSync(new URL(`../assets/materials/${id}-${kind}.webp`,import.meta.url)));
  assert.ok(materialPatterns(false).includes(`id="material-${id}" width="${tile}"`));
 }
 const embedded=materialPatterns(false,{brick:'data:image/webp;base64,ZW1iZWRkZWQ='});
 assert.match(embedded,/href="data:image\/webp;base64,ZW1iZWRkZWQ="/);
 assert.doesNotMatch(embedded,/assets\/materials/);
});
