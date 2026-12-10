import {buildingFloor,clone,createDemo,createEmptyProject,foundationFloor,isFoundationFloor,newFloor,updateFloorSettings,wallLength,uid,projectPoint,canPlaceOpening,polygonArea,validateProject,DOOR_SWINGS} from './model.js';
import {renderPlan,exportSVG,planBounds} from './plan.js';
import {hydrateIcons} from './icons.js';
import {findElement,listElements,elementPosition,translateElement,translateSelection,detachFixings,makeFurniture,setOpeningDoor,moveSelectionToFloor,FLOOR_COLLECTIONS,FURNITURE_TYPES,assemblySelection} from './elements.js';
import {loadProjects,saveProjects,CATALOG_KEY,LEGACY_KEY} from './project-store.js';
import {elementFrame,elementAngle,elementAnchors,transformHandles,resizeElement,rotateElement,setElementAngle,normalAngle,length,sub,isSimplePolygon,groupRotation,rotateSelection} from './transforms.js';
import {groupRotationOverlay} from './editor-overlay.js';
import {snapTargets,snapPoint,snapTranslation,snapWallPoint,alignWallDraft,snapWallTranslation,INTERSECTION_ROLE} from './snapping.js';
import {AXIS_TYPES,extendSelection,selectInPlan,selectionBounds,showSelectionBox} from './selection.js';
import {angleLabel,angleRadius,angleValue,linearDimensionOffset} from './annotations.js';
import {embedMaterialImages,materialNames} from './materials.js';
import {STRUCTURE_TYPES,isStructure,isRoundStructure,isPileCap,linkedPileSelection,makeStructure,pileCapFor} from './structures.js';
import {endpointAtLength,rulerTicks,segmentMeasurement} from './measurements.js';
import {canTiltElement,setElementTilt,tiltFields} from './spatial.js';
import {GUIDE_STYLES} from './construction-guides.js';
import {openBearingFoundationWizard,openFoundationWizard} from './foundation-wizard.js';
import {pileAreaPoints} from './pile-layout.js';
import {snapToGrid,validGridStep} from './grid.js';
import {isFastener,isRingFastener,capHoles,capHoleSettings} from './hardware.js';
import {boardMountPoints,boardFasteners,syncBoardMounts} from './board-mounts.js';
import {canMoveVertical,translateVertical,verticalRange} from './vertical.js';
import {VIEW_PRESETS,renderOrthographic,orthographicBounds,selectOrthographic,viewDelta,exportOrthographic,projectView,feedbackForView} from './views.js';
import {viewSnapSet,snapViewTranslation} from './view-snapping.js';
import {createViewCube} from './view-cube.js';
import {autoPlaceOnSurface,seatOnSurface,canSurfacePlace,canFixPart,partCapContacts,createPartFixings,distributeDrilling} from './assembly.js';
import {commonProperties,applyBulkProperty} from './bulk-properties.js';
import {ELEMENT_GROUPS,canSetTransparency,isTransparent,isElementShown,setGroupVisibility,visibleFloor} from './visibility.js';
import {buildEstimate,estimateCSV} from './estimate.js';
import {rimBoardSegments} from './structures.js';
import {makeStair,stairOutline,STAIR_LIMITS,STAIR_NAMES,upperStairFloors} from './stairs.js';
import {withStairOpenings} from './stair-openings.js';

const $=id=>document.getElementById(id),$$=selector=>[...document.querySelectorAll(selector)];
const STORAGE_KEY=LEGACY_KEY,PREFS_KEY='bim-workspace-preferences-v1';
const fmt=(value,digits=0)=>Number(value).toLocaleString('ru-RU',{maximumFractionDigits:digits});
const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let project=createDemo(),projects=[],loadWarning='',preferences={dark:false,grid:true,gridSnap:false,gridStep:.25,labels:true,dimensions:true,snap:true,axes:true,guides:true,allFloors:false,textures:true,rulers:true,holeXray:false,surfacePlacement:true,axisTypes:{}};
try{({project,projects}=loadProjects(localStorage));const prefs=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');for(const k of Object.keys(preferences))if(typeof prefs[k]==='boolean'&&k!=='axisTypes')preferences[k]=prefs[k];if(validGridStep(prefs.gridStep))preferences.gridStep=prefs.gridStep;for(const kind of Object.keys(AXIS_TYPES))if(prefs.axisTypes?.[kind]===false)preferences.axisTypes[kind]=false;}catch{loadWarning='Не удалось прочитать локальное сохранение. Открыт пример; исходное сохранение не изменено.';}
let floorId=buildingFloor(project).id,tool='select',view='plan',draft=[],hover=null,pan=null,spaceHeld=false,section=false,scene=null,scenePromise=null;
let structureType='pile';
let constructionType='dashed';
let stairDraft=null;
let pileArea=null,pileAreaType='screwPile',pileSpacing=1.5;
let measuredLine=null;
let numericDirection=null;
let inspectorTab='geometry';
let planDirection='top',verticalMode=false;
let sceneDirection='orbit',planCube,sceneCube;
let boardBindingTarget=null,boardBindingMounts=[];
const treeOpen=new Set(),treeSeen=new Set();
let selectedIds=new Set(buildingFloor(project).walls.filter(w=>w.id==='СТ-014').map(w=>w.id)),marquee=null;
let history=[],future=[],toastTimer,saveFailed=false,movement=null,editorFeedback={},baseCamera={x:-2.1,y:-2.4,w:16.2,h:16},camera={...baseCamera};
let cursorPoint={x:0,y:0};
const floor=()=>project.floors.find(f=>f.id===floorId)||buildingFloor(project);
const displayFloor=level=>withStairOpenings(level,project.floors);
const otherFloors=()=>preferences.allFloors?project.floors.filter(f=>f.id!==floorId):[];
function foundationWallReference(){
 const source=buildingFloor(project);
 if(!isFoundationFloor(floor())||source.id===floorId)return null;
 return {...source,slabs:[],structures:[],furniture:[],stairs:[],rooms:[],dimensions:[],construction:[]};
}
const planReferenceFloors=()=>preferences.allFloors?otherFloors():[foundationWallReference()].filter(Boolean);
const elevation=value=>(value===0?'±':value>0?'+':'')+fmt(value,3);
function singleSelection(){return selectedIds.size===1?selectedIds.values().next().value:null;}
function selected(){return findElement(floor(),singleSelection());}
function setSelection(ids){selectedIds=new Set(ids);}
function snapshot(){return {project:clone(project),floorId,selection:[...selectedIds]};}
function restore(state){const changedFloor=floorId!==state.floorId;project=clone(state.project);floorId=state.floorId;setSelection(state.selection);draft=[];hover=null;editorFeedback={};save();if(changedFloor)fitPlan();render();}
function mutate(action,message,showError=toast){const before=snapshot();try{action();validateProject(project);}catch(error){project=before.project;floorId=before.floorId;setSelection(before.selection);render();showError(error.message||'Не удалось изменить элемент.');return false;}history.push(before);if(history.length>60)history.shift();future=[];project.updatedAt=new Date().toISOString();save();render();if(message)toast(message);return true;}
function save(){try{projects=saveProjects(localStorage,projects,project);saveFailed=false;$('save-state').querySelector('span').textContent='Сохранено на устройстве';return true;}catch{saveFailed=true;$('save-state').querySelector('span').textContent='Не сохранено';toast('Хранилище браузера недоступно. Скачайте проект через «Экспорт».');return false;}}
function savePreferences(){try{localStorage.setItem(PREFS_KEY,JSON.stringify(preferences));}catch{/* Preferences are optional. */}}
function toast(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,4200);}
function sceneOptions(){
 return {dark:preferences.dark,section,labels:preferences.labels,dimensions:preferences.dimensions,
  axes:preferences.axes,axisTypes:preferences.axisTypes,feedback:editorFeedback,interactive:tool==='select',
  floors:preferences.allFloors?project.floors.map(displayFloor):null,holeXray:preferences.holeXray,textures:preferences.textures};
}
function refreshScene(){if(view!=='plan')scene?.update(displayFloor(floor()),selectedIds,sceneOptions());}
function selectMany(ids,extend=false){
 setSelection(extend?[...selectedIds,...ids]:ids);
 editorFeedback={};
 renderPlanView();renderInspector();$('inspector-content').scrollTop=0;refreshScene();updateEditButtons();
}
function select(id,extend=false){
 if(extend&&id){const next=new Set(selectedIds);if(next.has(id))next.delete(id);else next.add(id);selectMany(next);}
 else selectMany(id?[id]:[]);
}
function updateEditButtons(){$('undo').disabled=!history.length;$('redo').disabled=!future.length;$('copy-button').disabled=!selectedIds.size;$('delete-button').disabled=!selectedIds.size;}
function fitPlan(){baseCamera=planDirection==='top'?planBounds(floor(),planReferenceFloors()):orthographicBounds([floor(),...otherFloors()],planDirection);camera={...baseCamera};renderPlanView();}
function updateViewBox(){$('plan-svg').setAttribute('viewBox',`${camera.x} ${camera.y} ${camera.w} ${camera.h}`);$('zoom-value').textContent=fmt(baseCamera.w/camera.w*100)+'%';renderRulers();}
function renderRulers(){
 const matrix=$('plan-svg').getScreenCTM(),visible=preferences.rulers&&matrix?.a>0&&$('drawing-surface').clientWidth>0;
 for(const id of ['plan-ruler-x','plan-ruler-y','plan-ruler-unit'])$(id).hidden=!visible;
 if(!visible)return;
 for(const axis of ['x','y']){
  const horizontal=axis==='x',node=$('plan-ruler-'+axis),bounds=node.getBoundingClientRect();
  const zero=horizontal?matrix.e-bounds.left:matrix.f-bounds.top,size=horizontal?bounds.width:bounds.height;
  const layout=`${zero}/${size}/${matrix.a}`;
  if(node.dataset.layout===layout)continue;
  node.dataset.layout=layout;
  const ticks=rulerTicks(-zero/matrix.a,(size-zero)/matrix.a,matrix.a);
  let svg='';
  for(const tick of ticks){
   const p=Math.round(zero+tick.value*matrix.a)+.5,mark=tick.major?7:4;
   const line=horizontal?`M${p} 22v-${mark}`:`M24 ${p}h-${mark}`;
   svg+=`<path d="${line}" stroke="currentColor" opacity=".55"/>`;
   if(tick.major)svg+=horizontal
    ?`<text x="${p+3}" y="11">${fmt(tick.value*1000)}</text>`
    :`<text x="11" y="${p+1}" text-anchor="middle" transform="rotate(-90 11 ${p+1})">${fmt(tick.value*1000)}</text>`;
  }
  node.innerHTML=`<svg fill="currentColor" width="${bounds.width}" height="${bounds.height}">${svg}</svg>`;
 }
}
function zoom(factor,center){
 const next=Math.max(.25,Math.min(Math.max(100,baseCamera.w*6),camera.w*factor));
 if(camera.w===next)return;
 const scale=next/camera.w,anchor=center||{x:camera.x+camera.w/2,y:camera.y+camera.h/2};
 camera.x=anchor.x+(camera.x-anchor.x)*scale;camera.y=anchor.y+(camera.y-anchor.y)*scale;
 camera.w=next;camera.h*=scale;renderPlanView();
}
function pixelUnit(){return 1/($('plan-svg').getScreenCTM()?.a||50);}
function visiblePlanBounds(){
 const svg=$('plan-svg'),matrix=svg.getScreenCTM(),rect=svg.getBoundingClientRect();
 if(!matrix?.a||!matrix.d||!rect.width||!rect.height)return camera;
 return {x:(rect.left-matrix.e)/matrix.a,y:(rect.top-matrix.f)/matrix.d,w:rect.width/matrix.a,h:rect.height/matrix.d};
}
function renderPlanView(){
 updateViewBox();
 const bounds=visiblePlanBounds();
 if(planDirection!=='top'){
  $('draw-length-form').hidden=true;$('measure-result').hidden=true;
  const unit=pixelUnit();
  $('plan-svg').innerHTML=renderOrthographic([...otherFloors(),floor()].map(displayFloor),planDirection,{selectedIds,unit,dark:preferences.dark,grid:preferences.grid,gridStep:preferences.gridStep,holeXray:preferences.holeXray,textures:preferences.textures,feedback:editorFeedback,bounds,axes:preferences.axes,axisTypes:preferences.axisTypes})+(planDirection==='bottom'&&tool==='select'&&selectedIds.size>1?groupRotationOverlay(floor(),selectedIds,unit,true):'');
  return;
 }
 const start=drawingStart();
 if(start&&!numericDirection)numericDirection={x:start.x+1,y:start.y};
 const effectiveHover=start&&drawLengthValue()!==null?endpointAtLength(start,hover||numericDirection,drawLengthValue()):hover;
 const points=draft.length?[...draft,...(effectiveHover?[effectiveHover]:[])]:[];
 const wallPreview=tool==='wall'&&points.length===2&&length(sub(points[1],points[0]))>=.2?drawnWall('',...points):null;
 let structurePreview;
 if(tool==='structure'&&effectiveHover){
  const shape=STRUCTURE_TYPES[structureType].shape;
  if(shape==='round'||shape==='rect'||shape==='fastener')structurePreview=makeStructure(structureType,'',[shape==='fastener'&&preferences.snap?nearestCapHole(effectiveHover)?.point||effectiveHover:effectiveHover]);
  else if(shape==='line'&&points.length===2){structurePreview=makeStructure(structureType,'',points);if(structureType==='rimBoard'&&preferences.snap){mountBoard(structurePreview,points);try{syncBoardMounts({structures:[...floor().structures,structurePreview]});}catch{delete structurePreview.mounts;}}}
 }
 if(structurePreview&&preferences.surfacePlacement)autoPlaceOnSurface(floor(),structurePreview);
 let stairPreview;
 if(tool==='stair'&&points.length>=2){
  try{
   const candidate=makeStair(stairDraft.type,'',points,stairDraft);
   if(candidate.type==='spiral'||isSimplePolygon(stairOutline(candidate)))stairPreview=candidate;
  }catch{/* The centerline stays visible while a provisional flight is too short. */}
 }
 const measurement=tool==='measure'
  ?(draft.length&&effectiveHover?{a:draft[0],b:effectiveHover}:measuredLine?.floorId===floorId?measuredLine:null):null;
 const drawMeasurement=start&&effectiveHover&&tool!=='measure'?{a:start,b:effectiveHover}:null;
 const dimensionDraft=tool==='dimension'&&draft.length===2
  ?{a:draft[0],b:draft[1],offset:Math.max(-100,Math.min(100,linearDimensionOffset(draft[0],draft[1],hover||draft[1])))}:null;
 renderMeasurement(measurement);
 renderDrawingInput(start,drawMeasurement);
 $('plan-svg').innerHTML=renderPlan(displayFloor(floor()),{selectedId:singleSelection(),selectedIds,grid:preferences.grid,gridStep:preferences.gridStep,labels:preferences.labels,dimensions:preferences.dimensions||['angle','dimension'].includes(tool),dark:preferences.dark,holeXray:preferences.holeXray,textures:preferences.textures,interactive:tool==='select',axes:preferences.axes,axisTypes:preferences.axisTypes,unit:pixelUnit(),feedback:feedbackForView(editorFeedback,'top'),bounds,referenceFloors:planReferenceFloors().map(displayFloor),draft:['angle','measure'].includes(tool)||dimensionDraft||wallPreview?[]:points,infiniteDraft:tool==='construction'&&constructionType==='infinite',angleDraft:tool==='angle'?points:null,wallPreview,structurePreview,stairPreview,measurement,pileArea,drawMeasurement,dimensionDraft}).content;
}
function drawingStart(){
 if(!draft.length)return null;
 if(tool==='dimension')return draft.length===1?draft[0]:null;
 if(tool==='stair'&&stairDraft.type==='angled')return draft.at(-1);
 if(['wall','room','slab','measure','angle'].includes(tool))return tool==='angle'?draft[0]:draft.at(-1);
 if(tool==='construction'&&constructionType!=='point')return draft[0];
 if(tool==='structure'&&['line','contour'].includes(STRUCTURE_TYPES[structureType].shape))return draft.at(-1);
 return null;
}
function drawLengthValue(){
 const value=$('draw-length').value.trim().replace(',','.');
 const parsed=Number(value)/1000;
 return value&&Number.isFinite(parsed)&&parsed>0?parsed:null;
}
function renderDrawingInput(start,measurement){
 const form=$('draw-length-form');form.hidden=!start;
 if(!start){$('draw-length').value='';numericDirection=null;return;}
 $('draw-length').placeholder=measurement?String(Math.round(segmentMeasurement(measurement.a,measurement.b).distance*1000)):'Введите длину';
}
function commitDrawingLength(){
 const start=drawingStart(),value=drawLengthValue();
 if(!start||value===null){toast('Введите длину больше нуля в миллиметрах.');return;}
 const max=tool==='wall'||tool==='structure'&&STRUCTURE_TYPES[structureType].shape==='line'?100:2000;
 if(value>max){toast('Максимальная длина — '+fmt(max*1000)+' мм.');return;}
 const endpoint=endpointAtLength(start,numericDirection||{x:start.x+1,y:start.y},value);
 $('draw-length').value='';numericDirection=null;hover=null;editorFeedback={};
 choosePoint(endpoint,{target:$('plan-svg'),detail:1,altKey:true});
 renderPlanView();
}
function renderMeasurement(measurement){
 const panel=$('measure-result');
 panel.hidden=!measurement;
 if(!measurement)return;
 panel.setAttribute('aria-live',measurement===measuredLine?'polite':'off');
 const {distance,dx,dy,angle}=segmentMeasurement(measurement.a,measurement.b);
 const summary=`<strong>${fmt(distance*1000)} мм</strong><span>ΔX ${fmt(dx*1000)} мм</span><span>ΔY ${fmt(dy*1000)} мм</span><span>${fmt(angle,1)}°</span>`;
 if(panel.innerHTML!==summary)panel.innerHTML=summary;
}

const floorsByElevation=()=>[...project.floors].sort((a,b)=>Number(isFoundationFloor(a))-Number(isFoundationFloor(b))||b.elevation-a.elevation);
const floorLabel=f=>`${f.name} · ${elevation(f.elevation)} м`;
function floorOptions(){
 return floorsByElevation().map(f=>`<option value="${escapeHTML(f.id)}" ${f.id===floorId?'selected':''}>${escapeHTML(floorLabel(f))}</option>`).join('');
}
function chooseFloor(id){
 if(id===floorId||!project.floors.some(level=>level.id===id))return;
 floorId=id;setSelection([]);draft=[];hover=null;pileArea=null;measuredLine=null;editorFeedback={};section=false;
 if(tool==='stair')setTool('select');
 if(!preferences.allFloors)fitPlan();
 render();
}
function renderFloors(){
 const list=$('floors-list');list.replaceChildren();
 for(const f of floorsByElevation()){
  const button=document.createElement('button');button.className='floor-item'+(f.id===floorId?' active':'');
  button.dataset.floor=f.id;button.title=floorLabel(f);
  button.setAttribute('aria-pressed',String(f.id===floorId));
  button.innerHTML=`<i data-icon="${isFoundationFloor(f)?'foundation':'layers'}"></i><span></span>`+(f.id===floorId?'<i class="floor-eye" data-icon="eye"></i>':'');
  button.querySelector('span').textContent=f.name;button.addEventListener('click',()=>chooseFloor(f.id));list.append(button);
 }
 hydrateIcons(list);
 $('working-floor').innerHTML=floorOptions();
 const current=floor(),heightButton=$('edit-floor'),foundation=isFoundationFloor(current);
 heightButton.querySelector('span').textContent=foundation?'Параметры':`Высота ${fmt(current.height,3)} м`;
 const label=foundation?'Настроить уровень фундамента':'Изменить высоту этажа';
 heightButton.title=label;heightButton.setAttribute('aria-label',label);
 $('show-all-floors').checked=preferences.allFloors;
}
function render(){
 document.body.classList.toggle('dark',preferences.dark);$('project-title').textContent=project.name;$('tree-project-title').textContent=project.name;
 document.title=project.name+' — Проект';const level=floor();
 $('plan-title').textContent=(preferences.allFloors?'Все этажи · Рабочий: ':'План · ')+level.name;
 $('floor-elevation').textContent=elevation(level.elevation)+' м';
 $('model-title').textContent='3D · '+(section?'Отсечка':preferences.allFloors?'Все этажи':level.name);
 $('element-count').textContent=isFoundationFloor(level)?'Элементов · '+listElements(level).length:`${level.walls.length} стен · ${level.walls.reduce((s,w)=>s+w.openings.length,0)} проёмов`;
 renderFloors();renderPlanView();renderInspector();updateToolHint();updateEditButtons();applyPreferenceButtons();updateCoordinates();refreshScene();
}
function propertyInput(key,label,value,{min=0,max=100000,step=10,unit='мм'}={}){return `<div class="property-row"><label for="property-${key}">${label}</label><div class="input-unit"><input id="property-${key}" data-property="${key}" type="number" value="${value}" min="${min}" max="${max}" step="${step}" aria-label="${label}"><span>${unit}</span></div></div>`;}
function sectionTitle(title){return `<h2 class="section-heading">${title}</h2>`;}
function structureProperties(e){
 if(isFastener(e)){
  const ring=isRingFastener(e),nutFactor=e.type==='nut'?Math.cos(Math.PI/6):1,inputs=[['diameter',ring?'Диаметр отверстия':'Диаметр стержня',e.diameter,1,Math.floor((e.headDiameter-.001)*nutFactor*1000)],['height',ring?'Толщина':'Длина стержня',e.height,Math.max(.5,(e.threadPitch||0)*2000),2000],['headDiameter',ring?'Наружный габарит':'Габарит головки',e.headDiameter,Math.ceil(e.diameter/nutFactor*1000)+1,400]];
  if(e.headHeight!==undefined)inputs.push(['headHeight','Высота головки',e.headHeight,.5,100]);
  if(e.threadPitch!==undefined)inputs.push(['threadPitch','Шаг резьбы',e.threadPitch,.5,Math.min(20,e.height*500)]);
  if(e.ringPitch!==undefined)inputs.push(['ringPitch','Шаг кольцевой насечки',e.ringPitch,.5,Math.min(20,e.height*500)]);
  return inputs.map(([key,label,value,min,max])=>propertyInput(key,label,Number((value*1000).toFixed(2)),{min,max,step:.01})).join('')+'<p class="property-note">Стержень направлен вниз от отметки установки. Поворот и наклоны доступны во вкладке «Положение».</p>';
 }
 const dimensions=[],shape=STRUCTURE_TYPES[e.type].shape;
 const screw=e.type==='screwPile';
 if(shape==='line')dimensions.push(['length','Длина',wallLength(e),50,100000],['thickness',e.type==='rim'?'Ширина пакета':'Ширина сечения',e.thickness,20,10000]);
 if(shape==='round')dimensions.push(['diameter',screw?'Диаметр ствола':'Диаметр',e.diameter,50,screw?Math.floor(e.bladeDiameter*1000+1e-7)-10:10000]);
 if(screw)dimensions.push(
  ['bladeDiameter','Диаметр лопасти',e.bladeDiameter,Math.ceil(e.diameter*1000-1e-7)+10,10000],
  ['bladePitch','Шаг витка',e.bladePitch,10,Math.floor((e.height*.7-e.bladeThickness)*1000+1e-7)],
  ['bladeThickness','Толщина лопасти',e.bladeThickness,2,Math.min(60,Math.floor((e.height*.7-e.bladePitch)*1000+1e-7))]);
 if(shape==='rect')dimensions.push(['w','Ширина',e.w,50,30000],['d','Длина в плане',e.d,50,30000]);
 const heightLabel=e.kind==='framing'?'Высота сечения':shape==='round'?'Длина сваи':shape==='contour'?'Толщина плиты':isPileCap(e)?'Толщина пластины':'Высота';
 dimensions.push(['height',heightLabel,e.height,screw?Math.ceil((e.bladePitch+e.bladeThickness)*1000/.7):isPileCap(e)?5:20,30000]);
 if(e.gauge!==undefined)dimensions.push(['gauge','Толщина профиля',e.gauge,1,Math.floor(1000*Math.min(.9*e.thickness,.45*e.height))]);
 const holes=isPileCap(e)?capHoleSettings(e):null;
 const holeFields=holes?sectionTitle('Крепёжные отверстия')+`<div class="property-row"><label for="property-holeCount">Количество</label><select id="property-holeCount" data-property="holeCount">${[0,2,4,8].map(count=>`<option value="${count}" ${holes.count===count?'selected':''}>${count||'Без отверстий'}</option>`).join('')}</select></div>`
  +propertyInput('holeDiameter','Диаметр отверстия',Number((holes.diameter*1000).toFixed(2)),{min:3,max:60,step:.1})
  +propertyInput('holeInset','От края до центра',Number((holes.inset*1000).toFixed(2)),{min:0,max:15000,step:.1})+'<p class="property-note">Сквозные отверстия. Их центры доступны для привязки деталей.</p>':'';
 return dimensions.map(([key,label,value,min,max])=>propertyInput(key,label,Math.round(1000*value),{min,max,step:1})).join('')+holeFields
  +(e.type==='rim'?`<p class="property-note">Пакет из 3 досок ${fmt(e.height*1000)} × ${fmt(e.thickness*1000/3)} мм. На прямых углах торцы досок соединяются вразбежку.</p>`:'');
}
function positionProperties(e,host){
 if(host)return propertyInput('position','От начала стены',Math.round(e.position*1000),{min:0,max:100000,step:1})
  +'<p class="property-note">Проём перемещается вдоль стены. Наклон задаётся в свойствах стены.</p>';
 const pos=elementPosition(e),rotatable=!isRoundStructure(e)&&!(e.kind==='guide'&&e.type==='point'),tiltable=canTiltElement(e);
 const reference=e.mode==='angle'?'Вершина угла':e.a?'Начало элемента':e.points?'Центр по вершинам контура'
  :e.kind==='guide'?'Опорная точка':isRoundStructure(e)||isPileCap(e)||isFastener(e)?'Центр элемента':'Начальный угол элемента';
 let fields=`<p class="property-note position-reference">${reference}</p>`;
 fields+=propertyInput('x','Координата X',Math.round(pos.x*1000),{min:-1000000,max:1000000,step:1})
  +propertyInput('y','Координата Y',Math.round(pos.y*1000),{min:-1000000,max:1000000,step:1});
 if(isStructure(e)){
  if(isPileCap(e)&&e.pileId!==undefined){
   fields+=`<div class="property-row"><span class="field-label">Верх от отметки этажа</span><strong>${fmt(e.elevation*1000)} мм</strong></div><p class="property-note">Оголовок следует за сваей. Углы X и Y задают его дополнительный наклон.</p>`;
  }else fields+=propertyInput('elevation',isFastener(e)?'Отметка установки':'Верх от отметки этажа',Math.round(e.elevation*1000),{min:-100000,max:isPileCap(e)?130000:100000,step:1});
 }else if(canMoveVertical(e)&&!host)fields+=propertyInput('baseElevation',e.kind==='slab'?'Верх от отметки этажа':'Низ от отметки этажа',Math.round((e.baseElevation||0)*1000),{min:-100000,max:100000,step:1});
 if(rotatable||tiltable)fields+=sectionTitle('Поворот');
 const degrees={min:-360,max:360,step:.1,unit:'°'};
 if(rotatable){
  const angle=(elementAngle(e)+360)%360;
  fields+=propertyInput('angle','Вокруг Z',Number(angle.toFixed(2))%360,degrees);
  fields+=`<div class="rotation-controls" aria-label="Поворот вокруг Z на 90 градусов">
   <button type="button" class="button" data-turn="-90" aria-label="Повернуть вокруг Z на минус 90 градусов">−90°</button>
   <button type="button" class="button" data-turn="90" aria-label="Повернуть вокруг Z на плюс 90 градусов">+90°</button>
  </div>`;
 }
 if(tiltable){
  fields+=propertyInput('tiltX','Вокруг X',e.tiltX??0,degrees)+propertyInput('tiltY','Вокруг Y',e.tiltY??0,degrees);
  fields+='<p class="property-note">X и Y наклоняют элемент в 3D. На плане его проекция видна пунктиром.</p>';
 }
 fields+='<p class="property-note">Стрелки сдвигают на 50 мм, Shift + стрелки — на 500 мм.</p>';
 return fields;
}
function renderGroupInspector(node){
 const items=[...selectedIds].map(id=>findElement(floor(),id)).filter(Boolean);
 const transferable=items.some(item=>!item.host);
 const fields=commonProperties(items);
 const appearance=fields.find(field=>field.key==='transparency');
 const rotation=groupRotation(floor(),selectedIds);
 const allHaveMaterial=items.every(item=>typeof item.element.material==='string');
 const materials=[...new Set(items.map(item=>item.element.material))];
 node.innerHTML=`<div class="group-selection-header"><i data-icon="cursor"></i><h2>Выбрано объектов: ${items.length}</h2><p>Перетащите любой выбранный объект, чтобы переместить всё выделение.</p></div>
 ${appearance?transparencySection(appearance.value,true):''}
 <section class="property-section"><h2 class="section-heading">Поворот всей группы</h2>${rotation?`
 <form id="group-rotation-form"><div class="property-row"><label for="group-rotation-angle">На угол</label><div class="input-unit"><input id="group-rotation-angle" type="number" step="any" min="-360" max="360" required placeholder="45"><span>°</span></div></div>
 <button class="button opening-action" type="submit">Повернуть группу</button></form>
 <div class="rotation-controls"><button type="button" class="button" data-group-turn="-90" aria-label="Повернуть группу на −90°">−90°</button><button type="button" class="button" data-group-turn="90" aria-label="Повернуть группу на +90°">+90°</button></div>
 <p class="property-note">Вокруг общего центра, с сохранением расстояний.</p>`:'<p class="property-note">Чтобы повернуть двери или окна, включите их стены в выделение.</p>'}</section>
 <section class="property-section group-fields"><h2 class="section-heading">Общие параметры</h2><p class="property-note">«Разные» означает разные значения. Изменённое поле применяется ко всем выделенным объектам.</p>
 ${fields.filter(f=>f.key!=='transparency').map(f=>`<div class="property-row"><label for="group-${f.key}">${escapeHTML(f.label)}</label>${f.type==='checkbox'
  ?`<div class="group-flag">${f.value===null?'<span class="value-muted" id="group-loadBearing-state">Разные</span>':''}<input class="toggle" type="checkbox" id="group-${f.key}" data-group-property="${f.key}" ${f.value===null?'aria-describedby="group-loadBearing-state"':''} ${f.value===true?'checked':''}></div>`
  :f.key==='holeCount'?`<select id="group-${f.key}" data-group-property="${f.key}">${f.value===null?'<option value="" selected disabled>Разные</option>':''}${[0,2,4,8].map(n=>`<option value="${n}" ${n===f.value?'selected':''}>${n}</option>`).join('')}</select>`
  :`<div class="input-unit"><input id="group-${f.key}" aria-label="${escapeHTML(f.label)} группы" type="number" step="any" data-group-property="${f.key}" value="${f.value===null?'':Number(f.value.toFixed(2))}" placeholder="Разные"><span>${f.unit}</span></div>`}</div>`).join('')}
 </section><section class="property-section"><h2 class="section-heading">Сдвиг всей группы</h2>${[['dx','X'],['dy','Y'],['dz','Z']].filter(([key])=>key!=='dz'||items.every(i=>canMoveVertical(i.element))).map(([key,label])=>`<div class="property-row"><label for="group-${key}">По ${label}</label><div class="input-unit"><input id="group-${key}" aria-label="Сдвиг группы по ${label}" type="number" step="1" data-group-property="${key}" value="0"><span>мм</span></div></div>`).join('')}<p class="property-note">Сдвиг сохраняет расстояния между объектами. Углы выше задают поворот каждой детали.</p></section>
 <section class="property-section group-actions">
  <button type="button" class="button" id="group-copy"><i data-icon="copy"></i>Дублировать</button>
  <button type="button" class="button" id="group-delete"><i data-icon="trash"></i>Удалить</button>
  ${transferable&&project.floors.length>1?`<div class="property-row"><label for="group-floor">Перенести на этаж</label><select id="group-floor">${floorOptions()}</select></div>`:''}
  ${allHaveMaterial?`<div class="property-row"><label for="group-material">Материал</label><select id="group-material">
   ${materials.length>1?'<option selected disabled>Разные материалы</option>':''}
   ${[...new Set([...materials,...materialNames])].map(material=>`<option ${materials.length===1&&materials[0]===material?'selected':''}>${escapeHTML(material)}</option>`).join('')}
   </select></div>`:''}
  ${items.some(item=>item.host&&!selectedIds.has(item.host.id))?'<p class="property-note">Проёмы переносятся между этажами вместе со стенами.</p>':''}
 </section>`;
 const turn=degrees=>{if(normalAngle(degrees))mutate(()=>rotateSelection(floor(),selectedIds,degrees),'Группа повёрнута на '+fmt(degrees,2)+'°');};
 const rotationForm=$('group-rotation-form');
 if(rotationForm)rotationForm.onsubmit=event=>{event.preventDefault();turn($('group-rotation-angle').valueAsNumber);};
 node.querySelectorAll('[data-group-turn]').forEach(button=>button.onclick=()=>turn(Number(button.dataset.groupTurn)));
 node.querySelectorAll('[data-group-property]').forEach(input=>{
  const key=input.dataset.groupProperty,field=fields.find(f=>f.key===key),checkbox=field?.type==='checkbox';
  if(checkbox)input.indeterminate=field.value===null;
  const apply=()=>{
   if(!input.isConnected||!checkbox&&input.value.trim()==='')return;
   const value=checkbox?input.checked:Number(input.value)/(field?.scale||1000);
   mutate(()=>applyBulkProperty(floor(),selectedIds,key,value),'Свойства выделенных объектов изменены');
  };
  input.onchange=apply;
  if(!checkbox)input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();apply();}};
 });
 $('group-copy').onclick=copySelected;$('group-delete').onclick=removeSelected;
 if($('group-floor'))$('group-floor').onchange=event=>transferSelection(event.target.value);
 if($('group-material'))$('group-material').onchange=event=>{
  mutate(()=>{for(const item of items)item.element.material=event.target.value;},'Материал группы изменён');
 };
}
function transparencySection(value,group=false){
 const id=group?'group-transparency':'property-transparency',attribute=group?'data-group-property':'data-property';
 return `<section class="property-section transparency-section">${sectionTitle('Отображение')}<div class="property-row">
  <label for="${id}">Только контур</label><div class="group-flag">${value===null?'<span class="value-muted" id="group-transparency-state">Разные</span>':''}<input class="toggle" id="${id}" ${attribute}="transparency" type="checkbox" ${value?'checked':''} ${value===null?'aria-describedby="group-transparency-state"':''}></div>
 </div></section>`;
}
function stairFloorOptions(level,selected){
 return upperStairFloors(project.floors,level).map(upper=>`<option value="${escapeHTML(upper.id)}" ${upper.id===selected?'selected':''}>${escapeHTML(upper.name)} · ${elevation(upper.elevation)} м</option>`).join('');
}
function stairProperties(e){
 const {steps,minWidth,maxWidth,minDiameter,maxDiameter,minTurn,maxTurn}=STAIR_LIMITS;
 const spiral=e.type==='spiral';
 return `<div class="property-row"><label for="property-targetFloorId">Верхний этаж</label><select id="property-targetFloorId" data-property="targetFloorId">${stairFloorOptions(floor(),e.targetFloorId)}</select></div>
  <div class="property-row"><span class="field-label">Высота подъёма</span><span class="value-muted">${fmt(e.height*1000)} мм</span></div>
  ${spiral?propertyInput('diameter','Диаметр',Math.round(e.diameter*1000),{min:minDiameter*1000,max:maxDiameter*1000,step:1})
   +propertyInput('stairTurn','Угол закрутки',Math.abs(e.turn),{min:minTurn,max:maxTurn,step:1,unit:'°'})
   +`<div class="property-row"><label for="property-stairDirection">Направление</label><select id="property-stairDirection" data-property="stairDirection"><option value="cw" ${e.turn>0?'selected':''}>По часовой</option><option value="ccw" ${e.turn<0?'selected':''}>Против часовой</option></select></div>`
   :propertyInput('width','Ширина марша',Math.round(e.width*1000),{min:minWidth*1000,max:maxWidth*1000,step:1})}
  ${propertyInput('steps','Ступени',e.steps,{min:Math.max(3,(e.route?.length??2)-1),max:steps,step:1,unit:'шт.'})}
  <p class="property-note">Проём в пересекаемых плитах обновляется вместе с лестницей.</p>`;
}
function transferSelection(floorIdTarget){
 const current=floor(),target=project.floors.find(level=>level.id===floorIdTarget);
 if(!target||target===current||![...selectedIds].some(id=>{
  const item=findElement(current,id);return item&&!item.host;
 }))return;
 const moved=mutate(()=>{
  const preserveElevation=isFoundationFloor(current)||isFoundationFloor(target);
  setSelection(moveSelectionToFloor(current,target,selectedIds,{preserveElevation}));floorId=target.id;draft=[];hover=null;editorFeedback={};
 },'Перенесено на этаж «'+target.name+'»');
 if(moved&&!preferences.allFloors)fitPlan();
}
function renderInspector(){
 renderElementList();
 const node=$('inspector-content'),item=selected();
 if(typeMenuAnchor&&node.contains(typeMenuAnchor))closeToolTypeMenu();
 if(selectedIds.size>1){
  renderGroupInspector(node);
  hydrateIcons(node);
  return;
 }
 if(!item){node.innerHTML=`<div class="empty-selection"><i data-icon="cursor"></i><h2>Выберите элемент</h2><p>Нажмите на элемент и перетащите его мышью. Любой объект можно также выбрать в списке слева.</p><div class="project-summary"><div><span>Этаж</span><strong>${escapeHTML(floor().name)}</strong></div><div><span>Элементов</span><strong>${listElements(floor()).length}</strong></div></div></div>`;hydrateIcons(node);return;}
 const {element:e,host}=item,kind=elementIcon(e),cap=isRoundStructure(e)?pileCapFor(floor(),e.id):null;
 const tabs=[['geometry','Размеры'],['position','Положение']];
 let body=`<div class="element-title"><i data-icon="${kind}"></i><div><strong>${escapeHTML(e.name)}</strong><small>${escapeHTML(e.id.length>18?e.id.slice(0,14)+'…':e.id)}</small></div></div>
 ${canSetTransparency(e)?transparencySection(isTransparent(e)):''}
 <div class="inspector-tabs" role="group" aria-label="Разделы свойств">${tabs.map(([key,label])=>`<button type="button" data-inspector-tab="${key}" aria-pressed="${inspectorTab===key}">${label}</button>`).join('')}</div>
 <section class="property-section" ${inspectorTab==='geometry'?'':'hidden'}>`;
 if(e.kind==='wall')body+=propertyInput('thickness','Толщина',Math.round(e.thickness*1000),{min:50,max:1500})+propertyInput('height','Высота',Math.round(e.height*1000),{min:1000,max:15000})+propertyInput('length','Длина',Math.round(wallLength(e)*1000),{min:200,max:100000});
 else if(e.kind==='guide'){
  if(e.type==='line')body+=propertyInput('length',e.style==='infinite'?'Расстояние между точками':'Длина линии',Math.round(wallLength(e)*1000),{min:10,max:3000000,step:1})
   +`<div class="property-row"><label for="property-style">Тип линии</label><select id="property-style" data-property="style">${Object.entries(GUIDE_STYLES).map(([key,label])=>`<option value="${key}" ${e.style===key?'selected':''}>${label}</option>`).join('')}</select></div>`
   +propertyInput('divisions','Число отрезков',e.divisions,{min:1,max:100,step:1,unit:'шт.'})
   +`<p class="property-note">${e.style==='infinite'?'Две опорные точки задают направление. Точки деления добавляются между ними.':'Точки деления служат привязками. Например, 4 отрезка дают 3 внутренние точки.'}</p>`;
  else body+='<p class="property-note">Опорная точка участвует в привязке и выравнивании. Задайте её координаты во вкладке «Положение».</p>';
 }
 else if(isStructure(e))body+=structureProperties(e);
 else if(e.kind==='stair')body+=stairProperties(e);
 else if(host)body+=propertyInput('width','Ширина проёма',Math.round(e.width*1000),{min:300,max:10000,step:1})+propertyInput('height','Высота проёма',Math.round(e.height*1000),{min:300,max:15000,step:1})+propertyInput('sill','Отметка низа',Math.round(e.sill*1000),{min:0,max:15000,step:1});
 else if(e.kind==='slab')body+=propertyInput('thickness','Толщина',Math.round(e.thickness*1000),{min:50,max:1500})+`<div class="property-row"><span class="field-label">Площадь</span><span class="value-muted">${fmt(polygonArea(e.points),2)} м²</span></div>`;
 else if(e.kind==='furniture')body+=propertyInput('w','Ширина',Math.round(e.w*1000),{min:50,max:30000})+propertyInput('d','Глубина',Math.round(e.d*1000),{min:50,max:30000})+propertyInput('height','Высота',Math.round(e.height*1000),{min:5,max:15000});
 else if(e.kind==='room')body+=propertyInput('w','Ширина',Math.round(e.w*1000),{min:100,max:100000})+propertyInput('h','Глубина',Math.round(e.h*1000),{min:100,max:100000})+`<div class="property-row"><span class="field-label">Площадь</span><span class="value-muted">${fmt(e.w*e.h,2)} м²</span></div>`;
 else if(e.mode==='angle')body+=`<div class="property-row"><span class="field-label">Угол</span><span class="value-muted">${angleLabel(angleValue(e))}</span></div>`+propertyInput('radius','Радиус дуги',Math.round(e.radius*1000),{min:50,max:100000,step:1});
 else if(e.kind==='dimension')body+=`<div class="property-row"><span class="field-label">Длина</span><span class="value-muted">${fmt(wallLength(e)*1000)} мм</span></div>`+propertyInput('offset','Отступ',Math.round(e.offset*1000),{min:-100000,max:100000});
 if(['wall','slab','stair'].includes(e.kind)||isStructure(e)){const materials=[...new Set([e.material,...materialNames])];body+=`<div class="property-row"><label for="property-material">Материал</label><select id="property-material" data-property="material">${materials.map(m=>`<option ${m===e.material?'selected':''}>${escapeHTML(m)}</option>`).join('')}</select></div>`;}
 body+=host?`<div class="property-row"><span class="field-label">Этаж стены</span><span class="value-muted">${escapeHTML(floor().name)}</span></div>`:`<div class="property-row"><label for="property-floorId">Этаж</label><select id="property-floorId" data-property="floorId">${floorOptions()}</select></div>`;
 if(e.kind==='door'){
  body+=`<div class="door-properties">
   <label for="property-swing">Направление открывания</label>
   <select id="property-swing" data-property="swing">${Object.entries(DOOR_SWINGS).map(([key,label])=>`<option value="${key}" ${key===(e.swing??'left-inward')?'selected':''}>${label}</option>`).join('')}</select>
   ${propertyInput('openAngle','Угол открытия в 3D',e.openAngle??0,{min:0,max:90,step:1,unit:'°'})}
  </div>`;
 }
 if(e.kind==='doorway'||e.kind==='door'){
  const empty=e.kind==='doorway';
  body+=`<button type="button" class="button ${empty?'primary':''} opening-action" id="door-fill-action"><i data-icon="${empty?'door':'doorway'}"></i>${empty?'Вставить дверь':'Вынуть дверь'}</button>`;
 }
 if(isRoundStructure(e))body+=`<button type="button" class="button opening-action" id="pile-cap-action"><i data-icon="pile-cap"></i>${cap?'Выбрать оголовок':'Добавить оголовок'}</button>`;
 if(isPileCap(e)&&e.pileId!==undefined)body+=`<button type="button" class="button opening-action" id="detach-pile-cap">Отсоединить от сваи</button>`;
 if(isPileCap(e))body+=`<button type="button" class="button opening-action" id="cap-fasteners-action">Крепёж в отверстия</button>`;
 if(canSurfacePlace(e))body+='<button type="button" class="button opening-action" id="seat-on-surface">Установить на поверхность</button>';
 if(canFixPart(e)){
  const contacts=partCapContacts(floor(),e),available=contacts.filter(c=>c.side),count=available.reduce((n,c)=>n+c.holes.length,0),free=available.reduce((n,c)=>n+c.holes.filter(h=>!e.fixings?.some(f=>f.capId===c.cap.id&&f.capHoleIndex===h.index)).length,0);
  body+=`<div class="connection-properties"><h3>Крепление к оголовкам</h3><p class="property-note">${count?'Совмещено отверстий: '+count+(free?'. Выберите крепёж для соединения.':'. Крепёж установлен.'):contacts.length?'Отверстия перекрыты деталью. Установите её вплотную на поверхность оголовка.':'Совместите деталь с отверстиями оголовка. Отверстия должны целиком находиться внутри детали.'}</p>${free?'<button type="button" class="button opening-action" id="fix-part">Закрепить выбранным крепежом</button>':''}${e.fixings?.length?`<p class="property-note">Соединений: ${e.fixings.length}. Крепёж и отверстия связаны с оголовками.</p><button type="button" class="button opening-action" id="detach-fixings">Разъединить крепление</button>`:''}</div>`;
 }
 if(e.type==='rim')body+='<button type="button" class="button opening-action" id="split-rim">Разделить на 3 доски</button>';
 if(e.type==='rimBoard')body+='<button type="button" class="button opening-action" id="bind-board">Привязать к отверстиям</button><p class="property-note">Выберите два отверстия оголовков на одной отметке.</p>';
 if(e.type==='rimBoard'&&e.mounts?.length)body+=`<p class="property-note">Закреплена на отверстиях оголовков: ${e.mounts.length}. Свес за точкой крепления — 50 мм.</p><button type="button" class="button opening-action" id="board-fasteners">Крепёж в местах крепления</button><button type="button" class="button opening-action" id="detach-board">Отсоединить от оголовков</button>`;
 body+='</section>';
 body+=`<section class="property-section" ${inspectorTab==='position'?'':'hidden'}>${positionProperties(e,host)}</section>`;
 if(e.kind==='wall')body+=`<section class="property-section">${sectionTitle('Конструкция')}<div class="property-row"><label for="property-loadBearing">Несущая стена</label><input class="toggle" id="property-loadBearing" data-property="loadBearing" type="checkbox" ${e.loadBearing?'checked':''}></div><div class="property-row"><span class="field-label">Проёмы</span><span class="value-muted">${e.openings.length}</span></div><div class="property-row"><span class="field-label">Объём брутто</span><span class="value-muted">${fmt(wallLength(e)*e.thickness*e.height,2)} м³</span></div></section>`;
 if(e.kind!=='guide')body+=`<section class="property-section">${sectionTitle('Привязки')}<div class="property-row"><label for="property-showAxes">Оси симметрии</label><input class="toggle" id="property-showAxes" data-property="showAxes" type="checkbox" ${e.showAxes!==false?'checked':''}></div><p class="property-note">Квадратные ручки меняют размеры на плане. Alt временно отключает привязки.</p></section>`;
 body+=`<section class="property-section">${sectionTitle('Идентификация')}<label class="element-name-label" for="element-name">Название</label><input id="element-name" class="element-name-input" data-property="name" type="text" maxlength="100" value="${escapeHTML(e.name)}">${e.designReference?`<p class="property-note foundation-reference">Документ-основание — ${escapeHTML(e.designReference)}</p>`:''}<p class="property-note">${e.kind==='wall'?'Стена перемещается вместе со своими дверями и окнами.':'Параметры и положение сохраняются в проекте.'}</p></section>`;
 node.innerHTML=body;hydrateIcons(node);
 node.querySelectorAll('[data-inspector-tab]').forEach(button=>button.onclick=()=>{
  inspectorTab=button.dataset.inspectorTab;renderInspector();node.scrollTop=0;
  node.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
 });
 node.querySelectorAll('[data-property]').forEach(input=>{
  input.addEventListener('change',()=>updateProperty(input));
  if(input.tagName==='INPUT'&&input.type!=='checkbox')input.addEventListener('keydown',event=>{
   if(event.key==='Enter'){event.preventDefault();updateProperty(input);}
  });
 });
 node.querySelectorAll('[data-turn]').forEach(button=>button.onclick=()=>{
  mutate(()=>rotateElement(floor(),e.id,Number(button.dataset.turn)));
 });
 if($('door-fill-action'))$('door-fill-action').onclick=()=>changeDoor(e.id,e.kind==='doorway');
 if($('pile-cap-action'))$('pile-cap-action').onclick=()=>selectOrAddCap(e);
 if($('detach-pile-cap'))$('detach-pile-cap').onclick=()=>mutate(()=>delete e.pileId,'Оголовок отсоединён');
 connectTypeMenu($('cap-fasteners-action'),(anchor,last)=>{
  if(!capHoles(e).length){toast('Включите отверстия оголовка в свойствах.');return;}
  chooseStructure(anchor,'fastener',e,last);
 });
 if($('seat-on-surface'))$('seat-on-surface').onclick=()=>mutate(()=>seatOnSurface(floor(),e),'Деталь установлена на верхнюю поверхность опоры');
 connectTypeMenu($('fix-part'),(anchor,last)=>chooseStructure(anchor,'fastener',{fixPart:e.id},last));
 if($('detach-fixings'))$('detach-fixings').onclick=()=>mutate(()=>delete e.fixings,'Крепление разъединено. Отверстия и крепёж сохранены.');
 if($('split-rim'))$('split-rim').onclick=()=>mutate(()=>{
  const boards=rimBoardSegments(e,floor().structures).map((board,i)=>({...makeStructure('rimBoard',uid('ДС'),[board.a,board.b]),name:'Доска обвязки '+(i+1),thickness:board.thickness,height:e.height,elevation:e.elevation,material:e.material,...(e.designReference?{designReference:e.designReference}:{}),...(e.tiltX?{tiltX:e.tiltX}:{}),...(e.tiltY?{tiltY:e.tiltY}:{})}));
  distributeDrilling(e,boards,floor().structures);
  floor().structures=floor().structures.filter(item=>item.id!==e.id);floor().structures.push(...boards);setSelection(boards.map(b=>b.id));
 },'Обвязка разделена на три отдельные доски');
 if($('detach-board'))$('detach-board').onclick=()=>mutate(()=>delete e.mounts,'Доска отсоединена');
 if($('bind-board'))$('bind-board').onclick=()=>{boardBindingTarget=e.id;boardBindingMounts=[];setTool('mount-board');};
 connectTypeMenu($('board-fasteners'),(anchor,last)=>chooseStructure(anchor,'fastener',{fixPart:e.id},last));
}
function updateProperty(input){
 const item=selected();
 if(!item||!input.isConnected)return;
 const key=input.dataset.property;
 if(input.tagName==='INPUT'&&input.type!=='checkbox'&&input.value===input.defaultValue)return;
 if(key==='floorId'){
  transferSelection(input.value);
  return;
 }
 const tilt=tiltFields.includes(key),degrees=['angle','openAngle','stairTurn'].includes(key)||tilt,count=['divisions','steps'].includes(key);
 const value=key==='transparency'?100*Number(input.checked):key==='holeCount'?Number(input.value):input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber/(degrees||count?1:1000):input.value.trim();
 mutate(()=>{const {element:e,host}=item;
  if(typeof value==='number'){
   if(!Number.isFinite(value))throw new Error('Введите корректное число.');
   if(input.validity.rangeUnderflow||input.validity.rangeOverflow)throw new Error(`Допустимый диапазон — от ${input.min} до ${input.max} ${degrees?'°':count?'шт.':'мм'}.`);
  }
  if(['elevation','baseElevation','x','y','angle','tiltX','tiltY'].includes(key))detachFixings(floor(),e.id);
  if(e.mounts&&['elevation','length','x','y','tiltX','tiltY'].includes(key))delete e.mounts;
  if(key==='angle')setElementAngle(floor(),e.id,value);
  else if(key==='stairTurn')e.turn=Math.sign(e.turn)*value;
  else if(key==='stairDirection')e.turn=(value==='cw'?1:-1)*Math.abs(e.turn);
  else if(tilt)setElementTilt(e,key,value);
  else if(key==='x'||key==='y'){const pos=elementPosition(e,host);translateElement(floor(),item.element.id,key==='x'?value-pos.x:0,key==='y'?value-pos.y:0);}
  else if(key==='length'){const old=wallLength(e),dx=(e.b.x-e.a.x)/old,dy=(e.b.y-e.a.y)/old;e.b={x:e.a.x+dx*value,y:e.a.y+dy*value};}else e[key]=value;
  if(preferences.surfacePlacement&&['x','y'].includes(key))autoPlaceOnSurface(floor(),e);
  if(host&&!canPlaceOpening(host,e,e.id))throw new Error('Проём выходит за границы стены или пересекает другой проём.');
  if(e.kind==='wall'&&e.openings.some(o=>!canPlaceOpening(e,o,o.id)))throw new Error('Размер стены не позволяет сохранить существующие проёмы.');
 });
}
async function ensureScene(){if(scene){refreshScene();scene.resize();return;}if(scenePromise)return scenePromise;scenePromise=(async()=>{try{const {createScene}=await import('./scene.js');scene=createScene($('model-container'),select,{start:beginElementDrag,move:previewElementDrag,end:finishElementDrag,cancel:cancelElementDrag,selectMany,context:showEditorMenu,vertical:()=>verticalMode,orientation:value=>{sceneDirection=value;sceneCube?.setView(value);},pose:value=>{sceneDirection=value.preset;sceneCube?.setView(value.preset,value);}});scene.setPreset(sceneDirection);refreshScene();scene.resize();}catch(error){$('model-container').innerHTML='<div class="model-error"><i data-icon="cube"></i>Не удалось запустить 3D.<br>Проверьте поддержку WebGL в браузере.<br>План и редактирование остаются доступны.</div>';hydrateIcons($('model-container'));console.error('3D initialization failed',error);}})();return scenePromise;}
function setView(next){scene?.clearMovement();view=next;$('viewports').dataset.mode=next;$$('[data-view]').forEach(button=>{button.classList.toggle('active',button.dataset.view===next);button.setAttribute('aria-pressed',String(button.dataset.view===next));});if(next!=='plan')ensureScene();if(tool!=='select'&&next==='3d')setTool('select');}
const hints={select:'Ctrl + щелчок — добавить к выделению · Правая кнопка — меню',wall:'Укажите начало и конец стены · Alt — свободное построение',doorway:'Укажите место на стене и задайте размеры проёма',door:'Нажмите на пустой дверной проём',window:'Нажмите на стену, чтобы разместить окно',slab:'Задайте вершины контура · Enter — создать · Esc — отменить',dimension:'Укажите две точки, затем высоту размерной линии',room:'Задайте два противоположных угла помещения'};
function updateToolHint(){
 let hint=hints[tool];
 if(tool==='select'&&planDirection!=='top')hint=VIEW_PRESETS[planDirection].name+' · Перемещайте детали в плоскости вида · Page Up / Down — высота';
 if(tool==='select'&&verticalMode)hint='Перемещение по Z · Потяните деталь вверх или вниз · Shift — шаг 100 мм';
 if(tool==='mount-board')hint=draft.length?'Выберите отверстие второго оголовка':'Выберите отверстие первого оголовка';
 if(tool==='select'&&!listElements(floor()).length)hint=isFoundationFloor(floor())?'Выберите «Фундамент» или «Каркас», чтобы начать построение':'Пустой этаж · Выберите «Стена», «Плита» или добавьте мебель';
 if(tool==='slab')hint=`${floorLabel(floor())} · ${hint}`;
 if(tool==='stair')hint=stairDraft.type==='spiral'
  ?draft.length?'Укажите направление первой ступени':'Укажите центр винтовой лестницы'
  :draft.length?'Укажите поворот или конец марша · Shift — под прямым углом · Enter — завершить':'Укажите начало нижнего марша';
 $('finish-stair').hidden=tool!=='stair'||stairDraft.type!=='angled';
 $('finish-stair').disabled=draft.length<2;
 if(tool==='angle')hint=['Укажите вершину угла','Укажите точку на первом луче','Укажите точку на втором луче'][draft.length];
 if(tool==='dimension')hint=['Размер · 1/3 · Укажите первую точку','Размер · 2/3 · Укажите вторую точку или введите длину','Размер · 3/3 · Задайте высоту размерной линии третьим щелчком'][draft.length];
 if(tool==='construction')hint=constructionType==='point'?'Укажите опорную точку для привязки':draft.length?'Укажите конец вспомогательной линии':'Укажите начало вспомогательной линии · Shift — ортогонально';
 if(tool==='construction'&&constructionType==='infinite')hint=draft.length?'Укажите вторую точку прямой · Shift — ортогонально':'Укажите первую точку бесконечной прямой';
 if(tool==='pile-area')hint=`Сваи по области · Зажмите левую кнопку и задайте прямоугольник · Шаг ${fmt(pileSpacing*1000)} мм`;
 if(tool==='measure')hint=draft.length?'Линейка · Укажите вторую точку · Shift выравнивает замер'
  :measuredLine?.floorId===floorId?'Линейка · Щёлкните для нового замера · Esc закрывает замер':'Линейка · Укажите первую точку · Esc закрывает замер';
 if(tool==='structure'){
  const spec=STRUCTURE_TYPES[structureType],hintByShape={round:'Укажите центр сваи',rect:'Укажите центр опоры',fastener:'Укажите место установки · Центры отверстий доступны для привязки',line:draft.length?'Укажите конец элемента':'Укажите начало элемента',contour:hints.slab};
  hint=`${spec.name} · ${structureType==='pileCap'?'Щёлкните по свае или укажите свободную точку':hintByShape[spec.shape]}`;
 }
 $('canvas-hint').textContent=hint;
 $('tool-status').textContent=tool==='select'?'Выбор элементов':hint;
}
function setTool(next){
 closeToolTypeMenu();
 if(next!=='select'&&planDirection!=='top'){planDirection='top';planCube?.setView('top');fitPlan();}
 tool=next;draft=[];hover=null;numericDirection=null;$('draw-length').value='';pileArea=null;measuredLine=null;editorFeedback={};
 $('construction-button').classList.toggle('active',next==='construction');
 $('construction-button').setAttribute('aria-pressed',String(next==='construction'));
 $('stairs-button').classList.toggle('active',next==='stair');
 $('stairs-button').setAttribute('aria-pressed',String(next==='stair'));
 $$('[data-tool], [data-structure-category]').forEach(button=>{
  const active=button.dataset.tool===next||next==='structure'&&button.dataset.structureCategory===STRUCTURE_TYPES[structureType].kind||next==='pile-area'&&button.dataset.structureCategory==='foundation';
  button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
 });
 updateToolHint();$('drawing-surface').classList.toggle('drawing',next!=='select');
 if(next!=='select'&&view==='3d')setView('plan');renderPlanView();refreshScene();
}
function worldPoint(event){const svg=$('plan-svg'),point=svg.createSVGPoint();point.x=event.clientX;point.y=event.clientY;const world=point.matrixTransform(svg.getScreenCTM().inverse());return {x:world.x,y:world.y};}
function snapped(point,event){let p={x:point.x,y:point.y};editorFeedback={};
 const ortho=event.shiftKey&&draft.length&&!(tool==='dimension'&&draft.length===2);
 const anchor=ortho?(tool==='angle'?draft[0]:draft[draft.length-1]):null;
 const lock=anchor&&tool==='wall'?{axis:Math.abs(p.x-anchor.x)>Math.abs(p.y-anchor.y)?'y':'x'}:null;
 if(lock)lock.value=anchor[lock.axis];
 if(!event.altKey){
  if(preferences.snap){
   const level=floor(),tolerance=pixelUnit()*8,options={alignment:preferences.guides,axes:preferences.axes};
   const walls=tool==='wall'?level.walls.filter(wall=>isElementShown(level,wall)):[];
   const wallCursor=lock?{...p,[lock.axis]:lock.value}:p;
   const wallSnap=walls.length?snapWallPoint(wallCursor,walls,tolerance,{...options,lock}):null;
   let result=wallSnap;
   if(!result){
    const config=sceneOptions(),targets=snapTargets(level,null,preferences.axes,config),reference=foundationWallReference();
    if(reference){
     const extra=snapTargets(reference,null,preferences.axes,config);
     for(const key of Object.keys(targets))targets[key].push(...extra[key]);
    }
    result=snapPoint(p,targets,tolerance,options);
   }
   if(tool==='wall'&&draft.length&&!lock){
    if(!result.label&&preferences.gridSnap)result={...result,point:snapToGrid(p,preferences.gridStep)};
    result=alignWallDraft(draft[0],result,walls,tolerance,options.alignment);
   }
   editorFeedback=result;if(result.label)p=result.point;
  }
  if(!editorFeedback.label&&preferences.gridSnap)p=snapToGrid(p,preferences.gridStep);
 }
 if(lock)p[lock.axis]=lock.value;
 else if(anchor){if(Math.abs(p.x-anchor.x)>Math.abs(p.y-anchor.y))p.y=anchor.y;else p.x=anchor.x;}
 const start=drawingStart();
 if(start){numericDirection={...p};const requested=drawLengthValue();if(requested!==null){p=endpointAtLength(start,p,requested);editorFeedback={};}}
 return p;}

function changeDoor(id,installed){
 const item=findElement(floor(),id);
 if(!item?.host||item.element.kind!==(installed?'doorway':'door'))return;
 mutate(()=>{setOpeningDoor(item.element,installed);setSelection([id]);},
  installed?'Дверь вставлена в проём':'Дверь вынута, проём сохранён');
}
function drawnWall(id,a,b){
 return {id,kind:'wall',name:'Новая стена',a,b,thickness:.3,height:floor().height,material:'Кирпич',loadBearing:false,openings:[]};
}
function addDoorway(wall,distance){
 const maxWidth=Math.min(10000,Math.floor((wallLength(wall)-.16)*1000+1e-7));
 if(maxWidth<300){toast('Стена слишком короткая для дверного проёма.');return;}
 const maxHeight=Math.floor(wall.height*1000+1e-7);
 modal('Дверной проём',`<form id="doorway-form" class="floor-form">
  <label for="doorway-width">Ширина, мм</label><input id="doorway-width" type="number" required min="300" max="${maxWidth}" value="${Math.min(900,maxWidth)}">
  <label for="doorway-height">Высота, мм</label><input id="doorway-height" type="number" required min="300" max="${maxHeight}" value="${Math.min(2100,maxHeight)}">
  <p id="doorway-error" class="form-error" role="alert" hidden></p>
  <div class="modal-actions"><button class="button" id="cancel-doorway" type="button">Отмена</button><button class="button primary" type="submit">Создать проём</button></div>
 </form>`);
 $('cancel-doorway').onclick=()=>$('modal').close();
 $('doorway-form').onsubmit=event=>{
  event.preventDefault();
  const width=$('doorway-width').valueAsNumber/1000,height=$('doorway-height').valueAsNumber/1000;
  const opening={id:uid('ПР'),kind:'doorway',name:'Дверной проём',width,height,sill:0,position:distance};
  if(!canPlaceOpening(wall,opening)){
   const error=$('doorway-error');error.textContent='Проём выходит за границы стены или пересекает соседний проём.';error.hidden=false;return;
  }
  if(mutate(()=>{wall.openings.push(opening);setSelection([opening.id]);},'Дверной проём создан')){
   $('modal').close();setTool('select');
  }
 };
 $('doorway-width').select();
}
function choosePoint(p,event){
 $('draw-length').value='';numericDirection=null;
 if(tool==='stair'){
  if(event.detail>1)return;
  if(draft.length&&length(sub(p,draft.at(-1)))<.1){toast('Укажите следующую точку на расстоянии от 100 мм.');return;}
  if(stairDraft.type==='spiral'&&draft.length){finishStair([draft[0],p]);return;}
  if(draft.length>=Math.min(STAIR_LIMITS.points,stairDraft.steps+1)){toast('Достигнут предел точек. Нажмите Enter, чтобы завершить.');return;}
  draft.push(p);hover=null;updateToolHint();renderPlanView();return;
 }
 if(tool==='mount-board'){
  const mount=nearestCapHole(p);if(!mount){toast('Укажите центр отверстия оголовка.');return;}
  if(draft.length&&Math.hypot(draft[0].x-mount.point.x,draft[0].y-mount.point.y)<.05){toast('Выберите другое отверстие на расстоянии от 50 мм.');return;}
  const end=draft.length?'b':'a';draft.push(mount.point);boardBindingMounts.push({end,capId:mount.cap.id,holeIndex:capHoles(mount.cap).findIndex(h=>Math.hypot(h.x-mount.point.x,h.y-mount.point.y)<1e-8)});
  if(draft.length===2){const points=[...draft],mounts=[...boardBindingMounts];draft=[];mutate(()=>{const board=findElement(floor(),boardBindingTarget)?.element;if(!board)throw new Error('Доска не найдена.');board.a={x:points[0].x,y:points[0].y};board.b={x:points[1].x,y:points[1].y};board.mounts=mounts;},'Доска закреплена на оголовках');setTool('select');}else{updateToolHint();renderPlanView();}return;
 }
 if(tool==='construction'){
  if(event.detail>1)return;
  if(constructionType!=='point'&&!draft.length){draft=[p];hover=null;updateToolHint();renderPlanView();return;}
  const start=draft[0];draft=[];hover=null;editorFeedback={};
  if(start&&length(sub(p,start))<.01){toast('Минимальная длина линии — 10 мм.');updateToolHint();renderPlanView();return;}
  const e=constructionType==='point'
   ?{id:uid('ТЧ'),kind:'guide',type:'point',name:'Опорная точка',x:p.x,y:p.y}
   :{id:uid('ВЛ'),kind:'guide',type:'line',name:'Вспомогательная линия',a:start,b:p,style:constructionType,divisions:1};
  if(e.style==='infinite')e.name=GUIDE_STYLES.infinite;
  mutate(()=>{floor().construction.push(e);setSelection([e.id]);},e.name+' добавлена');return;
 }
 if(tool==='measure'){
  const a=draft[0];
  if(a&&length(sub(p,a))>1e-8){measuredLine={a,b:p,floorId};draft=[];}
  else{measuredLine=null;draft=[p];}
  hover=null;editorFeedback={};updateToolHint();renderPlanView();return;
 }
 if(tool==='structure'){
  const spec=STRUCTURE_TYPES[structureType];
  if(structureType==='pileCap'){
   const pointed=findElement(floor(),event.target.closest('[data-element]')?.dataset.element)?.element;
   const pile=isRoundStructure(pointed)?pointed:closestPile(p);
   if(pile){
    const existing=pileCapFor(floor(),pile.id);
    if(existing){select(existing.id);toast('На этой свае уже есть оголовок.');}
    else addStructure([p],'pileCap',pile);
   }else addStructure([p]);
   return;
  }
  if(spec.shape==='fastener'){addStructure([p],structureType,null,event.altKey);return;}
  if((spec.shape==='line'||spec.shape==='contour')&&event.detail>1)return;
  if(spec.shape==='line'||spec.shape==='contour'){
   draft.push(p);hover=null;
   if(spec.shape==='line'&&draft.length===2){
    const points=draft;draft=[];
    if(length(sub(points[0],points[1]))<.05){toast('Минимальная длина — 50 мм.');updateToolHint();renderPlanView();return;}
    addStructure(points);
   }else{updateToolHint();renderPlanView();}
  }else addStructure([p]);
  return;
 }
 if(tool==='door'){
  const id=event.target.closest('[data-element]')?.dataset.element;
  const item=findElement(floor(),id);
  if(item?.host&&item.element.kind==='doorway'){changeDoor(id,true);setTool('select');}
  else toast('Укажите пустой дверной проём. Его можно создать инструментом «Проём».');
  return;
 }
 if(tool==='angle'){
  const [vertex,a]=draft;
  if(vertex&&length(sub(p,vertex))<.01){toast('Укажите точку вне вершины угла.');return;}
  if(a){
   const d={id:uid('РЗ'),kind:'dimension',mode:'angle',name:'Угловой размер',vertex,a,b:p,radius:angleRadius(vertex,a,p)};
   if(angleValue(d)<.01){toast('Укажите точку на другом луче.');return;}
   draft=[];hover=null;editorFeedback={};
   mutate(()=>{floor().dimensions.push(d);setSelection([d.id]);},'Угловой размер добавлен');
  }else{
   draft.push(p);hover=null;updateToolHint();renderPlanView();
  }
  return;
 }
 if(tool==='dimension'){
  if(draft.length===1&&length(sub(p,draft[0]))<.2){toast('Минимальная длина — 200 мм.');return;}
  if(draft.length<2){draft.push(p);hover=null;editorFeedback={};updateToolHint();renderPlanView();return;}
  const [a,b]=draft,offset=Math.max(-100,Math.min(100,linearDimensionOffset(a,b,p)));
  draft=[];hover=null;editorFeedback={};
  mutate(()=>{const id=uid('РЗ');floor().dimensions.push({id,kind:'dimension',name:'Размер',a,b,offset});setSelection([id]);},'Размер добавлен');
  return;
 }
 if(tool==='wall'||tool==='room'){draft.push(p);if(draft.length===2){const [a,b]=draft;draft=[];hover=null;editorFeedback={};if(Math.hypot(a.x-b.x,a.y-b.y)<.2){toast('Минимальная длина — 200 мм.');renderPlanView();return;}mutate(()=>{const id=uid(tool==='wall'?'СТ':'ПМ');if(tool==='wall'){const e=drawnWall(id,a,b);if(preferences.surfacePlacement)autoPlaceOnSurface(floor(),e);floor().walls.push(e);}else floor().rooms.push({id,kind:'room',name:'Помещение '+(floor().rooms.length+1),x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(b.x-a.x),h:Math.abs(b.y-a.y)});setSelection([id]);},tool==='wall'?'Стена добавлена':'Помещение добавлено');}else{editorFeedback={};renderPlanView();}
 }else if(tool==='slab'){if(event.detail>1)return;draft.push(p);renderPlanView();
 }else if(tool==='doorway'||tool==='window'){
  const target=findElement(floor(),event.target.closest('[data-element]')?.dataset.element);
  const direct=target?.host||(target?.element.kind==='wall'?target.element:null);
  let nearest=null;
  for(const wall of direct?[direct]:floor().walls){const projection=projectPoint(p,wall);if(!nearest||projection.offset<nearest.projection.offset)nearest={wall,projection};}
  if(!nearest||nearest.projection.offset>.5){toast('Нажмите ближе к оси стены.');return;}
  const position=event.altKey?nearest.projection.distance:Math.round(nearest.projection.distance*20)/20;
  if(tool==='doorway'){addDoorway(nearest.wall,position);return;}
  const opening={id:uid('ОК'),kind:'window',name:'Окно',position,width:1.5,height:1.5,sill:.9};
  if(!canPlaceOpening(nearest.wall,opening)){toast('Недостаточно места для проёма. Выберите другой участок стены.');return;}
  mutate(()=>{nearest.wall.openings.push(opening);setSelection([opening.id]);},'Окно добавлено');
 }
}
function closestPile(point){
 let best=null,bestDistance=Infinity;
 for(const e of floor().structures){
  if(!isRoundStructure(e))continue;
  const distance=length(sub(e,point));
  if(distance<bestDistance&&distance<=Math.max(e.diameter/2,pixelUnit()*10)){
   best=e;bestDistance=distance;
  }
 }
 return best;
}
function selectOrAddCap(pile){
 const existing=pileCapFor(floor(),pile.id);
 inspectorTab='geometry';
 if(tool!=='select')setTool('select');
 if(existing)select(existing.id);
 else addStructure([{x:pile.x,y:pile.y}],'pileCap',pile);
}
function nearestCapHole(point){
 let nearest=null,distance=pixelUnit()*10;
 for(const cap of floor().structures.filter(e=>isPileCap(e)&&isElementShown(floor(),e)))for(const hole of capHoles(cap)){
  const current=length(sub(point,hole));
  if(current<distance){distance=current;nearest={point:hole,cap};}
 }
 return nearest;
}
function mountBoard(board,points){
 const mounts=points.map((point,i)=>{const nearest=nearestCapHole(point);if(!nearest)return null;return {end:i?'b':'a',capId:nearest.cap.id,holeIndex:capHoles(nearest.cap).findIndex(p=>Math.hypot(p.x-nearest.point.x,p.y-nearest.point.y)<1e-8)};}).filter(Boolean);
 if(mounts.length)board.mounts=mounts;
}
function installCapFasteners(cap,type){
 if(cap.fixPart){
  const part=findElement(floor(),cap.fixPart)?.element;if(!part)return;
  if(mutate(()=>{createPartFixings(floor(),part,type,uid);setSelection([part.id]);},'Деталь закреплена. Монтажные отверстия и крепёж созданы.'))setTool('select');return;
 }
 if(cap.type==='rimBoard'){
  try{const created=boardFasteners(cap,floor().structures,type,()=>uid('КП')).filter(e=>!floor().structures.some(other=>isFastener(other)&&other.type===type&&Math.hypot(e.x-other.x,e.y-other.y)<1e-6&&Math.abs(e.elevation-other.elevation)<1e-6));if(!created.length){toast('Такой крепёж уже установлен.');return;}setTool('select');mutate(()=>{floor().structures.push(...created);setSelection(created.map(e=>e.id));},'Крепёж установлен через доску и оголовки');}catch(error){toast(error.message);}return;
 }
 const holes=capHoles(cap),spec=STRUCTURE_TYPES[type];
 if(!isRingFastener({type})&&spec.sizes.diameter>capHoleSettings(cap).diameter+1e-9){toast('Крепёж шире отверстия. Увеличьте диаметр отверстий или выберите меньший крепёж.');return;}
 const created=holes.filter(p=>!floor().structures.some(e=>isFastener(e)&&e.type===type&&Math.hypot(e.x-p.x,e.y-p.y)<1e-6&&Math.abs(e.elevation-cap.elevation)<1e-6))
  .map(p=>({...makeStructure(type,uid('КП'),[p]),elevation:cap.elevation,rotation:cap.rotation}));
 if(!created.length){toast('Такой крепёж уже установлен во всех отверстиях.');return;}
 setTool('select');
 mutate(()=>{floor().structures.push(...created);setSelection(created.map(e=>e.id));},'Установлено крепежей · '+created.length);
}
function addStructure(points,type=structureType,pile,disableSnap=false){
 const spec=STRUCTURE_TYPES[type],origin=pile?[{x:pile.x,y:pile.y}]:points;
 const e=makeStructure(type,uid(spec.kind==='foundation'?'ФН':spec.kind==='fastener'?'КП':'КР'),origin);
 if(pile)e.pileId=pile.id;
 if(type==='rimBoard'&&preferences.snap&&!disableSnap){
  mountBoard(e,points);
 }
 if(isFastener(e)&&preferences.snap&&!disableSnap){const mount=nearestCapHole(points[0]);if(mount){e.x=mount.point.x;e.y=mount.point.y;e.elevation=mount.cap.elevation;e.rotation=mount.cap.rotation;}}
 hover=null;editorFeedback={};
 mutate(()=>{if(preferences.surfacePlacement)autoPlaceOnSurface(floor(),e);floor().structures.push(e);setSelection([e.id]);},pile?'Оголовок закреплён на свае':e.name+' · добавлено');
}
function drawingContour(){return tool==='slab'||tool==='structure'&&STRUCTURE_TYPES[structureType].shape==='contour';}
function finishStair(points=draft){
 if(points.length<2){toast('Укажите как минимум две точки лестницы.');return;}
 const stair=makeStair(stairDraft.type,uid('ЛС'),points,stairDraft);
 if(mutate(()=>{floor().stairs.push(stair);setSelection([stair.id]);inspectorTab='geometry';},'Лестница создана'))setTool('select');
}
function finishContour(){
 if(draft.length<3){toast('Для контура нужны минимум три вершины.');return;}
 if(polygonArea(draft)<.1||!isSimplePolygon(draft)){toast('Контур должен иметь площадь от 0,1 м² и не пересекать себя.');return;}
 const points=draft;draft=[];hover=null;editorFeedback={};
 if(tool==='structure'){addStructure(points);return;}
 const id=uid('ПЛ');
 mutate(()=>{const e={id,kind:'slab',name:'Перекрытие',points,thickness:.2,material:'Бетон'};if(preferences.surfacePlacement)autoPlaceOnSurface(floor(),e);floor().slabs.push(e);setSelection([id]);},'Перекрытие добавлено');
}
function removeSelected(){
 if(!selectedIds.size)return;
 const item=selected();
 if(item?.host&&item.element.kind==='door'){changeDoor(item.element.id,false);return;}
 mutate(()=>{
  const current=floor(),remaining=[],deleted=linkedPileSelection(current,selectedIds,false);
  for(const wall of current.walls){
   if(deleted.has(wall.id))continue;
   wall.openings=wall.openings.filter(o=>{
    if(!deleted.has(o.id))return true;
    if(!setOpeningDoor(o,false))return false;
    remaining.push(o.id);return true;
   });
  }
  for(const key of FLOOR_COLLECTIONS)current[key]=current[key].filter(e=>!deleted.has(e.id));
  for(const part of [...current.structures,...current.slabs])if(part.fixings){part.fixings=part.fixings.filter(f=>![f.capId,f.fastenerId,...f.accessoryIds].some(id=>deleted.has(id)));if(!part.fixings.length)delete part.fixings;}
  for(const board of current.structures)if(board.mounts){board.mounts=board.mounts.filter(m=>!deleted.has(m.capId));if(!board.mounts.length)delete board.mounts;}
  setSelection(remaining);
 },'Удаление выполнено · Ctrl+Z — отменить');
}
function copySelected(){
 if(!selectedIds.size)return;
 mutate(()=>{
  const current=floor(),ids=linkedPileSelection(current,selectedIds);
  const items=[...ids].map(id=>findElement(current,id)).filter(item=>item&&!ids.has(item.host?.id));
  const copies=new Map(items.map(({element})=>[element.id,uid(element.kind)]));
  for(const item of items){
   const copy=clone(item.element);copy.id=copies.get(item.element.id);
   delete copy.mounts;delete copy.fixings;
   if(item.host){
    copy.position+=copy.width+.2;
    if(!canPlaceOpening(item.host,copy))throw new Error('На стене недостаточно места для копии.');
    item.host.openings.push(copy);
   }else{
    if(copy.kind==='wall')copy.openings.forEach(o=>o.id=uid(o.kind));
    const attached=isPileCap(copy)&&copy.pileId!==undefined;
    if(attached)copy.pileId=copies.get(copy.pileId);
    current[item.collection].push(copy);
    if(!attached)translateElement(current,copy.id,.5,.5);
   }
  }
  setSelection(copies.values());
 },'Копии созданы');
}
function elementIcon(e){return e.kind==='guide'?(e.type==='point'?'axis':'align'):isStructure(e)?STRUCTURE_TYPES[e.type].icon:e.mode==='angle'?'angle':({wall:'wall',slab:'layers',stair:'stair',doorway:'doorway',door:'door',window:'window',furniture:'cube',room:'home',dimension:'dimension'}[e.kind]||'cube');}
function renderElementList(){
 const list=$('elements-list');if(!list)return;const scroll=list.scrollTop;let html='';
 $('elements-count').textContent=project.floors.reduce((n,f)=>n+listElements(f).length,0);
 const eye=(scope,id,shown,label,kind='')=>`<button type="button" class="tree-eye ${shown?'':'is-hidden'}" data-visibility="${scope}" data-level="${escapeHTML(id)}" ${kind?`data-kind="${escapeHTML(kind)}"`:''} aria-label="${shown?'Скрыть':'Показать'} ${escapeHTML(label)}" title="${shown?'Скрыть':'Показать'} ${escapeHTML(label)}" aria-pressed="${shown}"><i data-icon="${shown?'eye':'eye-off'}"></i></button>`;
 for(const level of floorsByElevation()){
  const all=listElements(level),key='floor:'+level.id;if(!treeSeen.has(key)){treeSeen.add(key);if(level.id===floorId)treeOpen.add(key);}
  html+=`<details class="element-tree-floor" data-tree="${escapeHTML(key)}" ${treeOpen.has(key)?'open':''}><summary><span class="tree-node-label">${escapeHTML(level.name)}</span><small>${all.length}</small>${eye('floor',level.id,!level.hidden,level.name)}</summary>`;
  for(const [kind,label] of Object.entries(ELEMENT_GROUPS)){
   const elements=all.filter(e=>e.kind===kind);if(!elements.length)continue;
   const groupKey=level.id+':'+kind,shown=!level.hidden&&!level.hiddenKinds?.includes(kind);
   html+=`<details class="element-tree-kind" data-tree="${escapeHTML(groupKey)}" ${treeOpen.has(groupKey)?'open':''}><summary><span class="tree-node-label">${label}</span><button type="button" class="tree-select-kind" data-select-kind="${kind}" data-level="${escapeHTML(level.id)}" aria-label="Выделить все: ${label}, ${escapeHTML(level.name)}" title="Выделить все элементы группы">${elements.length}</button>${eye('kind',level.id,shown,label,kind)}</summary>`;
   for(const e of elements){const host=level.walls.find(w=>w.openings.some(o=>o.id===e.id)),visible=isElementShown(level,e,host);
    html+=`<div class="tree-element-row ${visible?'':'is-hidden'}"><button type="button" class="element-list-item ${level.id===floorId&&selectedIds.has(e.id)?'active':''}" data-element-id="${escapeHTML(e.id)}" data-element-floor="${escapeHTML(level.id)}" aria-pressed="${level.id===floorId&&selectedIds.has(e.id)}" ${visible?'':'disabled'} title="${escapeHTML(e.name+' · '+e.id)}"><i data-icon="${elementIcon(e)}"></i><span>${escapeHTML(e.name)}</span></button>${eye('element',level.id,visible,e.name,e.id)}</div>`;
   }
   html+='</details>';
  }
  if(!all.length)html+='<p class="empty-elements">Пока нет элементов.</p>';
  html+='</details>';
 }
 list.innerHTML=html;hydrateIcons(list);list.scrollTop=scroll;
 list.querySelectorAll('details').forEach(node=>node.ontoggle=()=>{if(!node.isConnected)return;node.open?treeOpen.add(node.dataset.tree):treeOpen.delete(node.dataset.tree);});
 list.querySelectorAll('[data-element-id]').forEach(button=>button.onclick=event=>{if(button.dataset.elementFloor!==floorId)chooseFloor(button.dataset.elementFloor);setTool('select');select(button.dataset.elementId,extendSelection(event));});
 list.querySelectorAll('[data-select-kind]').forEach(button=>button.onclick=event=>{event.preventDefault();event.stopPropagation();const level=project.floors.find(f=>f.id===button.dataset.level);if(level.id!==floorId)chooseFloor(level.id);setTool('select');selectMany(listElements(level).filter(e=>e.kind===button.dataset.selectKind&&isElementShown(level,e,findElement(level,e.id)?.host)).map(e=>e.id));});
 list.querySelectorAll('[data-visibility]').forEach(button=>button.onclick=event=>{
  event.preventDefault();event.stopPropagation();const level=project.floors.find(f=>f.id===button.dataset.level),scope=button.dataset.visibility;
  mutate(()=>{
   if(scope==='floor')level.hidden=!level.hidden;
   else if(scope==='kind'){const show=button.getAttribute('aria-pressed')!=='true';if(show)level.hidden=false;setGroupVisibility(level,button.dataset.kind,show);}
   else{const item=findElement(level,button.dataset.kind),e=item.element,show=button.getAttribute('aria-pressed')!=='true';e.hidden=!show;if(show){level.hidden=false;setGroupVisibility(level,e.kind,true);if(item.host){item.host.hidden=false;setGroupVisibility(level,'wall',true);}}}
   setSelection([...selectedIds].filter(id=>{const item=findElement(floor(),id);return item&&isElementShown(floor(),item.element,item.host);}));
  },'Видимость изменена');
 });
}
function beginElementDrag(id,point,handle=null){
 if(!findElement(floor(),id))return;
 if(!selectedIds.has(id))select(id);
 else editorFeedback={};
 const ids=[...assemblySelection(floor(),selectedIds)];
 const rotationIds=handle==='rotate-group'?[...selectedIds]:null;
 const rotationCenter=rotationIds?groupRotation(floor(),rotationIds)?.center:null;
 if(rotationIds&&!rotationCenter)return;
 const options=sceneOptions();
 const direction=point.view||planDirection,frame=elementFrame(findElement(floor(),id).element),[low,high]=verticalRange(findElement(floor(),id).element,findElement(floor(),id).host);
 const depth=point.depth??(['top','bottom'].includes(direction)?floor().elevation+(low+high)/2:['front','back'].includes(direction)?frame.center.y:frame.center.x);
 movement={before:snapshot(),id,ids,handle,rotationIds,rotationCenter,start:{x:point.x,y:point.y,...(point.z!==undefined?{z:point.z}:{}),...(point.view?{view:point.view}:{}),...(point.depth!==undefined?{depth:point.depth}:{})},view:direction,depth,projected:{},valid:null,
  targets:snapTargets(floor(),ids,preferences.axes,options),anchors:selectionAnchors(floor(),ids)};
}
function selectionAnchors(current,ids){
 return ids.flatMap(id=>{const item=findElement(current,id);return item?elementAnchors(item.element,item.host):[];});
}
function accurateFeedback(feedback,points){
 if(!feedback.label)return feedback;
 const hit=feedback.marker&&points.some(p=>length(sub(p,feedback.marker))<1e-6);
 const proposed=feedback.guides||[];
 const guides=proposed.filter(g=>{
  if(g.component)return points.some(p=>Math.abs(p[g.component]-g.a[g.component])<1e-6);
  if(!g.axis&&!g.face)return !!hit;
  const d=sub(g.b,g.a),l=length(d);
  return l>0&&points.some(p=>Math.abs((p.x-g.a.x)*d.y-(p.y-g.a.y)*d.x)/l<1e-6);
 });
 const label=guides.length?'Выравнивание':'';
 return {...feedback,guides,marker:hit?feedback.marker:null,
  label:hit||label&&guides.length===proposed.length?feedback.label:label};
}
function previewElementDrag(point,shift=false,disableSnap=false,unit=pixelUnit()){
 if(!movement)return;const drag=movement,sourceFloor=drag.before.project.floors.find(f=>f.id===floorId),original=findElement(sourceFloor,drag.id),candidate=clone(drag.before.project),candidateFloor=candidate.floors.find(f=>f.id===floorId),tol=unit*8;
 let dx=point.x-drag.start.x,dy=point.y-drag.start.y,feedback={},description='';
 if(Math.hypot(dx,dy)<.0001&&Math.abs((point.z||0)-(drag.start.z||0))<.0001&&!drag.valid)return;
 try{
  if(drag.handle==='vertical'){
   let delta=point.z!==undefined?point.z-(drag.start.z||0):-dy;
   if(shift)delta=Math.round(delta/.1)*.1;
   const direction=['top','bottom','orbit'].includes(drag.view)?'front':drag.view;
   const set=drag.projected[direction]??=viewSnapSet(sourceFloor,drag.ids,direction,sceneOptions());
   const result=snapViewTranslation(sourceFloor,drag.ids,direction,0,-delta,tol,{set,onlyAxis:'y',snap:preferences.snap&&!disableSnap&&!shift,alignment:preferences.guides,axes:preferences.axes,gridSnap:preferences.gridSnap&&!disableSnap&&!shift,gridStep:preferences.gridStep});
   delta=-result.dy;const frame=elementFrame(original.element,original.host);
   feedback={...result,plane:{view:direction,depth:['front','back'].includes(direction)?frame.center.y:frame.center.x}};
   translateVertical(candidateFloor,drag.ids,delta);description='Перемещение по Z · '+fmt(delta*1000)+' мм';
  }else if(drag.handle==='view-plane'){
   const direction=drag.view;
   const onlyAxis=shift?(Math.abs(dx)>Math.abs(dy)?'x':'y'):null;if(onlyAxis==='x')dy=0;if(onlyAxis==='y')dx=0;
   const set=drag.projected[direction]??=viewSnapSet(sourceFloor,drag.ids,direction,sceneOptions());
   const result=snapViewTranslation(sourceFloor,drag.ids,direction,dx,dy,tol,{set,onlyAxis,snap:preferences.snap&&!disableSnap,alignment:preferences.guides,axes:preferences.axes,gridSnap:preferences.gridSnap&&!disableSnap,gridStep:preferences.gridStep});
   dx=result.dx;dy=result.dy;feedback=accurateFeedback({...result,plane:{view:direction,depth:drag.depth}},set.anchors.map(p=>({x:p.x+dx,y:p.y+dy})));
   const delta=viewDelta(dx,dy,direction);if(delta.x||delta.y)translateSelection(candidateFloor,drag.ids,delta.x,delta.y);
   if(delta.z)translateVertical(candidateFloor,drag.ids,delta.z);description='Перемещение в плоскости вида';
  }else if(drag.handle==='rotate'||drag.handle==='rotate-group'){
   const group=drag.handle==='rotate-group';
   const center=drag.rotationCenter||elementFrame(original.element,original.host).center,initial=Math.atan2(drag.start.y-center.y,drag.start.x-center.x),current=Math.atan2(point.y-center.y,point.x-center.x),angle=group?0:elementAngle(original.element),raw=angle+(current-initial)*180/Math.PI;
   let target=raw;if(shift)target=Math.round(raw/15)*15;else if(preferences.snap&&!disableSnap&&Math.abs(raw-Math.round(raw/45)*45)<3)target=Math.round(raw/45)*45;
   if(group)rotateSelection(candidateFloor,drag.rotationIds,target,center);
   else rotateElement(candidateFloor,drag.id,normalAngle(target-angle));
   description=(group?'Поворот группы · ':'Поворот · ')+fmt(normalAngle(target),1)+'°';feedback={guides:[{a:center,b:point,axis:true}]};
  }else if(drag.handle){
   let target={x:point.x,y:point.y};
   if(preferences.snap&&!disableSnap){feedback=snapPoint(target,drag.targets,tol,{alignment:preferences.guides,axes:preferences.axes});if(feedback.label)target=feedback.point;}
   if(!feedback.label&&preferences.gridSnap&&!disableSnap)target=snapToGrid(target,preferences.gridStep);
   resizeElement(candidateFloor,drag.id,drag.handle,target);description='Изменение размера';
   const actual=findElement(candidateFloor,drag.id),edited=actual.element,handle=transformHandles(edited,actual.host,pixelUnit()).find(h=>h.key===drag.handle);
   if(handle&&(drag.handle==='diameter'||drag.handle==='bladeDiameter'))description=`${handle.label} · ${fmt(edited[drag.handle]*1000)} мм`;
   else if(edited.a&&edited.mode!=='angle')description=`Длина · ${fmt(wallLength(edited)*1000)} мм`;
   if(handle)feedback=accurateFeedback(feedback,[handle]);
  }else{
   if(shift){if(Math.abs(dx)>Math.abs(dy))dy=0;else dx=0;}
   if(preferences.snap&&!disableSnap){
    const wallSnap=original.element.kind==='wall'&&preferences.guides&&!shift
     ?snapWallTranslation(original.element,sourceFloor.walls.filter(w=>!drag.ids.includes(w.id)&&isElementShown(sourceFloor,w)),dx,dy,tol):null;
    const generic=snapTranslation(sourceFloor,drag.ids,dx,dy,tol,{alignment:preferences.guides,axes:preferences.axes,targets:drag.targets,anchors:drag.anchors});
    if(generic.label===INTERSECTION_ROLE)feedback=generic;
    else if(wallSnap?.guides.length===2)feedback=wallSnap;
    else feedback=generic.marker?generic:wallSnap??generic;
    if(feedback.label){dx=feedback.dx;dy=feedback.dy;}
   }
   if(!feedback.label&&preferences.gridSnap&&!disableSnap){
    const anchor=elementPosition(original.element,original.host),target=snapToGrid({x:anchor.x+dx,y:anchor.y+dy},preferences.gridStep);
    dx=target.x-anchor.x;dy=target.y-anchor.y;
   }
   if(shift){if(Math.abs(point.x-drag.start.x)>Math.abs(point.y-drag.start.y))dy=0;else dx=0;}
   translateSelection(candidateFloor,drag.ids,dx,dy);description=`Перемещение · ΔX ${fmt(dx*1000)} · ΔY ${fmt(dy*1000)} мм`;
   feedback=accurateFeedback(feedback,selectionAnchors(candidateFloor,drag.ids));
  }
  if(preferences.surfacePlacement&&(!drag.handle||drag.handle==='view-plane'&&viewDelta(dx,dy,drag.view||planDirection).z===0))for(const id of drag.ids){const e=findElement(candidateFloor,id)?.element;if(e)autoPlaceOnSurface(candidateFloor,e,drag.ids);}
  validateProject(candidate);project=candidate;drag.valid=candidate;editorFeedback=feedback;renderPlanView();refreshScene();$('tool-status').textContent=description+(feedback.label?' · '+feedback.label:'');
 }catch(error){$('tool-status').textContent='Ограничение геометрии: '+error.message;}
}
function finishElementDrag(){if(!movement)return;const drag=movement;movement=null;editorFeedback={};surface.classList.remove('moving-element');if(drag.valid&&JSON.stringify(drag.valid)!==JSON.stringify(drag.before.project)){history.push(drag.before);if(history.length>60)history.shift();future=[];project.updatedAt=new Date().toISOString();save();}render();$('tool-status').textContent='Выбор · ручки размера · круглая ручка поворота';}
function cancelElementDrag(){if(!movement)return;project=clone(movement.before.project);movement=null;editorFeedback={};surface.classList.remove('moving-element');render();$('tool-status').textContent='Изменение отменено';}

function nudgeSelected(dx,dy){if(selectedIds.size)mutate(()=>{translateSelection(floor(),selectedIds,dx,dy);if(preferences.surfacePlacement)for(const id of selectedIds){const e=findElement(floor(),id)?.element;if(e)autoPlaceOnSurface(floor(),e,[...selectedIds]);}});}
function nudgeVertical(delta){if(selectedIds.size)mutate(()=>translateVertical(floor(),selectedIds,delta),'Перемещение по Z · '+fmt(delta*1000)+' мм');else toast('Сначала выделите детали.');}
function openWorkspaceProject(next){if(!save())return;try{const catalog=saveProjects(localStorage,projects,next);projects=catalog;project=clone(next);}catch{toast('Не удалось сохранить новый проект. Скачайте текущий проект и освободите место.');return;}floorId=buildingFloor(project).id;setSelection([]);history=[];future=[];draft=[];section=false;setTool('select');fitPlan();render();scene?.reset();$('modal').close();}
function showNewProject(){modal('Создать проект','<p>Откроется пустой проект с первым этажом и уровнем «Фундамент». Текущий проект останется в списке «Мои проекты».</p><label for="new-project-name">Название проекта</label><input type="text" id="new-project-name" maxlength="100" value="Новый проект"><div class="modal-actions"><button class="button" id="cancel-new-project">Отмена</button><button class="button primary" id="create-project-confirm">Создать проект</button></div>');const submit=()=>{const name=$('new-project-name').value.trim();if(name)openWorkspaceProject(createEmptyProject(name));};$('create-project-confirm').onclick=submit;$('cancel-new-project').onclick=()=>$('modal').close();$('new-project-name').onkeydown=e=>{if(e.key==='Enter')submit();};$('new-project-name').select();}
function showProjects(){if(!save())return;modal('Мои проекты','<p>Проекты на этом устройстве</p><div id="project-catalog" class="project-catalog"></div><div class="modal-actions"><button class="button primary" id="catalog-new-project"><i data-icon="plus"></i>Новый проект</button></div>');for(const p of [...projects].reverse()){const button=document.createElement('button');button.className='catalog-project'+(p.id===project.id?' active':'');button.innerHTML='<i data-icon="folder"></i><span><strong></strong><small></small></span><i data-icon="chevron"></i>';button.querySelector('strong').textContent=p.name;button.querySelector('small').textContent=p.floors.filter(f=>!isFoundationFloor(f)).length+' эт. · '+new Date(p.updatedAt).toLocaleDateString('ru-RU')+(p.id===project.id?' · открыт':'');button.onclick=()=>openWorkspaceProject(p);$('project-catalog').append(button);}$('catalog-new-project').onclick=showNewProject;hydrateIcons($('modal-content'));}
function undo(){if(!history.length)return;future.push(snapshot());restore(history.pop());}
function redo(){if(!future.length)return;history.push(snapshot());restore(future.pop());}
function applyPreferenceButtons(){for(const [id,key] of [['grid-button','grid'],['grid-snap-button','gridSnap'],['labels-button','labels'],['dimensions-button','dimensions'],['snap-button','snap'],['guides-button','guides'],['hole-xray-button','holeXray'],['surface-placement-button','surfacePlacement'],['textures-button','textures']]){$(id).classList.toggle('active',preferences[key]);$(id).setAttribute('aria-pressed',String(preferences[key]));} $('axes-button').classList.toggle('active',preferences.axes);syncAxisOptions();}
function togglePreference(key){preferences[key]=!preferences[key];savePreferences();render();}
const typeMenu=$('tool-types-menu');
let typeMenuAnchor=null;
function closeToolTypeMenu(returnFocus=false){
 const anchor=typeMenuAnchor;
 if(!anchor)return;
 typeMenuAnchor=null;
 typeMenu.hidden=true;
 typeMenu.replaceChildren();
 anchor.setAttribute('aria-expanded','false');
 if(returnFocus)anchor.focus({preventScroll:true});
}
function connectTypeMenu(anchor,open){
 if(!anchor)return;
 anchor.setAttribute('aria-haspopup','menu');
 anchor.setAttribute('aria-controls',typeMenu.id);
 anchor.setAttribute('aria-expanded','false');
 anchor.onclick=()=>open(anchor,false);
 anchor.onkeydown=event=>{
  if(['Enter',' '].includes(event.key)){event.stopPropagation();return;}
  if(!['ArrowDown','ArrowUp'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  open(anchor,event.key==='ArrowUp');
 };
}
function showToolTypeMenu(anchor,title,options,last){
 if(typeMenuAnchor===anchor){closeToolTypeMenu(true);return;}
 closeMenus();
 typeMenuAnchor=anchor;
 typeMenu.setAttribute('aria-label',title);
 typeMenu.innerHTML=`<div class="menu-caption" aria-hidden="true">${escapeHTML(title)}</div>${options.map(({name,icon,details,current})=>`
  <button type="button" role="menuitem" tabindex="-1" ${current?'aria-current="true"':''}><i data-icon="${icon}" aria-hidden="true"></i>
   <span><strong>${escapeHTML(name)}</strong><small>${escapeHTML(details)}</small></span>
   ${current?'<i class="small" data-icon="check-circle" aria-hidden="true"></i>':''}
  </button>`).join('')}`;
 const buttons=[...typeMenu.querySelectorAll('button')];
 buttons.forEach((button,index)=>button.onclick=()=>{
  closeToolTypeMenu(true);
  options[index].action();
 });
 hydrateIcons(typeMenu);
 anchor.setAttribute('aria-expanded','true');
 typeMenu.hidden=false;
 typeMenu.scrollTop=0;
 const {left,right,top}=anchor.getBoundingClientRect(),{width,height}=typeMenu.getBoundingClientRect();
 const margin=8,preferred=right+margin+width<=innerWidth-margin||left-width-margin<margin?right+margin:left-width-margin;
 typeMenu.style.left=`${Math.max(margin,Math.min(preferred,innerWidth-width-margin))}px`;
 typeMenu.style.top=`${Math.max(margin,Math.min(top,innerHeight-height-margin))}px`;
 (last?buttons.at(-1):buttons[0])?.focus();
}
typeMenu.addEventListener('keydown',event=>{
 event.stopPropagation();
 if(event.key==='Escape'||event.key==='Tab'){
  if(event.key==='Escape')event.preventDefault();
  closeToolTypeMenu(true);return;
 }
 if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
 event.preventDefault();
 const items=[...typeMenu.querySelectorAll('button')],index=items.indexOf(document.activeElement);
 const next=event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowUp'?-1:1)+items.length)%items.length;
 items[next]?.focus();
});
document.addEventListener('scroll',event=>{
 if(typeMenuAnchor&&event.target.contains(typeMenuAnchor))closeToolTypeMenu();
},true);
function closeMenus(){
 closeToolTypeMenu();
 $('editor-menu').hidden=true;
 for(const [panel,button] of [['export-menu','export-button'],['project-menu','project-menu-button'],['axes-menu','axes-button']]){
  $(panel).hidden=true;
  $(button).setAttribute('aria-expanded','false');
 }
}
function menu(id,buttonId){const wasHidden=$(id).hidden;closeMenus();$(id).hidden=!wasHidden;$(buttonId).setAttribute('aria-expanded',String(wasHidden));}
let editorMenuOrigin;
function showEditorMenu(event,id,point){
 closeMenus();
 const panel=$('editor-menu');
 editorMenuOrigin=event.target.closest('#plan-svg,canvas,button')||document.activeElement;
 if(id&&!selectedIds.has(id))select(id);
 const item=id?selected():null,kind=item?.element.kind;
 panel.replaceChildren();
 const add=(name,icon,action,disabled=false)=>{
  const button=document.createElement('button'),symbol=document.createElement('i');
  symbol.dataset.icon=icon;button.type='button';button.setAttribute('role','menuitem');
  button.append(symbol,name);button.disabled=disabled;button.tabIndex=-1;
  button.addEventListener('click',()=>{closeMenus();action();});
  panel.append(button);
 };
 const separator=()=>{
  const rule=document.createElement('div');rule.className='menu-separator';rule.setAttribute('role','separator');panel.append(rule);
 };
 if(id){
  if(kind==='wall'&&point)add('Создать дверной проём','doorway',()=>addDoorway(item.element,projectPoint(point,item.element).distance));
  if(kind==='doorway')add('Вставить дверь','door',()=>changeDoor(item.element.id,true));
  if(item&&isRoundStructure(item.element))add(pileCapFor(floor(),item.element.id)?'Выбрать оголовок':'Добавить оголовок','pile-cap',()=>selectOrAddCap(item.element));
  if(item&&$('inspector-content').offsetWidth)add('Свойства','edit',()=>$('inspector-content').querySelector('.property-section:not([hidden]) [data-property]')?.focus());
  add('Дублировать','copy',copySelected);
  if(kind==='door')add('Вынуть дверь','doorway',()=>changeDoor(item.element.id,false));
  else add(kind==='doorway'?'Удалить проём':'Удалить','trash',removeSelected);
 }else{
  add('Отменить','undo',undo,!history.length);
  add('Повторить','redo',redo,!future.length);
  add('Вписать модель','fit',()=>{fitPlan();scene?.reset();});
 }
 separator();
 add(preferences.textures?'Отключить текстуры':'Включить текстуры','palette',()=>togglePreference('textures'));
 hydrateIcons(panel);
 panel.hidden=false;
 const {width,height}=panel.getBoundingClientRect();
 panel.style.left=Math.max(8,Math.min(event.clientX+3,window.innerWidth-width-8))+'px';
 panel.style.top=Math.max(8,Math.min(event.clientY+3,window.innerHeight-height-8))+'px';
 panel.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
}
$('editor-menu').addEventListener('keydown',event=>{
 event.stopPropagation();
 if(event.key==='Escape'||event.key==='Tab'){
  if(event.key==='Escape')event.preventDefault();
  closeMenus();editorMenuOrigin?.focus({preventScroll:true});return;
 }
 if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
 event.preventDefault();
 const items=[...$('editor-menu').querySelectorAll('button:not(:disabled)')],index=items.indexOf(document.activeElement);
 const next=event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowUp'?-1:1)+items.length)%items.length;
 items[next]?.focus();
});
$('editor-menu').addEventListener('contextmenu',event=>event.preventDefault());
document.addEventListener('pointerdown',event=>{
 if(!$('editor-menu').hidden&&!event.target.closest('#editor-menu'))closeMenus();
 if(typeMenuAnchor&&!typeMenu.contains(event.target)&&!typeMenuAnchor.contains(event.target))closeToolTypeMenu();
});
window.addEventListener('resize',closeMenus);
function showEstimate(scope=''){
 const rows=buildEstimate(project,scope),priced=rows.filter(r=>r.price!==null),total=priced.reduce((n,r)=>n+r.total,0);
 modal('Смета и номенклатура',`<div class="estimate-controls"><label for="estimate-floor">Состав сметы</label><select id="estimate-floor"><option value="">Все этажи</option>${project.floors.map(f=>`<option value="${escapeHTML(f.id)}" ${scope===f.id?'selected':''}>${escapeHTML(f.name)}</option>`).join('')}</select><button class="button" id="estimate-save">Сохранить цены</button><button class="button" id="estimate-csv"><i data-icon="download"></i>Скачать CSV</button></div>
 <div class="estimate-summary"><span>Позиций <strong>${rows.length}</strong></span><span>Изделий <strong>${rows.reduce((n,r)=>n+r.quantity,0)} шт.</strong></span><span>Сумма по заполненным ценам <strong>${fmt(total,2)} ₽</strong></span></div>
 <p class="property-note">Включены все детали выбранных этажей, в том числе скрытые. Обвязка считается отдельными досками. Помещения, пустые проёмы, размеры и вспомогательные линии не являются изделиями. Укажите цены за штуку для расчёта стоимости. Заполнено цен: ${priced.length} из ${rows.length}.</p>
 <div class="estimate-table-wrap"><table class="estimate-table"><thead><tr><th>Номенклатура</th><th>Размеры</th><th>Материал</th><th>Кол-во, шт.</th><th>Цена, ₽/шт.</th><th>Сумма, ₽</th><th>Этажи</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td>${escapeHTML(r.name)}</td><td>${escapeHTML(r.size)}</td><td>${escapeHTML(r.material||'—')}</td><td>${r.quantity}</td><td><input type="number" min="0" max="1000000000" step=".01" data-estimate-price="${i}" aria-label="Цена: ${escapeHTML(r.name+' '+r.size)}" placeholder="Не задана" value="${r.price??''}"></td><td>${r.total===null?'—':fmt(r.total,2)}</td><td>${escapeHTML(Object.entries(r.floors).map(([f,n])=>f+': '+n).join(', '))}</td></tr>`).join('')||'<tr><td colspan="7">В проекте пока нет изделий.</td></tr>'}</tbody></table></div>`);
 $('modal').classList.add('estimate-dialog');
 $('estimate-floor').onchange=event=>showEstimate(event.target.value);
 const commitPrices=()=>{
  const entries=$$('[data-estimate-price]').map(input=>({key:rows[Number(input.dataset.estimatePrice)].key,old:rows[Number(input.dataset.estimatePrice)].price,value:input.value.trim()===''?null:Math.round(input.valueAsNumber*100)/100}));
  if(entries.some(e=>e.value!==null&&(!Number.isFinite(e.value)||e.value<0||e.value>1e9))){toast('Введите цену от 0 до 1 000 000 000 ₽.');return false;}
  if(entries.every(e=>e.old===e.value))return true;
  return mutate(()=>{project.estimatePrices??={};for(const {key,value} of entries)if(value===null)delete project.estimatePrices[key];else project.estimatePrices[key]=value;},'Цены сохранены');
 };
 $('estimate-save').onclick=()=>{if(commitPrices())showEstimate(scope);};
 $$('[data-estimate-price]').forEach(input=>input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();if(commitPrices())showEstimate(scope);}});
 $('estimate-csv').onclick=()=>{if(!commitPrices())return;const data=estimateCSV(buildEstimate(project,scope)),url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='Смета — '+project.name.replace(/[<>:"/\\|?*]/g,'-')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);showEstimate(scope);};
}
function modal(title,content){$('modal').classList.remove('estimate-dialog','foundation-dialog');closeMenus();$('modal-title').textContent=title;$('modal-content').innerHTML=content;hydrateIcons($('modal-content'));$('modal').showModal();}
function chooseStair(anchor,last){
 const options=[
  {name:'Маршевая по точкам (угловая)',icon:'stair',details:'Марши и площадки',current:tool==='stair'&&stairDraft.type==='angled',action:()=>configureStair('angled')},
  {name:'Винтовая лестница',icon:'rotate',details:'По центру и направлению',current:tool==='stair'&&stairDraft.type==='spiral',action:()=>configureStair('spiral')}
 ];
 showToolTypeMenu(anchor,'Лестницы',options,last);
}
function configureStair(type){
 const level=floor(),upper=upperStairFloors(project.floors,level);
 if(isFoundationFloor(level)){toast('Выберите этаж здания, с которого начнётся лестница.');return;}
 if(!upper.length){
  modal('Лестницы','<p>Для лестницы нужен этаж выше рабочего.</p><div class="modal-actions"><button type="button" class="button primary" id="stair-add-floor">Добавить этаж</button></div>');
  $('stair-add-floor').onclick=()=>{$('modal').close();editFloor();};
  return;
 }
 const {steps,minWidth,maxWidth,minDiameter,maxDiameter,minTurn,maxTurn}=STAIR_LIMITS;
 const stepDefault=f=>Math.max(3,Math.min(steps,Math.round((f.elevation-level.elevation)/.18)));
 const spiral=type==='spiral';
 modal(STAIR_NAMES[type],`<form id="stair-form" class="floor-form">
  <label for="stair-target">Верхний этаж</label><select id="stair-target" name="target">${stairFloorOptions(level,upper[0].id)}</select>
  <label for="stair-steps">Количество ступеней</label><input id="stair-steps" name="steps" type="number" min="3" max="${steps}" value="${stepDefault(upper[0])}" required>
  ${spiral?`
   <label for="stair-diameter">Диаметр, мм</label><input id="stair-diameter" name="diameter" type="number" min="${minDiameter*1000}" max="${maxDiameter*1000}" value="1800" required>
   <label for="stair-turn">Угол закрутки, °</label><input id="stair-turn" name="turn" type="number" min="${minTurn}" max="${maxTurn}" value="270" required>
   <label for="stair-direction">Направление подъёма</label><select id="stair-direction" name="direction"><option value="1">По часовой стрелке</option><option value="-1">Против часовой стрелки</option></select>
   <p id="stair-draw-hint">Укажите центр и направление первой ступени.</p>
  `:`
   <label for="stair-width">Ширина марша, мм</label><input id="stair-width" name="width" type="number" min="${minWidth*1000}" max="${maxWidth*1000}" value="1000" required>
   <p id="stair-draw-hint">Укажите начало, повороты и конец. На поворотах появятся площадки.</p>
  `}
  <div class="modal-actions"><button class="button primary" type="submit">Разместить на плане</button></div>
 </form>`);
 const form=$('stair-form'),inputs=form.elements;
 inputs.target.onchange=()=>{
  if(inputs.steps.value===inputs.steps.defaultValue){
   inputs.steps.defaultValue=stepDefault(upper.find(f=>f.id===inputs.target.value));
   inputs.steps.value=inputs.steps.defaultValue;
  }
 };
 form.onsubmit=event=>{
  event.preventDefault();
  const target=upper.find(f=>f.id===inputs.target.value);
  stairDraft={type,targetFloorId:target.id,height:target.elevation-level.elevation,steps:inputs.steps.valueAsNumber};
  if(spiral){
   stairDraft.diameter=inputs.diameter.valueAsNumber/1000;
   stairDraft.turn=inputs.turn.valueAsNumber*Number(inputs.direction.value);
  }else stairDraft.width=inputs.width.valueAsNumber/1000;
  $('modal').close();setTool('stair');selectMany([]);$('plan-svg').focus({preventScroll:true});
 };
}
function chooseConstruction(anchor,last){
 const options=[...Object.entries(GUIDE_STYLES),['point','Опорная точка']].map(([key,name])=>({
  name,icon:key==='point'?'axis':'align',details:key==='point'?'По точке':'По двум точкам',
  current:tool==='construction'&&constructionType===key,
  action:()=>{constructionType=key;inspectorTab='geometry';setTool('construction');$('plan-svg').focus({preventScroll:true});}
 }));
 showToolTypeMenu(anchor,'Вспомогательная геометрия',options,last);
}
function chooseStructure(anchor,category,cap,last){
 const options=category==='foundation'?[
  {name:'Под несущими стенами',icon:'foundation',details:'Сваи, оголовки и обвязка по модели',action:()=>chooseAutoFoundation(true)},
  {name:'Фундамент и обвязка по расчёту',icon:'foundation',details:'Автоматическая раскладка · СП 352.1325800.2017',action:()=>chooseAutoFoundation(false)},
  {name:'Сваи по области',icon:'pile',details:'Края и деление пополам · шаг '+fmt(pileSpacing*1000)+' мм',current:tool==='pile-area',action:choosePileArea}
 ]:[];
 const methods={round:'По точке',rect:'По точке',fastener:'По точке · Размеры в свойствах',line:'По двум точкам',contour:'По контуру'};
 for(const [type,spec] of Object.entries(STRUCTURE_TYPES)){
  if(spec.kind!==category||cap?.fixPart&&!spec.sizes.headHeight)continue;
  const size=spec.kind==='fastener'?('Ø'+fmt(spec.sizes.diameter*1000,2)+' × '+fmt(spec.sizes.height*1000,2)+' мм')
   :({rim:'3 доски 200 × 50 мм',rimBoard:'Доска 200 × 50 мм'}[type]||'');
  const placement=cap?.fixPart?'В соединение · длина по толщине деталей':cap?'В отверстия оголовка':methods[spec.shape];
  options.push({name:spec.name,icon:spec.icon,details:[size,placement].filter(Boolean).join(' · '),
   current:!cap&&tool==='structure'&&structureType===type,
   action:()=>{
    if(cap){installCapFasteners(cap,type);return;}
    structureType=type;inspectorTab='geometry';
    if(category==='foundation')chooseFloor(foundationFloor(project).id);
    setTool('structure');$('plan-svg').focus({preventScroll:true});
   }
  });
 }
 const title=cap?.fixPart?'Крепёж для соединения':cap?'Крепёж в отверстия оголовка':anchor.getAttribute('aria-label');
 showToolTypeMenu(anchor,title,options,last);
}
function chooseAutoFoundation(underWalls){
 const dialog=$('modal'),level=buildingFloor(project),target=foundationFloor(project);
 const open=underWalls?openBearingFoundationWizard:openFoundationWizard;
 open({dialog,show:content=>modal(underWalls?'Под несущими стенами':'Фундамент и обвязка',content),project,level,target,wallIds:[...selectedIds],dark:preferences.dark,
  onCreate:elements=>{
   if(!mutate(()=>{target.structures.push(...elements);floorId=target.id;setSelection([]);},'Фундамент и обвязка созданы'))return false;
   dialog.close();setTool('select');fitPlan();scene?.reset();
   return true;
  }
 });
}
function choosePileArea(){
 modal('Сваи по области',`<form id="pile-area-form" class="floor-form">
  <label for="pile-area-type">Тип свай</label><select id="pile-area-type"><option value="screwPile">Винтовые сваи</option><option value="pile">Бетонные сваи</option></select>
  <label for="pile-area-step">Шаг свай, мм</label><input id="pile-area-step" type="number" min="100" max="100000" step="1" value="${pileSpacing*1000}" required>
  <p>Перетащите мышь по плану, чтобы задать прямоугольник. Сначала сваи ставятся по краям. Промежутки делятся пополам, пока расстояние между соседними сваями не станет меньше заданного шага. По тем же осям заполняется область внутри.</p>
  <div class="modal-actions"><button type="submit" class="button primary">Задать область мышью</button></div>
 </form>`);
 $('pile-area-type').value=pileAreaType;
 $('pile-area-form').onsubmit=event=>{
  event.preventDefault();pileAreaType=$('pile-area-type').value;pileSpacing=$('pile-area-step').valueAsNumber/1000;
  $('modal').close();chooseFloor(foundationFloor(project).id);setTool('pile-area');
 };
}
function updatePileArea(point){
 pileArea.b=point;
 try{
  pileArea.points=pileAreaPoints(pileArea.a,point,pileSpacing,2000);pileArea.error='';
  $('tool-status').textContent=`Свай в области · ${pileArea.points.length} · Отпустите кнопку для создания`;
 }catch(error){pileArea.points=[];pileArea.error=error.message;$('tool-status').textContent=error.message;}
 renderPlanView();
}
function finishPileArea(event){
 const area=pileArea;pileArea=null;editorFeedback={};
 if(Math.hypot(event.clientX-area.screen.x,event.clientY-area.screen.y)<5){renderPlanView();return;}
 if(area.error){toast(area.error);renderPlanView();return;}
 if(Math.abs(area.a.x-area.b.x)<.2||Math.abs(area.a.y-area.b.y)<.2){toast('Задайте область шириной и длиной от 200 мм.');renderPlanView();return;}
 const existing=floor().structures.filter(isRoundStructure);
 const points=area.points.filter(p=>!existing.some(e=>Math.hypot(p.x-e.x,p.y-e.y)<1e-6));
 if(!points.length){toast('В этих точках сваи уже установлены.');renderPlanView();return;}
 if(points.length+floor().structures.length>2000){toast('На этаже поддерживается до 2000 конструктивных элементов. Уменьшите область.');renderPlanView();return;}
 const created=points.map(p=>makeStructure(pileAreaType,uid('ФН'),[p]));
 mutate(()=>{floor().structures.push(...created);setSelection(created.map(e=>e.id));},'Добавлено свай · '+created.length);
 setTool('select');
}
function editFloor(level){
 const buildingLevels=floorsByElevation().filter(f=>!isFoundationFloor(f));
 if(!level&&buildingLevels.length>=20){toast('В проекте может быть до 20 этажей здания.');return;}
 const top=buildingLevels[0];
 const initial=level||{name:`${buildingLevels.length+1} этаж`,elevation:top?Math.min(200,top.elevation+top.height):0,height:top?.height??3};
 const building=level&&!isFoundationFloor(level);
 const hasUpper=building&&buildingLevels.some(other=>other.elevation>level.elevation+1e-6);
 modal(level?'Настроить этаж':'Добавить этаж',`<form id="floor-form" class="floor-form">
  <label for="floor-name">Название</label><input id="floor-name" type="text" maxlength="100" required value="${escapeHTML(initial.name)}">
  <label for="floor-level">${level&&isFoundationFloor(level)?'Отметка уровня, м':'Отметка пола, м'}</label><input id="floor-level" type="number" required min="-100" max="200" step="any" value="${initial.elevation}">
  <label for="floor-height">Высота этажа, м</label><input id="floor-height" type="number" required min="1" max="15" step="any" value="${initial.height}">
  ${building?'<p class="property-note">При изменении высоты стены до верха этажа и перекрытия на его верхней отметке подстроятся.</p>':''}
  ${hasUpper?'<label class="floor-shift"><input id="shift-upper-floors" type="checkbox" checked> Сдвинуть этажи выше на разницу высот</label>':''}
  <p id="floor-form-error" class="form-error" role="alert" hidden></p>
  <div class="modal-actions"><button class="button" id="cancel-floor" type="button">Отмена</button><button class="button primary" type="submit">${level?'Сохранить':'Создать этаж'}</button></div>
 </form>`);
 $('cancel-floor').onclick=()=>$('modal').close();
 $('floor-form').onsubmit=event=>{
  event.preventDefault();
  const name=$('floor-name').value.trim();
  if(!name){$('floor-name').focus();return;}
  const settings={name,elevation:$('floor-level').valueAsNumber,height:$('floor-height').valueAsNumber};
  const ok=mutate(()=>{
   if(level)updateFloorSettings(project,level.id,settings,{shiftUpper:$('shift-upper-floors')?.checked??false});
   else{
    const next=newFloor(settings.name,settings.elevation,settings.height);
    project.floors.push(next);
    floorId=next.id;setSelection([]);draft=[];hover=null;editorFeedback={};section=false;
   }
  },level?'Параметры этажа сохранены':'Этаж создан',message=>{
   const error=$('floor-form-error');error.textContent=message;error.hidden=false;
  });
  if(ok){$('modal').close();if(!level||planDirection!=='top')fitPlan();}
 };
 $(level?'floor-height':'floor-name').select();
}
function actionModal(title,description,label,callback){modal(title,`<p>${description}</p><div class="modal-actions"><button class="button" id="cancel-action">Отмена</button><button class="button primary" id="confirm-action">${label}</button></div>`);$('cancel-action').onclick=()=>$('modal').close();$('confirm-action').onclick=()=>{$('modal').close();callback();};}
function currentPlanSVG(options,levels=[floor(),...otherFloors()],direction=planDirection){
 levels=levels.map(displayFloor);
 return direction==='top'?exportSVG(levels[0],options):exportOrthographic(levels,direction,options);
}
async function exportProject(format){
 closeMenus();
 if(format==='print'){printPlan();return;}
 const vector=format==='svg',extension=vector?'svg':'json',type=vector?'image/svg+xml':'application/json';
 const name=project.name.replace(/[<>:"/\\|?*]/g,'-')+(vector?' — '+floor().name:'');
 let data;
 if(vector){
  const options={labels:preferences.labels,dimensions:preferences.dimensions,holeXray:preferences.holeXray,textures:preferences.textures};
  const direction=planDirection,levels=clone([floor(),...otherFloors()]);
  if(options.textures){
   const names=levels.flatMap(level=>listElements(level).map(element=>element.material||'Дерево'));
   options.materialImages=await embedMaterialImages(names);
  }
  data=currentPlanSVG(options,levels,direction);
 }else data=JSON.stringify(project,null,2);
 const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');
 a.href=url;
 a.download=name+'.'+extension;
 a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
 toast(vector?'Векторный план SVG скачан.':'Проект скачан. Его можно открыть на другом устройстве.');
}
function printPlan(){const sheet=$('print-sheet');sheet.replaceChildren();const title=document.createElement('h1');title.textContent=project.name+' · '+floor().name;sheet.append(title);const drawing=document.createElement('div');drawing.innerHTML=currentPlanSVG({labels:true,dimensions:true,holeXray:preferences.holeXray,textures:preferences.textures});sheet.append(drawing);const note=document.createElement('p');note.textContent='Схема из прототипа редактора · '+new Date().toLocaleDateString('ru-RU')+' · Масштаб зависит от настроек печати. Не является рабочей документацией.';sheet.append(note);window.print();}

function syncAxisOptions(){
 for(const input of $('axes-menu').querySelectorAll('input')){
  const kind=input.dataset.axisKind;
  input.checked=kind?preferences.axisTypes[kind]!==false:preferences.axes;
 }
}
function setupAxisOptions(){
 const types=$('axis-type-options');
 for(const [kind,name] of Object.entries(AXIS_TYPES)){
  const label=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';
  input.dataset.axisKind=kind;
  label.append(input,name);
  types.append(label);
 }
 $('axes-button').onclick=()=>{
  menu('axes-menu','axes-button');
  if(!$('axes-menu').hidden)$('axes-menu').querySelector('input').focus();
 };
 $('axes-menu').addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.stopPropagation();closeMenus();$('axes-button').focus();}
 });
 $('axes-menu').addEventListener('change',event=>{
  const input=event.target,kind=input.dataset.axisKind;
  if(kind)preferences.axisTypes[kind]=input.checked;
  else preferences.axes=input.checked;
  editorFeedback={};
  savePreferences();render();
 });
}

function setupFurnitureLibrary(){const root=document.createElement('div');root.className='library-grid furniture-library';for(const type of ['sofa','table','chair','desk','bed','plant','stairs','cabinet','tub','basin','toilet']){const button=document.createElement('button');button.innerHTML='<i data-icon="cube"></i><strong></strong>';button.querySelector('strong').textContent=type==='stairs'?'Лестницы':FURNITURE_TYPES[type];if(type==='stairs'){button.querySelector('i').dataset.icon='stair';connectTypeMenu(button,chooseStair);root.append(button);continue;}button.onclick=()=>{mutate(()=>{const e=makeFurniture(type,Math.round((camera.x+camera.w/2)*20)/20,Math.round((camera.y+camera.h/2)*20)/20,uid('МБ'));if(preferences.surfacePlacement)autoPlaceOnSurface(floor(),e);floor().furniture.push(e);setSelection([e.id]);},'Элемент добавлен. Перетащите его на нужное место.');setTool('select');};root.append(button);}$('library-panel').append(root);}
setupFurnitureLibrary();setupAxisOptions();hydrateIcons();render();fitPlan();
$$('[data-tool]').forEach(button=>button.addEventListener('click',()=>setTool(button.dataset.tool)));
$$('[data-structure-category]').forEach(button=>connectTypeMenu(button,(anchor,last)=>chooseStructure(anchor,button.dataset.structureCategory,null,last)));
connectTypeMenu($('construction-button'),chooseConstruction);
connectTypeMenu($('stairs-button'),chooseStair);
$('finish-stair').onclick=()=>finishStair();
$$('[data-library]').forEach(button=>button.addEventListener('click',()=>setTool(button.dataset.library)));
$$('[data-view]').forEach(button=>button.addEventListener('click',()=>{section=false;setView(button.dataset.view);refreshScene();}));
$$('[data-sidebar]').forEach(button=>button.addEventListener('click',()=>{$$('[data-sidebar]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-selected',String(b===button));});$('project-panel').hidden=button.dataset.sidebar!=='project';$('library-panel').hidden=button.dataset.sidebar!=='library';}));
$$('[data-collapse]').forEach(button=>button.addEventListener('click',()=>{const content=$(button.dataset.collapse);content.hidden=!content.hidden;button.setAttribute('aria-expanded',String(!content.hidden));button.querySelector('i').classList.toggle('rotated',content.hidden);}));
$('undo').onclick=undo;$('redo').onclick=redo;$('copy-button').onclick=copySelected;$('delete-button').onclick=removeSelected;$('deselect-button').onclick=()=>select(null);
function choosePlanDirection(value){cancelElementDrag();setTool('select');planDirection=value;planCube?.setView(value);fitPlan();updateToolHint();}
planCube=createViewCube($('plan-view-cube'),{plan:true,onView:choosePlanDirection});
async function chooseSceneDirection(value){cancelElementDrag();sceneDirection=value;await ensureScene();scene.clearMovement();scene.setPreset(value);if(value==='orbit')scene.reset();sceneCube?.setView(value);$('model-container').querySelector('canvas')?.focus({preventScroll:true});}
sceneCube=createViewCube($('scene-view-cube'),{onView:chooseSceneDirection});
$('vertical-move-button').onclick=()=>{verticalMode=!verticalMode;$('vertical-move-button').classList.toggle('active',verticalMode);$('vertical-move-button').setAttribute('aria-pressed',String(verticalMode));setTool('select');};
$('raise-button').onclick=()=>nudgeVertical(.05);$('lower-button').onclick=()=>nudgeVertical(-.05);
$('zoom-in').onclick=()=>zoom(.8);$('zoom-out').onclick=()=>zoom(1.25);$('zoom-fit').onclick=fitPlan;$('scale-button').onclick=fitPlan;$('focus-button').onclick=()=>{fitPlan();scene?.reset();};$('reset-camera').onclick=()=>chooseSceneDirection('orbit');
for(const [id,key] of [['grid-button','grid'],['grid-snap-button','gridSnap'],['labels-button','labels'],['dimensions-button','dimensions'],['snap-button','snap'],['guides-button','guides'],['hole-xray-button','holeXray'],['surface-placement-button','surfacePlacement']])$(id).onclick=()=>togglePreference(key);
 $('textures-button').onclick=()=>togglePreference('textures');
$('sidebar-toggle').onclick=()=>{document.querySelector('.app-shell').classList.toggle('sidebar-hidden');scene?.resize();};
$('export-button').onclick=()=>menu('export-menu','export-button');$('project-menu-button').onclick=()=>menu('project-menu','project-menu-button');$$('[data-export]').forEach(button=>button.onclick=()=>exportProject(button.dataset.export));
$('new-project').onclick=showNewProject;$('my-projects').onclick=showProjects;
document.addEventListener('click',event=>{
 if(!event.target.closest('.dropdown,#export-button,#project-menu-button,.axes-control,[aria-controls="tool-types-menu"]'))closeMenus();
});
$('import-button').onclick=()=>$('import-file').click();
$('import-file').onchange=async event=>{const file=event.target.files[0];event.target.value='';if(!file)return;if(file.size>8*1024*1024){toast('Максимальный размер проекта — 8 МБ.');return;}try{const imported=validateProject(JSON.parse(await file.text()));actionModal('Открыть проект?',`Текущий проект будет заменён. Изменение можно отменить через Ctrl+Z. Скачайте текущий проект, если хотите сохранить отдельную копию.`,'Открыть',()=>{mutate(()=>{project=clone(imported);floorId=buildingFloor(project).id;setSelection([]);},'Проект открыт');fitPlan();});}catch(error){toast(error instanceof SyntaxError?'Не удалось прочитать JSON-файл.':error.message);}};
$('rename-project').onclick=()=>{modal('Название проекта','<p>Название можно изменить в любой момент.</p><label for="project-name-input">Проект</label><input type="text" id="project-name-input" maxlength="100"><div class="modal-actions"><button class="button primary" id="save-project-name">Сохранить</button></div>');$('project-name-input').value=project.name;$('project-name-input').focus();const submit=()=>{const name=$('project-name-input').value.trim();if(!name)return;mutate(()=>project.name=name);$('modal').close();};$('save-project-name').onclick=submit;$('project-name-input').onkeydown=e=>{if(e.key==='Enter')submit();};};
$('reset-project').onclick=()=>actionModal('Восстановить пример?','Откроется исходный дом с двумя этажами и уровнем «Фундамент». Текущую модель можно вернуть через Ctrl+Z.','Восстановить',()=>{mutate(()=>{project=createDemo();floorId=buildingFloor(project).id;setSelection(['СТ-014']);});fitPlan();});
$('theme-button').onclick=()=>{closeMenus();togglePreference('dark');};
$('add-floor').onclick=()=>editFloor();
$('edit-floor').onclick=()=>editFloor(floor());
$('working-floor').onchange=event=>chooseFloor(event.target.value);
$('show-all-floors').onchange=event=>{
 preferences.allFloors=event.target.checked;
 savePreferences();fitPlan();render();
};
$('section-view').onclick=()=>{section=true;setView('3d');$('model-title').textContent='3D · Отсечка';refreshScene();toast('Показана горизонтальная отсечка на высоте 1 150 мм.');};
$('facade-view').onclick=async()=>{section=false;setView('3d');await ensureScene();refreshScene();scene?.facade();$('model-title').textContent='3D · Южный фасад';};
$('sheet-view').onclick=()=>actionModal('План этажа','Откроется диалог печати браузера. Для сохранения PDF выберите соответствующий принтер. Масштаб схемы зависит от настроек печати.','Печать / PDF',printPlan);
$('modal-close').onclick=()=>$('modal').close();$('modal').addEventListener('click',event=>{if(event.target===$('modal')){const r=$('modal').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('modal').close();}});
function showAbout(){modal('Рабочее пространство','<p>Интерактивный прототип архитектурного редактора: план, 3D и свойства элементов в одном окне.</p><p>Проект сохраняется <strong>только в этом браузере</strong>. Чтобы перенести его на другое устройство, используйте «Экспорт → Проект JSON» и «Открыть».</p><p>Режим «Все этажи» показывает здание целиком. Новые элементы создаются на рабочем этаже. Все элементы можно выделять и перемещать. Проекты доступны через меню «Мои проекты». Полноценные BIM-расчёты, IFC и командная работа запланированы на следующих этапах.</p>');}
$('about-button').onclick=showAbout;
const buildButton=$('build-button'),buildVersion=buildButton.dataset.editorVersion;
const buildRevision=new URL(import.meta.url).searchParams.get('v');
const validRevision=value=>typeof value==='string'&&/^[0-9a-f]{40}$/.test(value);
const validBuild=validRevision(buildRevision)&&/^\d+\.\d+\.\d+$/.test(buildVersion);
const buildLabel=(version,revision)=>`${version} · ${revision.slice(0,7)}`;
if(validBuild){
 buildButton.innerHTML=`<span class="build-prefix">Версия</span> ${buildVersion} <small>· ${buildRevision.slice(0,7)}</small>`;
}
buildButton.onclick=()=>{
 const label=validBuild?buildLabel(buildVersion,buildRevision):'Локальная версия';
 modal('Версия редактора',`<p class="build-value">${label}</p><p class="build-result" id="build-result" role="status">${validBuild?'':'Локальная копия открыта для разработки.'}</p>
 <div class="modal-actions"><button class="button" id="check-build" ${validBuild?'':'hidden'}>Проверить обновления</button><button class="button primary" id="apply-build" hidden>Обновить редактор</button></div>`);
 const result=$('build-result'),check=$('check-build'),apply=$('apply-build');
 let nextRevision=null;
 check.onclick=async()=>{
  check.disabled=true;apply.hidden=true;nextRevision=null;
  result.textContent='Проверяю обновления…';
  try{
   const url=new URL('./version.json',import.meta.url);
   url.searchParams.set('check',Date.now());
   const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw new Error('Version check failed');
   const {version,revision}=await response.json();
   if(!validRevision(revision)||typeof version!=='string'||!/^\d+\.\d+\.\d+$/.test(version))throw new Error('Invalid release');
   if(revision===buildRevision)result.textContent='У вас последняя версия.';
   else{
    result.textContent=`Доступна версия ${buildLabel(version,revision)}.`;
    nextRevision=revision;apply.hidden=false;
   }
  }catch{result.textContent='Не удалось проверить версию. Попробуйте ещё раз.';}
  finally{check.disabled=false;}
 };
 apply.onclick=()=>{
  if(!nextRevision)return;
  if(draft.length||pileArea||movement){result.textContent='Завершите построение перед обновлением.';return;}
  if(saveFailed&&!save())return;
  const url=new URL(location.href);
  url.searchParams.set('v',nextRevision);
  location.assign(url.href);
 };
};
function showHelp(){modal('Быстрый старт','<p>Выберите стену на плане, измените её размеры справа и откройте 3D. Для построения стены укажите две точки.</p>'+[['Камера в 3D','WASD · Q/E вверх/вниз · Shift быстрее'],['Высота деталей','Page Up / Down · Shift — 500 мм'],['Выбор / перемещение','V → перетащить'],['Выделение рамкой','Мышь / Shift + мышь'],['Добавить или убрать из выделения','Ctrl + щелчок'],['Добавить рамкой','Ctrl + перетаскивание'],['Изменение размера','Квадратные ручки'],['Поворот','Ручка или угол в свойствах'],['Шаг поворота 15°','Shift'],['Отключить привязки','Alt'],['Точный сдвиг','Стрелки / Shift+стрелки'],['Стена','W'],['Дверной проём','G → стена → размеры'],['Вставить дверь','D → пустой проём'],['Окно','O'],['Контекстное меню','Правая кнопка / Shift+F10'],['Перекрытие','P → точки → Enter'],['Фундаменты / каркас','Выберите тип слева'],['Линейка','L → две точки'],['Размер','M → две точки'],['Угловой размер','A → вершина → по точке на лучах'],['Помещение','R → два угла'],['Панорама плана','Пробел + перетаскивание'],['Масштаб','Колесо мыши'],['Вписать модель','F'],['Отмена / повтор','Ctrl+Z / Ctrl+Shift+Z'],['Дублировать','Ctrl+D'],['Удалить','Delete'],['Завершить инструмент','Esc']].map(([label,key])=>`<div class="shortcut-row"><span>${label}</span><kbd>${key}</kbd></div>`).join(''));}
$('help-button').onclick=showHelp;
$('estimate-button').onclick=()=>showEstimate();$('estimate-menu-button').onclick=()=>showEstimate();
$('settings-button').onclick=()=>{
 modal('Отображение и сетка',`<p>Настройки сохраняются на этом устройстве.</p>
  ${[['grid','Показывать сетку'],['gridSnap','Привязка к сетке'],['dark','Тёмная тема'],['textures','Текстуры материалов'],['rulers','Координатные линейки'],['labels','Названия помещений'],['dimensions','Размеры'],['snap','Привязки к элементам'],['axes','Оси деталей и привязки к осям'],['guides','Направляющие и выравнивание'],['holeXray','Отверстия сквозь детали · пунктир'],['surfacePlacement','Устанавливать на поверхность']].map(([key,label])=>`<label class="settings-option">${label}<input class="toggle" type="checkbox" data-pref="${key}" ${preferences[key]?'checked':''}></label>`).join('')}
  <p class="property-note">Чтобы разрешить погружение в другие детали, отключите «Устанавливать на поверхность». Отметка по высоте в свойствах и вертикальное перемещение задаются явно.</p>
  <form id="grid-step-form" class="floor-form"><label for="grid-step">Шаг сетки, мм</label>
  <input id="grid-step" type="number" min="10" max="100000" step="1" required value="${preferences.gridStep*1000}">
  <div class="modal-actions"><button type="submit" class="button primary">Применить шаг</button></div></form>`);
 $$('[data-pref]').forEach(input=>input.onchange=()=>{preferences[input.dataset.pref]=input.checked;savePreferences();render();});
 $('grid-step-form').onsubmit=event=>{
  event.preventDefault();const step=$('grid-step').valueAsNumber/1000;
  if(!validGridStep(step))return;
  preferences.gridStep=step;savePreferences();render();toast('Шаг сетки — '+fmt(step*1000)+' мм');
 };
};
const surface=$('drawing-surface');
$('draw-length-form').onsubmit=event=>{
 event.preventDefault();commitDrawingLength();$('plan-svg').focus({preventScroll:true});
};
$('draw-length').addEventListener('input',()=>renderPlanView());
$('draw-length').addEventListener('keydown',event=>{
 if(event.key==='Escape'){
  event.preventDefault();event.stopPropagation();$('draw-length').value='';$('plan-svg').focus({preventScroll:true});renderPlanView();
 }
});
new ResizeObserver(()=>renderPlanView()).observe(surface);
surface.addEventListener('contextmenu',event=>{
 event.preventDefault();
 if(event.button!==2||spaceHeld)return;
 const handle=event.target.closest('[data-handle]'),element=event.target.closest('[data-element]');
 showEditorMenu(event,handle?.dataset.owner||element?.dataset.element,worldPoint(event));
});
$('elements-list').addEventListener('contextmenu',event=>{
 const id=event.target.closest('[data-element-id]')?.dataset.elementId;
 if(!id)return;
 event.preventDefault();showEditorMenu(event,id,null);
});
function pointerPosition(event){return {x:event.clientX,y:event.clientY};}
function clearMarquee(){marquee=null;$('plan-marquee').hidden=true;scene?.cancelSelection();}
surface.addEventListener('pointerdown',event=>{
 if(event.button===1||spaceHeld){
  event.preventDefault();
  pan={x:event.clientX,y:event.clientY,camera:{...camera}};
  surface.setPointerCapture(event.pointerId);surface.classList.add('panning');return;
 }
 if(event.button!==0||!event.isPrimary)return;
 const p=worldPoint(event);
 if(tool==='pile-area'){
  event.preventDefault();surface.setPointerCapture(event.pointerId);
  const start=snapped(p,event);pileArea={a:start,b:start,points:[],screen:pointerPosition(event),error:''};return;
 }
 if(tool!=='select'){choosePoint(snapped(p,event),event);return;}
 let handle=event.target.closest('[data-handle]');const ctrl=event.ctrlKey||event.metaKey;
 let element=event.target.closest('[data-element]');
 if(handle&&ctrl)element=document.elementsFromPoint(event.clientX,event.clientY).find(node=>node.hasAttribute('data-element'));
 const id=(!ctrl&&handle?.dataset.owner)||element?.dataset.element;
 const item=id?findElement(floor(),id):null;
 if(handle&&!handle.dataset.handle.startsWith('rotate')&&item?.element.a&&!item.host){const f=elementFrame(item.element),dx=p.x-f.center.x,dy=p.y-f.center.y;if(Math.abs(dx*f.u.x+dy*f.u.y)<=8*pixelUnit()&&Math.abs(dx*f.v.x+dy*f.v.y)<f.h/2)handle=null;}
 const extend=extendSelection(event);
 surface.setPointerCapture(event.pointerId);
 if((handle&&!ctrl)||id&&!extend){
  const mirror=handle?.dataset.handle==='rotate-group'&&planDirection==='bottom';
  beginElementDrag(id,mirror?{x:p.x,y:-p.y}:p,handle?.dataset.handle||(verticalMode?'vertical':planDirection!=='top'?'view-plane':null));
  if(movement)movement.mirrorRotation=mirror;
  if(movement){movement.pointerStart=pointerPosition(event);surface.classList.add('moving-element');}
 }else marquee={pointerStart:pointerPosition(event),worldStart:p,extend,id,active:false};
});
surface.addEventListener('pointermove',event=>{
 if(pan){
  const matrix=$('plan-svg').getScreenCTM();camera.x=pan.camera.x-(event.clientX-pan.x)/matrix.a;camera.y=pan.camera.y-(event.clientY-pan.y)/matrix.d;
  if((tool==='construction'&&constructionType==='infinite'&&draft.length)||[floor(),...otherFloors()].some(level=>level.construction?.some(guide=>guide.style==='infinite')))renderPlanView();
  else updateViewBox();
  return;
 }
 const p=worldPoint(event);
 if(pileArea){updatePileArea(snapped(p,event));return;}
 if(marquee){
  marquee.active ||= length(sub(pointerPosition(event),marquee.pointerStart))>=4;
  if(marquee.active)showSelectionBox($('plan-marquee'),selectionBounds(marquee.pointerStart,pointerPosition(event)),surface.getBoundingClientRect());
  return;
 }
 if(movement){
  if(movement.valid||length(sub(pointerPosition(event),movement.pointerStart||pointerPosition(event)))>=4)previewElementDrag(movement.mirrorRotation?{x:p.x,y:-p.y}:p,event.shiftKey,event.altKey);
  return;
 }
 cursorPoint=p;updateCoordinates();
 if(draft.length||tool!=='select'){hover=snapped(p,event);renderPlanView();}
});
function updateCoordinates(){
 const coordinates=$('cursor-coordinates');
 coordinates.replaceChildren();
 const cursor=viewDelta(cursorPoint.x,cursorPoint.y,planDirection);
 for(const [axis,value] of [['X',cursor.x],['Y',cursor.y],['Z',['top','bottom'].includes(planDirection)?floor().elevation:cursor.z]]){
  const span=document.createElement('span');span.textContent=axis+': '+fmt(value*1000);coordinates.append(span);
 }
}
function endPan(){pan=null;surface.classList.remove('panning');}
surface.addEventListener('pointerup',event=>{
 if(pileArea){finishPileArea(event);endPan();return;}
 if(marquee){
  const {active,worldStart,extend,id}=marquee;
  clearMarquee();
  if(active)selectMany(planDirection==='top'?selectInPlan(floor(),selectionBounds(worldStart,worldPoint(event)),sceneOptions()):selectOrthographic(floor(),planDirection,selectionBounds(worldStart,worldPoint(event))),extend);
  else if(id||!extend)select(id,extend);
 }else finishElementDrag();
 endPan();
});
surface.addEventListener('pointercancel',()=>{pileArea=null;clearMarquee();cancelElementDrag();endPan();renderPlanView();});
surface.addEventListener('lostpointercapture',()=>{if(marquee||movement||pan||pileArea){pileArea=null;clearMarquee();cancelElementDrag();endPan();renderPlanView();}});
surface.addEventListener('dblclick',()=>{if(drawingContour())finishContour();});
surface.addEventListener('wheel',event=>{event.preventDefault();zoom(Math.exp(Math.max(-100,Math.min(100,event.deltaY))*.0017),worldPoint(event));},{passive:false});
document.addEventListener('keydown',event=>{
 if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&!$('modal').open&&!event.target.closest('input,select,textarea')&&(view==='3d'||view==='split'&&$('model-container').contains(document.activeElement))&&['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ShiftLeft','ShiftRight'].includes(event.code)){
  event.preventDefault();scene?.setMovementKey(event.code,true);return;
 }
 if(!event.target.closest('input,select,textarea')&&!$('modal').open&&['PageUp','PageDown'].includes(event.code)){event.preventDefault();nudgeVertical((event.code==='PageUp'?1:-1)*(event.shiftKey?.5:.05));return;}
 if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&!$('modal').open&&!event.target.closest('input,select,textarea')&&drawingStart()&&/^[0-9.,]$/.test(event.key)){
  event.preventDefault();const input=$('draw-length');input.value=event.key==='.'||event.key===','?'0.':event.key;input.focus({preventScroll:true});renderPlanView();return;
 }
 if(event.target.closest('input,select,textarea')||$('modal').open)return;
 if(pileArea&&(event.key==='Escape'||(event.ctrlKey||event.metaKey)&&event.code==='KeyZ')){
  event.preventDefault();pileArea=null;editorFeedback={};updateToolHint();renderPlanView();return;
 }
 if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey){
  const target=event.target.closest('#plan-svg,#model-container canvas,[data-element-id]');
  if(!target)return;
  event.preventDefault();
  const {left,top,width,height}=target.getBoundingClientRect();
  showEditorMenu({target,clientX:left+width/2,clientY:top+height/2},target.dataset.elementId||singleSelection(),null);return;
 }
 const ctrl=event.ctrlKey||event.metaKey;
 const pressed=event.key.toLowerCase(),key=/^[а-яё]$/.test(pressed)&&event.code.startsWith('Key')?event.code.slice(3).toLowerCase():pressed;if(ctrl&&key==='z'&&(movement||marquee||scene?.cancelSelection())){event.preventDefault();clearMarquee();cancelElementDrag();return;}if(ctrl&&key==='z'){event.preventDefault();event.shiftKey?redo():undo();return;}if(ctrl&&key==='y'){event.preventDefault();redo();return;}if(ctrl&&key==='d'){event.preventDefault();copySelected();return;}if(ctrl&&key==='s'){event.preventDefault();save();toast(saveFailed?'Скачайте проект через «Экспорт».':'Проект сохранён на устройстве.');return;}if(ctrl)return;if(event.code==='Space'){event.preventDefault();spaceHeld=true;return;}if(key==='escape'){clearMarquee();cancelElementDrag();draft=[];setTool('select');closeMenus();return;}if(['arrowleft','arrowright','arrowup','arrowdown'].includes(key)&&selectedIds.size){event.preventDefault();const step=event.shiftKey?.5:.05;nudgeSelected(key==='arrowleft'?-step:key==='arrowright'?step:0,key==='arrowup'?-step:key==='arrowdown'?step:0);return;}if(key==='enter'&&tool==='stair'&&stairDraft.type==='angled'){event.preventDefault();finishStair();return;}if(key==='enter'&&drawingContour()){event.preventDefault();finishContour();return;}if(key==='backspace'&&tool==='stair'){event.preventDefault();draft.pop();hover=null;editorFeedback={};updateToolHint();renderPlanView();return;}if(['delete','backspace'].includes(key)){event.preventDefault();removeSelected();return;}if(key==='f'){fitPlan();scene?.reset();return;}if(key==='?'){showHelp();return;}const mapping={v:'select',w:'wall',g:'doorway',d:'door',o:'window',p:'slab',l:'measure',m:'dimension',a:'angle',r:'room'};if(mapping[key]){event.preventDefault();setTool(mapping[key]);}});
document.addEventListener('keyup',event=>{scene?.setMovementKey(event.code,false);if(event.code==='Space')spaceHeld=false;});window.addEventListener('blur',()=>{scene?.clearMovement();spaceHeld=false;pileArea=null;clearMarquee();cancelElementDrag();endPan();renderPlanView();});
window.addEventListener('storage',event=>{if([STORAGE_KEY,CATALOG_KEY].includes(event.key)&&event.newValue)toast('Проект изменён в другой вкладке. Скачайте текущую копию перед перезагрузкой.');});
if(loadWarning)toast(loadWarning);
