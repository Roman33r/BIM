import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEmptyProject,createDemo,validateProject} from '../model.js';
import {makeStructure} from '../structures.js';
import {createPartFixings,autoPlaceOnSurface} from '../assembly.js';
import {groupRotation,rotateSelection,rotatePoint,elementAngle} from '../transforms.js';
import {renderPlan,exportSVG} from '../plan.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('group rotation keeps a pile, cap, bored beam and fasteners connected',()=>{
 const project=createEmptyProject(),floor=project.floors[0];
 const piles=[0,3].map((x,i)=>makeStructure('screwPile',`pile${i}`,[{x,y:0}]));
 const caps=piles.map((pile,i)=>({...makeStructure('pileCap',`cap${i}`,[pile]),pileId:pile.id,holeInset:.06}));
 const beam=makeStructure('rim','beam',[{x:-.2,y:0},{x:3.2,y:0}]);
 floor.structures.push(...piles,...caps,beam);
 validateProject(project);
 autoPlaceOnSurface(floor,beam);
 let index=0;
 const hardware=createPartFixings(floor,beam,'bolt',prefix=>`${prefix}${index++}`);
 const ids=piles.map(p=>p.id),before={x:hardware[0].x,y:hardware[0].y};
 const rotation=groupRotation(floor,ids);
 near(rotation.center.x,1.5);
 rotateSelection(floor,ids,90);
 validateProject(project);
 near(piles[0].x,1.5);near(piles[0].y,-1.5);near(piles[1].y,1.5);
 near(caps[0].x,piles[0].x);near(caps[0].rotation,90);near(elementAngle(beam),90);
 const expected=rotatePoint(before,rotation.center,90);
 near(hardware[0].x,expected.x);near(hardware[0].y,expected.y);
 assert.equal(beam.fixings.length,hardware.filter(e=>e.type==='bolt').length);
 assert.match(renderPlan(floor,{selectedIds:new Set(ids),interactive:true}).content,/data-handle="rotate-group"/);
 assert.doesNotMatch(exportSVG(floor),/data-handle="rotate-group"/);
});

test('openings follow their selected wall once and cannot rotate independently',()=>{
 const project=createDemo(),floor=project.floors[0];
 const wall=floor.walls.find(w=>w.openings.length),opening=wall.openings[0],position=opening.position;
 const other=floor.walls.find(w=>w!==wall),ids=[wall.id,opening.id,other.id];
 assert.equal(groupRotation(floor,[opening.id,other.id]),null);
 const initialAngle=elementAngle(wall);
 rotateSelection(floor,ids,45);
 validateProject(project);
 near(elementAngle(wall),initialAngle+45);
 near(opening.position,position);
});
