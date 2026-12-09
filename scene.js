import * as THREE from './vendor/three.module.js';
import {doorSwing,isFoundationFloor,openingSpan,wallBlocks,wallLength,wallSegments} from './model.js';
import {buildFurniture} from './furniture-scene.js';
import {elementFrame,framePoint,elementAxes,transformHandles,groupRotation} from './transforms.js';
import {axisElements,elementVisible,extendSelection,selectionBounds,showSelectionBox} from './selection.js';
import {icon} from './icons.js';
import {findElement} from './elements.js';
import {angleGeometry,angleLabel} from './annotations.js';
import {createMaterialMaps,materialSpec} from './materials.js';
import {STRUCTURE_TYPES,isPileCap,isStructure,memberProfile,rimBoardSegments,screwBladeMesh,screwTipHeight} from './structures.js';
import {elementTilts,applyElementTilts} from './spatial.js';
import {verticalRange,canMoveVertical} from './vertical.js';
import {guidePoints,guideStrokeSegments,clipInfiniteLine} from './construction-guides.js';
import {selectedPileDimensions} from './pile-layout.js';
import {isFastener,fastenerRange,capGeometry,fastenerObject} from './hardware.js';
import {elementOpacity,visibleFloor} from './visibility.js';
import {holeVolumes} from './hole-display.js';
import {componentGeometries} from './assembly.js';
import {boardGeometry} from './board-mounts.js';
import {VIEW_PRESETS,cameraStep,projectView,unprojectView} from './views.js';
import {wallCornerJoins,wallSegmentCorners} from './wall-overlaps.js';
import {stairGeometry} from './stairs.js';
export function createScene(container,onSelect,gestures={}){
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
 renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','Редактируемая 3D-модель');container.append(renderer.domElement);
 const scene=new THREE.Scene(),perspective=new THREE.PerspectiveCamera(35,1,.01,2000),orthographic=new THREE.OrthographicCamera(-10,10,10,-10,.01,2000),group=new THREE.Group();const overlays=new THREE.Group();
 const infiniteGuides=[];
 let camera=perspective,preset='orbit',lastFrame=0,lastPose='';const movementKeys=new Set();
 scene.add(group,overlays);
 const marquee=document.createElement('div');
 marquee.className='selection-marquee';marquee.hidden=true;marquee.setAttribute('aria-hidden','true');
 const rotationButton=document.createElement('button');
 rotationButton.type='button';rotationButton.className='scene-rotation-handle';rotationButton.hidden=true;
 rotationButton.setAttribute('aria-label','Повернуть элемент вокруг Z');
 rotationButton.title='Потяните для поворота вокруг Z';
 rotationButton.innerHTML=icon('rotate');
 container.append(marquee,rotationButton);
 const hemi=new THREE.HemisphereLight(0xdce9ff,0xb6a18a,1.75);scene.add(hemi);const sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(-5,18,9);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-18,right:18,top:18,bottom:-18,far:60});sun.shadow.bias=-.0005;scene.add(sun);
 const ambient=new THREE.DirectionalLight(0xcad9fc,.7);ambient.position.set(8,7,-8);scene.add(ambient);
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(180,180),new THREE.MeshStandardMaterial({color:0xf3f5f7,roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-.24;ground.receiveShadow=true;scene.add(ground);
 let angle=.76,polar=.79,distance=24,dark=false,currentFloor=null,activeGroup=null,floorLayout='',rotationTarget=null,section=false,raf=0,drag=null,dirty=true;
 const target=new THREE.Vector3(0,1,0),raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
 const selectedMat=new THREE.MeshStandardMaterial({color:0x6299ff,roughness:.5,transparent:true,opacity:.72});
 const frame=new THREE.MeshStandardMaterial({color:0x65717b,roughness:.6});
 const glass=new THREE.MeshStandardMaterial({color:0xbfdce9,transparent:true,opacity:.35,roughness:.2,metalness:.15});
 const plain=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.84});
 const plainGlass=new THREE.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:.35,roughness:.2});
 const apertureHit=new THREE.MeshBasicMaterial({visible:false});
 const apertureOutline=new THREE.LineBasicMaterial({color:0x2164ff});
 const woodSeams=new THREE.LineBasicMaterial({color:0x735639}),plainSeams=new THREE.LineBasicMaterial({color:0x687787});
 const outlineLight=new THREE.LineBasicMaterial({color:0x536273}),outlineDark=new THREE.LineBasicMaterial({color:0xb8c9dd});
 const doorTrim=new THREE.MeshStandardMaterial({color:0x68472e,roughness:.7});
 const doorPanel=new THREE.MeshStandardMaterial({color:0x916745,roughness:.65});
 const doorMetal=new THREE.MeshStandardMaterial({color:0xb7bdc3,roughness:.26,metalness:.72});
 const textures=new Map(),surfaceMaterials=new Map(),transparentMaterials=new Map(),sharedMaterials=new Set([selectedMat,frame,glass,plain,plainGlass,apertureHit,apertureOutline,woodSeams,plainSeams,outlineLight,outlineDark,doorTrim,doorPanel,doorMetal]);
 const anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
 function material(name,selected,textured){
  if(!textured)return selected?selectedMat:plain;
  const spec=materialSpec(name),key=spec.id+(selected?'-selected':'');
  if(!surfaceMaterials.has(key)){
   if(spec.relief&&!textures.has(spec.id))textures.set(spec.id,createMaterialMaps(THREE,spec,anisotropy,()=>{dirty=true;}));
   const maps=textures.get(spec.id);
   const surface=new THREE.MeshStandardMaterial({color:maps?'#ffffff':spec.base,roughness:spec.roughness,metalness:spec.metalness??0,...maps});
   if(maps)surface.normalScale.set(spec.relief,spec.relief);
   if(selected){surface.color.lerp(new THREE.Color(0x9cbaff),.48);surface.emissive.set(0x194aab);surface.emissiveIntensity=.28;}
   surfaceMaterials.set(key,surface);sharedMaterials.add(surface);
  }
  return surfaceMaterials.get(key);
 }
 function withOpacity(base,opacity){
  if(opacity===1)return base;
  const key=base.id+':'+opacity;
  if(!transparentMaterials.has(key)){
   const surface=base.clone();
   surface.transparent=true;
   surface.opacity=base.opacity*opacity;
   surface.depthWrite=false;
   transparentMaterials.set(key,surface);
  }
  return transparentMaterials.get(key);
 }
 function elementMaterial(element,selected,textured){
  return withOpacity(material(element.material,selected,textured),elementOpacity(element));
 }
 function box(layer,w,h,d,x,y,z,mat,id){
  if(w<.001||h<.001||d<.001)return;
  const geometry=new THREE.BoxGeometry(w,h,d);
  if(mat.map){
   const uv=geometry.attributes.uv;
   [[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]].forEach(([width,height],face)=>{
    for(let i=face*4;i<face*4+4;i++)uv.setXY(i,uv.getX(i)*width,uv.getY(i)*height);
   });
  }
  const mesh=new THREE.Mesh(geometry,mat);mesh.position.set(x,y,z);mesh.castShadow=mat.opacity===1;mesh.receiveShadow=true;
  if(id)mesh.userData.elementId=id;layer.add(mesh);return mesh;
 }
 function localBox(layer,wall,start,end,bottom,top,mat,id,depth=wall.thickness,offset=0){
  const len=wallLength(wall),mid=(start+end)/2,dx=(wall.b.x-wall.a.x)/len,dz=(wall.b.y-wall.a.y)/len;
  const x=wall.a.x+dx*mid-dz*offset,z=wall.a.y+dz*mid+dx*offset;
  const mesh=box(layer,end-start,top-bottom,depth,x-6,(bottom+top)/2,z-4.5,mat,id);
  if(mesh)mesh.rotation.y=-Math.atan2(dz,dx);
  return mesh;
 }
 function buildDoor(layer,wall,opening,height,selected,textured){
  const [start,end]=openingSpan(opening),bottom=opening.sill,top=Math.min(bottom+opening.height,height);
  const jamb=.032,leafTop=bottom+opening.height-jamb,casing=.048;
  const opacity=elementOpacity(opening),finish=base=>withOpacity(selected?selectedMat:textured?base:plain,opacity);
  const frameMaterial=finish(doorTrim);
  for(const [left,right] of [[start,start+jamb],[end-jamb,end]]){
   localBox(layer,wall,left,right,bottom,top,frameMaterial,opening.id);
  }
  localBox(layer,wall,start+jamb,end-jamb,leafTop,top,frameMaterial,opening.id);
  for(const side of [-1,1]){
   const offset=side*(wall.thickness/2+.006);
   localBox(layer,wall,start-casing+jamb,start+jamb,bottom,top,frameMaterial,opening.id,.014,offset);
   localBox(layer,wall,end-jamb,end+casing-jamb,bottom,top,frameMaterial,opening.id,.014,offset);
   if(top>leafTop)localBox(layer,wall,start-casing+jamb,end+casing-jamb,leafTop,top,frameMaterial,opening.id,.014,offset);
  }
  const {hingeAtEnd,side}=doorSwing(opening),direction=hingeAtEnd?-1:1;
  const width=opening.width-2*(jamb+.003),depth=Math.min(.042,wall.thickness*.8);
  const fullHeight=leafTop-bottom-.011,visibleHeight=Math.min(fullHeight,top-bottom-.008);
  if(visibleHeight<.001)return;
  const pivot=new THREE.Group(),hinge=framePoint(elementFrame(wall),hingeAtEnd?end-jamb-.003:start+jamb+.003,wall.thickness/2+side*(wall.thickness-depth)/2);
  pivot.position.set(hinge.x-6,bottom+.008,hinge.y-4.5);
  pivot.rotation.y=-Math.atan2(wall.b.y-wall.a.y,wall.b.x-wall.a.x)-direction*side*THREE.MathUtils.degToRad(opening.openAngle??0);
  layer.add(pivot);
  const wood=withOpacity(material('Дерево',selected,textured),opacity),panel=finish(doorPanel),metal=finish(doorMetal);
  const part=(x1,x2,y1,y2,d,z,mat)=>{
   const endY=Math.min(y2,visibleHeight);
   box(pivot,x2-x1,endY-y1,d,direction*(x1+x2)/2,(y1+endY)/2,z,mat,opening.id);
  };
  const stile=Math.min(.105,width*.22),rail=Math.min(.11,fullHeight*.16);
  part(0,width,0,fullHeight,depth-.008,0,panel);
  for(const [x1,x2] of [[0,stile],[width-stile,width]])part(x1,x2,0,fullHeight,depth,0,wood);
  for(const [y1,y2] of [[0,rail],[fullHeight*.49,fullHeight*.49+rail*.6],[fullHeight-rail,fullHeight]]){
   part(stile,width-stile,y1,y2,depth,0,wood);
  }
  const handleY=Math.min(1,fullHeight*.55),latch=width-stile*.6;
  for(const face of [-1,1]){
   part(latch-.018,latch+.018,handleY-.046,handleY+.046,.009,face*(depth/2+.0045),metal);
   part(latch-.012,latch+.012,handleY-.012,handleY+.012,.044,face*(depth/2+.022),metal);
   part(latch-Math.min(.1,width*.28),latch+.012,handleY-.009,handleY+.009,.017,face*(depth/2+.043),metal);
  }
  for(const fraction of [.14,.82])part(-.008,.012,fullHeight*fraction-.029,fullHeight*fraction+.029,.019,side*(depth/2+.008),metal);
 }
 function buildWallContour(layer,wall,height,join,mat){
  const points=[],frame=elementFrame(wall),length=frame.w;
  const edge=(a,y,b,end=y)=>points.push(new THREE.Vector3(a.x-6,y,a.y-4.5),new THREE.Vector3(b.x-6,end,b.y-4.5));
  const span=(start,end,y)=>{
   const [a,b,c,d]=wallSegmentCorners(frame,start,end,join,true);
   edge(a,y,b);edge(d,y,c);
  };
  const [a,b,c,d]=wallSegmentCorners(frame,0,length,join,true);
  for(const p of [a,b,c,d])edge(p,0,p,height);
  for(const y of [0,height]){edge(a,y,d);edge(b,y,c);}
  for(const [start,end] of wallSegments(wall)){span(start,end,0);span(start,end,height);}
  for(const opening of wall.openings){
   const [start,end]=openingSpan(opening),sill=opening.sill,head=sill+opening.height;
   if(sill>0)span(start,end,0);
   if(sill>=height||head<height)span(start,end,height);
   if(sill>=height)continue;
   for(const x of [start,end]){
    const left=framePoint(frame,x,0),right=framePoint(frame,x,frame.h),top=Math.min(height,head);
    for(const p of [left,right])edge(p,sill,p,top);
    edge(left,sill,right);edge(left,top,right);
   }
   if(sill>0)span(start,end,sill);
   if(head<height)span(start,end,head);
  }
  const outline=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points),mat);
  outline.raycast=()=>{};layer.add(outline);
 }
 function buildEmptyDoorway(layer,wall,opening,height,selected){
  const [start,end]=openingSpan(opening);
  const hit=localBox(layer,wall,start,end,opening.sill,Math.min(height,opening.sill+opening.height),apertureHit,opening.id);
  if(!hit)return;
  hit.castShadow=false;hit.receiveShadow=false;
  if(selected)hit.add(new THREE.LineSegments(new THREE.EdgesGeometry(hit.geometry),apertureOutline));
 }
 function extrudedPlate(layer,points,depth,top,mat,id){
  const shape=new THREE.Shape();
  points.forEach((p,i)=>i?shape.lineTo(p.x-6,p.y-4.5):shape.moveTo(p.x-6,p.y-4.5));
  shape.closePath();
  const geometry=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false});
  geometry.rotateX(Math.PI/2);
  const mesh=new THREE.Mesh(geometry,mat);
  mesh.position.y=top;mesh.receiveShadow=true;mesh.castShadow=mat.opacity===1;mesh.userData.elementId=id;layer.add(mesh);
 }
 function buildStair(layer,stair,selected,textured){
  const {treads}=stairGeometry(stair),mat=elementMaterial(stair,selected,textured);
  const rise=stair.height/stair.steps,isSpiral=stair.type==='spiral';
  if(isSpiral){
   const postMaterial=withOpacity(selected?selectedMat:textured?frame:plain,elementOpacity(stair));
   const post=new THREE.Mesh(new THREE.CylinderGeometry(.056,.056,stair.height,20),postMaterial);
   post.position.set(stair.x-6,stair.height/2,stair.y-4.5);post.userData.elementId=stair.id;
   post.castShadow=postMaterial.opacity===1;layer.add(post);
  }
  for(const tread of treads){
   const thickness=tread.landing ? .095 : isSpiral ? .055 : rise+.045;
   const depth=Math.min(tread.top,thickness);
   extrudedPlate(layer,tread.points,depth,tread.top,mat,stair.id);
  }
 }
 function buildPile(layer,e,bottom,mat){
  const radius=e.diameter/2,tip=e.type==='screwPile'?screwTipHeight(e):0;
  const addPileMesh=(geometry,y)=>{
   const mesh=new THREE.Mesh(geometry,mat);
   mesh.position.set(e.x-6,y,e.y-4.5);
   mesh.receiveShadow=true;mesh.castShadow=mat.opacity===1;mesh.userData.elementId=e.id;layer.add(mesh);
  };
  const shaft=new THREE.CylinderGeometry(radius,radius,e.height-tip,32);
  const shaftUV=shaft.attributes.uv,sides=shaft.groups[0].count;
  const sideVertices=new Set(shaft.index.array.slice(0,sides));
  for(let i=0;i<shaftUV.count;i++){
   const side=sideVertices.has(i);
   shaftUV.setXY(i,shaftUV.getX(i)*e.diameter*(side?Math.PI:1),shaftUV.getY(i)*(side?e.height-tip:e.diameter));
  }
  addPileMesh(shaft,bottom+(e.height+tip)/2);
  if(!tip)return;
  addPileMesh(new THREE.CylinderGeometry(radius,0,tip,32),bottom+tip/2);
  const {vertices,indices}=screwBladeMesh(e),uv=[];
  for(let i=0;i<vertices.length;i+=3)uv.push(vertices[i],vertices[i+2]);
  const blade=new THREE.BufferGeometry();
  blade.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  blade.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  blade.setIndex(indices);blade.computeVertexNormals();
  addPileMesh(blade,bottom);
 }
 function buildDrilled(layer,e,mat,members){
  for(const {geometry,top} of componentGeometries(THREE,e,members)){
   geometry.rotateX(Math.PI/2);const mesh=new THREE.Mesh(geometry,mat);mesh.position.set(-6,top,-4.5);mesh.userData.elementId=e.id;mesh.castShadow=mat.opacity===1;mesh.receiveShadow=true;layer.add(mesh);
   mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry),withOpacity(plainSeams,elementOpacity(e))));
  }
 }
 function buildStructure(layer,e,selected,textured,members=[]){
  const shape=STRUCTURE_TYPES[e.type].shape,opacity=elementOpacity(e),mat=elementMaterial(e,selected,textured),bottom=e.elevation-e.height;
  const edges=base=>selected?apertureOutline:withOpacity(base,opacity);
  if(isFastener(e)){
   const node=fastenerObject(THREE,e,mat);node.position.set(e.x-6,e.elevation,e.y-4.5);node.rotation.y=-e.rotation*Math.PI/180;layer.add(node);
  }else if(isPileCap(e)){
   const geometry=capGeometry(THREE,e);geometry.rotateX(Math.PI/2);
   const mesh=new THREE.Mesh(geometry,mat);mesh.position.set(e.x-6,e.elevation,e.y-4.5);mesh.rotation.y=-e.rotation*Math.PI/180;
   mesh.userData.elementId=e.id;mesh.castShadow=mat.opacity===1;mesh.receiveShadow=true;layer.add(mesh);
   mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry),edges(plainSeams)));
  }else if(e.drillHoles?.length){buildDrilled(layer,e,mat,members);
  }else if(e.type==='rimBoard'){
   const geometry=boardGeometry(THREE,e,members);geometry.rotateX(Math.PI/2);
   const mesh=new THREE.Mesh(geometry,mat);mesh.position.set(e.a.x-6,e.elevation,e.a.y-4.5);mesh.rotation.y=-Math.atan2(e.b.y-e.a.y,e.b.x-e.a.x);mesh.userData.elementId=e.id;mesh.castShadow=mat.opacity===1;mesh.receiveShadow=true;layer.add(mesh);
   mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry),edges(textured?woodSeams:plainSeams)));
  }else if(e.type==='rim'){
   for(const board of rimBoardSegments(e,members)){
    const mesh=localBox(layer,board,0,wallLength(board),bottom+board.bottom,bottom+board.top,mat,e.id,board.thickness);
    if(mesh)mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry),edges(textured?woodSeams:plainSeams)));
   }
  }else if(shape==='line'){
   const length=wallLength(e);
   for(const profile of memberProfile(e)){
    localBox(layer,e,0,length,bottom+profile.bottom,bottom+profile.top,mat,e.id,profile.width,profile.offset);
   }
  }else if(shape==='contour')extrudedPlate(layer,e.points,e.height,e.elevation,mat,e.id);
  else if(shape==='round')buildPile(layer,e,bottom,mat);
  else{
   const center=elementFrame(e).center,mesh=box(layer,e.w,e.height,e.d,center.x-6,bottom+e.height/2,center.y-4.5,mat,e.id);
   mesh.rotation.y=-e.rotation*Math.PI/180;
  }
 }
 function tiltedLayer(layer,element,support){
  const tilts=elementTilts(element,support);
  if(!tilts.length)return layer;
  let parent=layer,origin=new THREE.Vector3();
  for(const {pivot,x,y} of tilts.reverse()){
   const center=new THREE.Vector3(pivot.x-6,pivot.z,pivot.y-4.5),node=new THREE.Group();
   node.position.copy(center).sub(origin);
   // Three.js uses Y as vertical, with the plan's Y along its Z axis.
   node.rotation.set(-x,0,-y,'ZXY');
   parent.add(node);parent=node;origin=center;
  }
  const geometryLayer=new THREE.Group();
  geometryLayer.position.copy(origin).negate();parent.add(geometryLayer);
  return geometryLayer;
 }
 function buildLevel(layer,floor,ids,opts,annotate){
  const heightLimit=1.15,textured=opts.textures!==false;
  const contour=opts.dark?outlineDark:outlineLight;
  for(const slab of floor.slabs){const target=tiltedLayer(layer,slab),mat=elementMaterial(slab,ids.has(slab.id),textured);if(slab.drillHoles?.length||slab.stairCuts?.length)buildDrilled(target,slab,mat,floor.structures);else extrudedPlate(target,slab.points,slab.thickness,slab.baseElevation||0,mat,slab.id);}
  for(const stair of floor.stairs||[])buildStair(layer,stair,ids.has(stair.id),textured);
  if(opts.holeXray)for(const hole of holeVolumes({...floor,elevation:0})){
   const vertices=[],add=(a,b)=>vertices.push(new THREE.Vector3(a.x-6,a.z,a.y-4.5),new THREE.Vector3(b.x-6,b.z,b.y-4.5));
   for(const loop of hole.loops)loop.forEach((p,i)=>add(p,loop[(i+1)%loop.length]));
   for(const i of [0,8,16,24])add(hole.loops[0][i],hole.loops[1][i]);
   const line=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vertices),new THREE.LineDashedMaterial({color:opts.dark?0x7ee4ef:0x087b99,dashSize:.006,gapSize:.004,depthTest:false,depthWrite:false}));line.computeLineDistances();line.renderOrder=25;line.userData.holeXray=true;line.raycast=()=>{};layer.add(line);
  }
  const structures=floor.structures||[],allStructures=floor.sourceStructures||structures,structuresById=new Map(allStructures.map(e=>[e.id,e]));
  for(const e of structures)buildStructure(tiltedLayer(layer,e,isPileCap(e)?structuresById.get(e.pileId):undefined),e,ids.has(e.id),textured,allStructures);

  const joins=wallCornerJoins(floor.walls);
  for(const wall of floor.walls){
   const selected=ids.has(wall.id),mat=elementMaterial(wall,selected,textured),h=section?Math.min(wall.height,heightLimit):wall.height;
   let wallLayer=tiltedLayer(layer,wall);
   if(wall.baseElevation){const raised=new THREE.Group();raised.position.y=wall.baseElevation;wallLayer.add(raised);wallLayer=raised;}
   const join=joins.get(wall.id),length=wallLength(wall);
   for(const {start,end,bottom,top} of wallBlocks(wall,h)){
    const mesh=localBox(wallLayer,wall,start,end,bottom,top,mat,wall.id);
    if(!mesh)continue;
    const left=start===0?(join?.start??0):0,right=end===length?(join?.end??0):0;
    const {geometry}=mesh,vertices=geometry.attributes.position;
    if(left||right){
     for(let i=0;i<vertices.count;i++){
      const x=vertices.getX(i),shift=x<0?left:right;
      vertices.setX(i,x+(vertices.getZ(i)<0?shift:-shift));
     }
     geometry.computeVertexNormals();
    }
    if(mat.map){
     const uv=geometry.attributes.uv;
     for(let i=16;i<24;i++){
      const position=(start+end)/2+vertices.getX(i);
      uv.setXY(i,(i<20?1:-1)*position,(bottom+top)/2+vertices.getY(i));
     }
    }
    if(mat.opacity===0)mesh.userData.wallContour=true;
   }
   if(mat.opacity===0)buildWallContour(wallLayer,wall,h,join,selected?apertureOutline:contour);
   for(const o of wall.openings){
    if(o.hidden)continue;
    if(o.sill>=h)continue;
    const isSelected=ids.has(o.id);
    if(o.kind==='doorway'){
     if(annotate)buildEmptyDoorway(wallLayer,wall,o,h,isSelected);
    }else if(o.kind==='door')buildDoor(wallLayer,wall,o,h,isSelected,textured);
    else{
     const [start,end]=openingSpan(o),top=Math.min(o.sill+o.height,h);
     const opacity=elementOpacity(o),pane=withOpacity(isSelected?selectedMat:textured?glass:plainGlass,opacity),trim=withOpacity(textured?frame:plain,opacity);
     localBox(wallLayer,wall,start,end,o.sill,top,pane,o.id);
     for(const x of [start,end-.045])localBox(wallLayer,wall,x,x+.045,o.sill,top,trim,o.id,.06);
     localBox(wallLayer,wall,start,end,o.sill,Math.min(o.sill+.04,top),trim,o.id,.06);
     if(o.sill+o.height<=h)localBox(wallLayer,wall,start,end,top-.04,top,trim,o.id,.06);
    }
   }
  }
  for(const item of floor.furniture){
   const raised=new THREE.Group(),base=ids.has(item.id)?selectedMat:textured&&elementOpacity(item)?null:plain;
   raised.position.y=item.baseElevation||0;
   tiltedLayer(layer,item).add(raised);
   buildFurniture(THREE,raised,item,base&&withOpacity(base,elementOpacity(item)));
  }
  layer.traverse(mesh=>{
   if(!mesh.isMesh||mesh.material.opacity!==0||mesh.userData.wallContour)return;
   const outline=new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry,28),ids.has(mesh.userData.elementId)?apertureOutline:contour);
   outline.raycast=()=>{};mesh.add(outline);
  });
  if(!annotate)return;
  for(const guide of floor.construction||[]){
   const color=ids.has(guide.id)?0x2164ff:0xbb7c31;
   if(guide.style==='infinite'){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(6),3));
    const line=new THREE.Line(geometry,new THREE.LineBasicMaterial({color}));
    line.userData.elementId=guide.id;line.visible=false;overlays.add(line);
    infiniteGuides.push({guide,line,height:floor.elevation+.06});
   }else if(guide.type==='line'){
    const vertices=guideStrokeSegments(guide).map(p=>new THREE.Vector3(p.x-6,.06,p.y-4.5));
    const line=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vertices),new THREE.LineBasicMaterial({color}));
    line.userData.elementId=guide.id;layer.add(line);
   }
   for(const point of guidePoints(guide)){
    const marker=new THREE.Mesh(new THREE.SphereGeometry(.035,8,6),new THREE.MeshBasicMaterial({color}));
    marker.position.set(point.x-6,.06,point.y-4.5);marker.userData.elementId=guide.id;layer.add(marker);
   }
  }
  for(const room of floor.rooms){
   const frame=elementFrame(room);if(opts.labels!==false)label(layer,room.name,frame.center.x,.12,frame.center.y,room.id,ids.has(room.id));
   if(ids.has(room.id)){const points=[[0,0],[frame.w,0],[frame.w,frame.h],[0,frame.h],[0,0]].map(([x,y])=>{const p=framePoint(frame,x,y);return new THREE.Vector3(p.x-6,.035,p.y-4.5);});const outline=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:0x2164ff}));outline.userData.elementId=room.id;layer.add(outline);}
  }
  if(opts.dimensions!==false)for(const dim of floor.dimensions){
   const selected=ids.has(dim.id);
   const lineMaterial=new THREE.LineBasicMaterial({color:selected?0x2164ff:0x8b95a3});
   const draw=points=>{
    const vertices=points.map(p=>new THREE.Vector3(p.x-6,.04,p.y-4.5));
    const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(vertices),lineMaterial);
    line.userData.elementId=dim.id;layer.add(line);
   };
   if(dim.mode==='angle'){
    const geometry=angleGeometry(dim);draw(geometry.rays);draw(geometry.arc);
    label(layer,angleLabel(geometry.value),geometry.label.x,.12,geometry.label.y,dim.id,selected);
   }else{
    const dx=dim.b.x-dim.a.x,dz=dim.b.y-dim.a.y,l=Math.hypot(dx,dz)||1,px=-dz/l*dim.offset,pz=dx/l*dim.offset;
    draw([dim.a,dim.b].map(p=>({x:p.x+px,y:p.y+pz})));
    label(layer,Math.round(l*1000).toLocaleString('ru-RU'),(dim.a.x+dim.b.x)/2+px,.12,(dim.a.y+dim.b.y)/2+pz,dim.id,selected);
   }
  }
 }
 function clearLayers(){
  const geometries=new Set(),materials=new Set();
  for(const layer of [group,overlays])layer.traverse(child=>{if(child.geometry)geometries.add(child.geometry);if(child.material&&!Array.isArray(child.material))materials.add(child.material);});
  for(const geometry of geometries)geometry.dispose();
  const borrowedMaps=new Set(transparentMaterials.values());
  for(const m of materials)if(!sharedMaterials.has(m)&&!borrowedMaps.has(m)){m.map?.dispose();m.dispose();}
  for(const m of borrowedMaps)m.dispose();
  transparentMaterials.clear();
  group.clear();overlays.clear();infiniteGuides.length=0;
 }
 function build(floor,ids,opts={}){
  floor=visibleFloor(floor);opts={...opts,floors:opts.floors?.map(visibleFloor)};
  const levels=opts.floors||[floor],empty=new Set();
  const layout=JSON.stringify(levels.map(level=>[level.id,level.elevation]));
  const fit=floorLayout!==layout;
  floorLayout=layout;currentFloor=floor;dark=!!opts.dark;section=!!opts.section;
  clearLayers();
  const occupied=levels.filter(level=>!isFoundationFloor(level)||level.walls.length||level.slabs.length||level.structures.length||level.furniture.length);
  ground.position.y=Math.min(...(occupied.length?occupied:[floor]).map(level=>level.elevation+Math.min(-.24,
   ...level.slabs.map(slab=>-slab.thickness-.04),...(level.structures||[]).map(e=>(isFastener(e)?fastenerRange(e)[0]:e.elevation-e.height)-.12))));
  for(const level of levels){
   const layer=new THREE.Group(),active=level.id===floor.id;
   layer.position.y=level.elevation;group.add(layer);
   if(active)activeGroup=layer;
   buildLevel(layer,level,active?ids:empty,opts,active);
  }
  const selected=ids.size===1?findElement(floor,ids.values().next().value):null;
  const pileSizes=opts.dimensions!==false&&opts.interactive!==false?selectedPileDimensions(floor,ids):null;
  if(pileSizes){
   for(const {a,b,length,angle} of pileSizes.links){
    const points=[a,b].map(p=>toScene(p,.02));
    overlays.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:0x2164ff,depthTest:false})));
    if(pileSizes.links.length<=40)label(activeGroup,`${Math.round(length*1000)} мм · ${Math.round(angle*10)/10}°`,(a.x+b.x)/2,.15,(a.y+b.y)/2,'',true);
   }
   for(const {a,b,length,axis} of pileSizes.overall){
    const start={x:a.x+(axis==='y'?.45:0),y:a.y-(axis==='x'?.45:0)},end={x:b.x+(axis==='y'?.45:0),y:b.y-(axis==='x'?.45:0)};
    const points=[a,start,end,b].map(p=>toScene(p,.02));
    overlays.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:0x2164ff,depthTest:false})));
    label(activeGroup,`${axis==='x'?'Общая длина':'Общая ширина'} ${Math.round(length*1000)} мм`,(start.x+end.x)/2,.3,(start.y+end.y)/2,'',true);
   }
  }
  rotationTarget=null;
  if(opts.interactive!==false){
   const selection=ids.size>1?groupRotation(floor,ids):null;
   if(selection){
    const owner=findElement(floor,selection.owner).element;
    rotationTarget={id:selection.owner,group:selection,elevation:verticalRange(owner)[1]};
   }else if(selected&&!selected.host&&elementVisible(selected.element,opts)){
    const element=selected.element;
    rotationTarget={id:element.id,element,elevation:isStructure(element)?element.elevation:0};
   }
  }
  function guideLine(a,b,color){
   const geometry=new THREE.BufferGeometry().setFromPoints([toScene(a),toScene(b)]);
   const line=new THREE.Line(geometry,new THREE.LineDashedMaterial({color,dashSize:.15,gapSize:.08,depthTest:false}));
   line.computeLineDistances();line.renderOrder=10;overlays.add(line);
  }
  if(opts.axes){
   const vertices=[];
   for(const {element,host} of axisElements(floor,opts)){
    const [low,high]=verticalRange(element,host),z=(low+high)/2,support=host||(isPileCap(element)?floor.structures.find(e=>e.id===element.pileId):null),tilts=elementTilts(element,support);
    const world=(p,height)=>{const value=applyElementTilts({...p,z:height},tilts);return new THREE.Vector3(value.x-6,floor.elevation+value.z,value.y-4.5);};
    for(const {center,direction,extent} of elementAxes(element,host)){
     vertices.push(world({x:center.x-direction.x*extent,y:center.y-direction.y*extent},z),world({x:center.x+direction.x*extent,y:center.y+direction.y*extent},z));
    }
    if(canMoveVertical(element)&&element.showAxes!==false){const {center}=elementFrame(element,host);vertices.push(world(center,low-.3),world(center,high+.3));}
   }
   if(vertices.length){
    const axes=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vertices),
     new THREE.LineDashedMaterial({color:0x2696ad,dashSize:.16,gapSize:.09,depthTest:false,transparent:true,opacity:.56}));
    axes.computeLineDistances();axes.renderOrder=9;overlays.add(axes);
   }
  }
  const guideBounds=new THREE.Box3().setFromObject(group);
  if(!guideBounds.isEmpty())ground.position.y=Math.min(ground.position.y,guideBounds.min.y-.08);
  const plane=opts.feedback?.plane;
  if(plane&&!guideBounds.isEmpty()){
   const corners=[];for(const x of [guideBounds.min.x,guideBounds.max.x])for(const y of [guideBounds.min.y,guideBounds.max.y])for(const z of [guideBounds.min.z,guideBounds.max.z])corners.push(projectView({x:x+6,y:z+4.5,z:y},plane.view));
   const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y),toWorld=p=>{const w=unprojectView(p,plane.view,plane.depth);return new THREE.Vector3(w.x-6,w.z,w.y-4.5);};
   for(const guide of opts.feedback.guides||[]){let {a,b}=guide;if(guide.component==='x'){a={x:a.x,y:Math.min(...ys)-.5};b={x:a.x,y:Math.max(...ys)+.5};}if(guide.component==='y'){a={x:Math.min(...xs)-.5,y:a.y};b={x:Math.max(...xs)+.5,y:a.y};}
    const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([toWorld(a),toWorld(b)]),new THREE.LineDashedMaterial({color:guide.axis?0x2696ad:0xbc43c5,dashSize:.08,gapSize:.05,depthTest:false}));line.computeLineDistances();overlays.add(line);
   }
   if(opts.feedback.marker){const marker=new THREE.Mesh(new THREE.SphereGeometry(Math.max(.002,Math.min(.05,distance*.003)),12,8),new THREE.MeshBasicMaterial({color:0x087f76,depthTest:false}));marker.position.copy(toWorld(opts.feedback.marker));overlays.add(marker);}
  }else for(const guide of opts.feedback?.guides||[]){let a=guide.a,b=guide.b;if(guide.component==='x'){a={x:guide.a.x,y:guideBounds.min.z+3.5};b={x:guide.a.x,y:guideBounds.max.z+5.5};}if(guide.component==='y'){a={x:guideBounds.min.x+5,y:guide.a.y};b={x:guideBounds.max.x+7,y:guide.a.y};}guideLine(a,b,guide.axis?0x2696ad:0xbc43c5);}
  scene.background=new THREE.Color(dark?0x1b2028:0xf7f8fa);ground.material.color.set(dark?0x202833:0xf3f5f7);if(fit)fitCamera();dirty=true;
 }
 function fitCamera(){const bounds=new THREE.Box3().setFromObject(group);if(bounds.isEmpty()){target.set(-6,(currentFloor?.elevation??0)+1,-4.5);distance=24;}else{bounds.getCenter(target);const size=bounds.getSize(new THREE.Vector3());distance=Math.max(.6,size.length()*1.5);}dirty=true;}
 function label(layer,text,x,y,z,id,selected){const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;const ctx=canvas.getContext('2d');ctx.fillStyle=dark?'#e6edf7':'#344257';if(selected)ctx.fillStyle='#2164ff';ctx.font='500 28px Segoe UI, Arial';ctx.textAlign='center';ctx.fillText(text,256,58);const texture=new THREE.CanvasTexture(canvas);const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:true}));sprite.position.set(x-6,y,z-4.5);sprite.scale.set(1.85,.35,1);sprite.userData.elementId=id;layer.add(sprite);}
 function resize(){const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);perspective.aspect=w/h;perspective.updateProjectionMatrix();orthographic.aspect=w/h;dirty=true;}
 const observer=new ResizeObserver(resize);observer.observe(container);
 function toScene(point,offset=0){return new THREE.Vector3(point.x-6,(currentFloor?.elevation??0)+offset+.05,point.y-4.5);}
 function updateInfiniteGuides(){
  if(!infiniteGuides.length)return;
  // Bound by the far corners of the visible volume without expanding model-fit bounds.
  const halfHeight=camera.isOrthographicCamera?camera.top:camera.far*Math.tan(camera.fov*Math.PI/360);
  const halfWidth=camera.isOrthographicCamera?camera.right:halfHeight*camera.aspect;
  const radius=Math.hypot(camera.far,halfWidth,halfHeight);
  const bounds={x:camera.position.x+6-radius,y:camera.position.z+4.5-radius,w:2*radius,h:2*radius};
  for(const {guide,line,height} of infiniteGuides){
   const points=clipInfiniteLine(guide.a,guide.b,bounds);
   line.visible=points.length===2;
   if(!line.visible)continue;
   const position=line.geometry.getAttribute('position');
   points.forEach((point,index)=>position.setXYZ(index,point.x-6,height,point.y-4.5));
   position.needsUpdate=true;
   line.geometry.computeBoundingSphere();
  }
 }
 function frameLoop(time=0){
  raf=requestAnimationFrame(frameLoop);
  const delta=(time-lastFrame)/1000;lastFrame=time;
  if(movementKeys.size&&container.clientWidth){const step=cameraStep(movementKeys,angle,delta,Math.max(.1,distance*.6)*(movementKeys.has('ShiftLeft')||movementKeys.has('ShiftRight')?3:1));target.add(new THREE.Vector3(step.x,step.y,step.z));dirty=true;}
  if(!container.clientWidth||!dirty)return;
  camera=preset==='orbit'?perspective:orthographic;
  const aspect=perspective.aspect,fittedDistance=distance*Math.max(1,1.25/aspect);
  if(preset==='orbit'){
   camera.up.set(0,1,0);camera.position.set(target.x+fittedDistance*Math.sin(polar)*Math.sin(angle),target.y+fittedDistance*Math.cos(polar),target.z+fittedDistance*Math.sin(polar)*Math.cos(angle));
  }else{
   const definition=VIEW_PRESETS[preset],span=fittedDistance*.7;camera.left=-span*aspect/2;camera.right=span*aspect/2;camera.top=span/2;camera.bottom=-span/2;camera.updateProjectionMatrix();
   camera.up.fromArray(definition.up);camera.position.copy(target).add(new THREE.Vector3(...definition.direction).multiplyScalar(fittedDistance));
  }
  ground.visible=preset!=='bottom';
  camera.lookAt(target);updateInfiniteGuides();renderer.render(scene,camera);
  const pose=`${preset}:${angle.toFixed(3)}:${polar.toFixed(3)}`;if(pose!==lastPose){lastPose=pose;gestures.pose?.({preset,angle,polar});}
  rotationButton.hidden=true;
  if(rotationTarget){
   const {group:selection,element,elevation}=rotationTarget;
   const sideView=selection&&!['orbit','top','bottom'].includes(preset);
   const handle=selection?{x:selection.center.x,y:preset==='bottom'?selection.bottom+.4:selection.top-.4}:transformHandles(element,null,.035).find(h=>h.key==='rotate');
   if(handle){
    const screen=toScene(sideView?selection.center:handle,elevation).project(camera);
    if(sideView)screen.y+=60/container.clientHeight;
    if(Math.abs(screen.x)<.93&&Math.abs(screen.y)<.91&&Math.abs(screen.z)<1){
     rotationButton.style.left=(screen.x+1)*50+'%';rotationButton.style.top=(1-screen.y)*50+'%';
     rotationButton.setAttribute('aria-label',selection?'Повернуть группу вокруг Z':'Повернуть элемент вокруг Z');
     rotationButton.hidden=false;
    }
   }
  }
  dirty=false;
 }
 function setRay(event,offsetX=0){
  const r=renderer.domElement.getBoundingClientRect();
  pointer.set((event.clientX+offsetX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);
  raycaster.setFromCamera(pointer,camera);
 }
 function pick(event){
  setRay(event);
  raycaster.params.Line.threshold=(camera.isOrthographicCamera?(camera.top-camera.bottom):2*camera.position.distanceTo(target)*Math.tan(camera.fov*Math.PI/360))/container.clientHeight*2;
  if(!activeGroup)return;
  activeGroup.updateWorldMatrix(true,true);
  const pickables=[...activeGroup.children,...infiniteGuides.map(({line})=>line).filter(line=>line.visible)];
  const hits=raycaster.intersectObjects(pickables,true).filter(hit=>{const id=hit.object.userData.elementId;if(!id)return false;const item=findElement(currentFloor,id);return hit.object.isMesh||['room','dimension','guide'].includes(item?.element.kind);});
  return hits.find(hit=>hit.object.material.opacity!==0)||hits[0];
 }
 function groundPoint(event,offsetX=0,planeY=currentFloor?.elevation??0){
  setRay(event,offsetX);
  const p=raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-planeY),new THREE.Vector3());
  return p?{x:p.x+6,y:p.z+4.5}:null;
 }
 function planePoint(event,view,origin,offsetX=0){
  setRay(event,offsetX);const normal=new THREE.Vector3(...VIEW_PRESETS[view].direction),point=raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal,origin),new THREE.Vector3());
  return point?projectView({x:point.x+6,y:point.z+4.5,z:point.y},view):null;
 }
 function selectInView(rect){
  const view=container.getBoundingClientRect(),byId=new Map();
  if(!activeGroup)return [];
  activeGroup.updateWorldMatrix(true,true);
  activeGroup.traverse(object=>{
   const id=object.userData.elementId;
   if(!id)return;
   if(!byId.has(id))byId.set(id,new THREE.Box3());
   byId.get(id).expandByObject(object);
  });
  const ids=[];
  for(const [id,bounds] of byId){
   const xs=[],ys=[];
   for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
    const p=new THREE.Vector3(x,y,z).project(camera);
    if(p.z<-1||p.z>1)continue;
    xs.push(view.left+(p.x+1)*view.width/2);ys.push(view.top+(1-p.y)*view.height/2);
   }
   if(!xs.length)continue;
   const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
   const matches=rect.crossing?left<=rect.right&&right>=rect.left&&top<=rect.bottom&&bottom>=rect.top
    :left>=rect.left&&right<=rect.right&&top>=rect.top&&bottom<=rect.bottom;
   if(matches)ids.push(id);
  }
  return ids;
 }
 function cancelSelection(){
  if(drag?.mode!=='select')return false;
  drag=null;marquee.hidden=true;return true;
 }
 const clientPoint=event=>({x:event.clientX,y:event.clientY});
 const screenRotationPoint=(event,plane)=>({x:plane.center.x+(event.clientX-plane.x)*.01,y:plane.center.y+(event.clientY-plane.y)*.01});
 container.addEventListener('contextmenu',event=>event.preventDefault());
 container.addEventListener('pointerdown',event=>{
  if(drag||!event.isPrimary||![0,1,2].includes(event.button))return;
  const rotate=event.target===rotationButton||rotationButton.contains(event.target);
  if(!rotate&&event.target!==renderer.domElement)return;
  const start=clientPoint(event),extend=extendSelection(event);
  renderer.domElement.focus({preventScroll:true});
  if(event.button!==0)drag={mode:'orbit',start,angle,polar};
  else if(rotate&&rotationTarget&&!event.ctrlKey&&!event.metaKey){
   const {group,elevation,id}=rotationTarget;
   const planeY=(currentFloor?.elevation??0)+elevation+(group ? .05 : 0);
   let rotationPlane=null;
   if(group&&!['orbit','top','bottom'].includes(preset)){
    const screen=toScene(group.center,elevation).project(camera),rect=renderer.domElement.getBoundingClientRect();
    rotationPlane={center:group.center,x:rect.left+(screen.x+1)*rect.width/2,y:rect.top+(1-screen.y)*rect.height/2};
   }
   const point=rotationPlane?screenRotationPoint(event,rotationPlane):groundPoint(event,0,planeY);
   if(!point)return;
   drag={mode:'transform',start,planeY,rotationPlane};
   gestures.start?.(id,point,group?'rotate-group':'rotate');
  }else{
   const hit=pick(event),id=hit?.object.userData.elementId||(rotate?rotationTarget?.id:null);
   const planeY=hit?.point.y??currentFloor?.elevation??0,point=groundPoint(event,0,planeY)||(hit?{x:hit.point.x+6,y:hit.point.z+4.5}:null);
   if(id&&point&&!extend&&gestures.vertical?.()){
    const scale=camera.isOrthographicCamera?(camera.top-camera.bottom)/container.clientHeight:2*camera.position.distanceTo(hit.point)*Math.tan(camera.fov*Math.PI/360)/container.clientHeight;
    const origin={...point,z:hit.point.y,view:preset==='orbit'?'front':preset};drag={mode:'vertical',start,origin,scale};gestures.start?.(id,origin,'vertical');
   }else if(id&&point&&!extend&&preset!=='orbit'){
    const origin=hit.point.clone(),projected=planePoint(event,preset,origin),depth=['top','bottom'].includes(preset)?hit.point.y:['front','back'].includes(preset)?hit.point.z+4.5:hit.point.x+6;
    drag={mode:'view-plane',start,view:preset,origin};gestures.start?.(id,{...projected,view:preset,depth},'view-plane');
   }else if(id&&point&&!extend){
    drag={mode:'transform',start,planeY};
    gestures.start?.(id,point);
   }else drag={mode:'select',start,id,extend};
  }
  event.preventDefault();container.setPointerCapture(event.pointerId);
 });
 container.addEventListener('pointermove',event=>{
  if(!drag){renderer.domElement.style.cursor=pick(event)?'grab':'default';return;}
  const point=clientPoint(event),dx=point.x-drag.start.x,dy=point.y-drag.start.y;
  drag.active ||= Math.hypot(dx,dy)>=4;
  if(!drag.active)return;
  if(drag.mode==='view-plane'){
   const point=planePoint(event,drag.view,drag.origin),adjacent=planePoint(event,drag.view,drag.origin,1);
   if(point&&adjacent)gestures.move?.({...point,view:drag.view},event.shiftKey,event.altKey,Math.hypot(point.x-adjacent.x,point.y-adjacent.y));
  }else if(drag.mode==='vertical'){
   gestures.move?.({...drag.origin,z:drag.origin.z-dy*drag.scale},event.shiftKey,event.altKey,drag.scale);
  }else if(drag.rotationPlane){
   gestures.move?.(screenRotationPoint(event,drag.rotationPlane),event.shiftKey,event.altKey,.01);
  }else if(drag.mode==='transform'){
   const world=groundPoint(event,0,drag.planeY),adjacent=groundPoint(event,1,drag.planeY);
   if(world&&adjacent)gestures.move?.(world,event.shiftKey,event.altKey,Math.hypot(world.x-adjacent.x,world.y-adjacent.y));
  }else if(drag.mode==='select'){
   showSelectionBox(marquee,selectionBounds(drag.start,point),container.getBoundingClientRect());
  }else{
   if(preset!=='orbit'){preset='orbit';gestures.orientation?.('orbit');}
   angle=drag.angle-dx*.007;polar=Math.max(.25,Math.min(1.47,drag.polar-dy*.005));dirty=true;
  }
 });
 container.addEventListener('pointerup',event=>{
  const gesture=drag;drag=null;marquee.hidden=true;
  if(gesture?.mode==='orbit'&&event.button===2&&!gesture.active){
   const hit=pick(event);
   gestures.context?.(event,hit?.object.userData.elementId,hit?{x:hit.point.x+6,y:hit.point.z+4.5}:null);
  }
  if(['transform','vertical','view-plane'].includes(gesture?.mode))gestures.end?.();
  if(gesture?.mode==='select'){
   if(gesture.active)gestures.selectMany?.(selectInView(selectionBounds(gesture.start,clientPoint(event))),gesture.extend);
   else if(gesture.id||!gesture.extend)onSelect(gesture.id,gesture.extend);
  }
 });
 function cancelDrag(){
  const gesture=drag;drag=null;marquee.hidden=true;
  if(['transform','vertical','view-plane'].includes(gesture?.mode))gestures.cancel?.();
 }
 container.addEventListener('pointercancel',cancelDrag);
 container.addEventListener('lostpointercapture',cancelDrag);
 renderer.domElement.addEventListener('wheel',e=>{e.preventDefault();distance=Math.max(.55,Math.min(Math.max(300,distance),distance*Math.exp(e.deltaY*.001)));dirty=true;},{passive:false});
 frameLoop();return {update:build,resize,cancelSelection,setMovementKey(key,down){down?movementKeys.add(key):movementKeys.delete(key);},clearMovement(){movementKeys.clear();},setPreset(next){if(next==='orbit'||VIEW_PRESETS[next]){preset=next;fitCamera();}},reset(){angle=.76;polar=.79;fitCamera();},facade(){preset='front';gestures.orientation?.('front');fitCamera();},dispose(){cancelAnimationFrame(raf);observer.disconnect();clearLayers();for(const maps of textures.values())for(const texture of Object.values(maps))texture.dispose();for(const material of sharedMaterials)material.dispose();renderer.dispose();}};
}
