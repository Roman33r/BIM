import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createMaterialMaps,materialNames,materialSpec,materialPatterns} from '../materials.js';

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

test('3D maps load through the texture loader and use separate color spaces',()=>{
 const pending=[];
 const THREE={
  RepeatWrapping:1,SRGBColorSpace:'srgb',
  TextureLoader:class{
   load(url,loaded){
    pending.push({url,loaded});
    return {image:null,repeat:{set(x,y){this.x=x;this.y=y;}}};
   }
  }
 };
 let redraws=0;
 const {map,normalMap}=createMaterialMaps(THREE,materialSpec('Дерево'),4,()=>redraws++);
 assert.ok(pending[0].url.endsWith('wood-color.webp'));
 assert.ok(pending[1].url.endsWith('wood-normal.webp'));
 assert.equal(map.colorSpace,THREE.SRGBColorSpace);
 assert.equal(normalMap.colorSpace,undefined);
 assert.deepEqual([map.repeat.x,normalMap.repeat.y],[2,2]);
 assert.equal(map.image,null);
 pending.forEach(({loaded})=>loaded());
 assert.equal(redraws,2);
});
