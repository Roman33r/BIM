import {clone,isFoundationFloor,uid,validateProject} from './model.js';
import {bearingWallFoundationLayout,foundationClearances,foundationLayout,FOUNDATION_STANDARD} from './foundation-layout.js';
import {planBounds,renderPlan} from './plan.js';
import {isRoundStructure,STRUCTURE_TYPES} from './structures.js';

const steps=['Контур','Отметки','Размеры','Проверка'];
const drafts=new Map();
const mm=value=>(value*1000).toLocaleString('ru-RU',{maximumFractionDigits:1})+' мм';
const field=(name,label,{value='',step='any',min='',max=''}={})=>`<div><label for="foundation-${name}">${label}</label><input id="foundation-${name}" name="${name}" type="number" step="${step}" min="${min}" max="${max}" value="${value}" required></div>`;
const fields=(title,body,group='always')=>`<fieldset class="foundation-fields" data-foundation-group="${group}"><legend>${title}</legend>${body}</fieldset>`;
const page=(index,hint,body)=>`<section class="foundation-step" data-foundation-step="${index}" hidden><h3 tabindex="-1">${steps[index]}</h3><p>${hint}</p>${body}</section>`;

function wizardMarkup(storeys,bearingCount,selectedCount){
 return `<form id="auto-foundation-form" class="floor-form" novalidate>
  <div class="foundation-meta"><span id="foundation-floor"></span><a href="${FOUNDATION_STANDARD.url}" target="_blank" rel="noopener noreferrer">${FOUNDATION_STANDARD.label}</a></div>
  <ol class="foundation-steps" aria-label="Шаги мастера">${steps.map((label,i)=>`<li><button type="button" data-foundation-jump="${i}"><span aria-hidden="true">${i+1}</span>${label}</button></li>`).join('')}</ol>
  <div class="foundation-scroll">
   ${page(0,'Выберите тип фундамента и оси, по которым пройдёт обвязка.',`
    ${fields('Размещение',`
     <div><label for="foundation-type">Тип фундамента</label><select id="foundation-type" name="type"><option value="screwPile">Винтовые сваи с оголовками</option><option value="pile">Бетонные сваи</option><option value="strip">Ленточный</option></select></div>
     <div><label for="foundation-source">Оси обвязки</label><select id="foundation-source" name="source"><option value="rectangle">Прямоугольник (только периметр)</option><option value="bearing" ${bearingCount?'':'disabled'}>Несущие стены (${bearingCount})</option><option value="selected" ${selectedCount?'':'disabled'}>Выделенные стены (${selectedCount})</option></select></div>`)}
    ${fields('Габариты по осям',field('width','Ширина по X, мм',{min:50,max:100000})+field('depth','Длина по Y, мм',{min:50,max:100000})+`
     <details class="foundation-origin"><summary>Координаты начала X и Y</summary><div>${field('x','Начало X, мм',{value:0})}${field('y','Начало Y, мм',{value:0})}</div></details>`,'rectangle')}
    ${fields('Проект',`<div><label for="foundation-reference">Расчёт или рабочий проект</label><input id="foundation-reference" name="reference" type="text" maxlength="160" placeholder="Номер или название" required></div>
     ${field('storeys','Количество этажей',{value:storeys,step:1,min:1,max:3})}
     <label class="foundation-check"><input name="inScope" type="checkbox" required> Отдельно стоящий одноквартирный дом с деревянным каркасом. Оси взяты с первого этажа здания.</label>`)}
   `)}
   ${page(1,'Все отметки задаются в миллиметрах относительно уровня первого этажа.',`
    ${fields('Уровни',field('grade','Наивысшая отметка земли, мм')+field('bearingTop','Поверхность опирания обвязки, мм')+`<div><label for="foundation-facade">Наружная отделка</label><select id="foundation-facade" name="facade" required><option value="">Выберите по проекту</option><option value="wood">Деревянная обшивка / штукатурка по деревянной обрешётке</option><option value="other">Другая отделка</option></select></div>`)}
    ${fields('Низ стен',field('wallBottom','Низ каркасных стен, мм'),'rectangle')}
    <p id="foundation-wall-level" hidden></p>
    ${fields('Низ отделки',field('finishBottom','Низ обшивки или штукатурки, мм'),'wood')}
    <p id="foundation-clearance" class="foundation-result" role="status" tabindex="-1" hidden></p>
   `)}
   ${page(2,'Введите размеры из рабочего проекта.',`
    ${fields('Обвязка из трёх досок',field('rimWidth','Общая ширина обвязки, мм')+field('rimHeight','Высота обвязки, мм'))}
    ${fields('Ленточный фундамент',field('stripHeight','Высота ленты, мм')+field('stripWidth','Ширина ленты, мм'),'strip')}
    ${fields('Сваи',field('pileLength','Длина сваи, мм')+field('diameter','Диаметр ствола, мм')+field('minSpacing','Мин. расстояние между осями свай, мм')+field('maxSpacing','Макс. шаг по оси, мм'),'piles')}
    ${fields('Лопасть и оголовок',field('bladeDiameter','Диаметр лопасти, мм')+field('capWidth','Ширина оголовка, мм')+field('bladeThickness','Толщина лопасти, мм')+field('capDepth','Длина оголовка, мм')+field('bladePitch','Шаг витка лопасти, мм')+field('capHeight','Толщина оголовка, мм'),'screwPile')}
    <label class="foundation-check"><input name="timber" type="checkbox" required> В проекте предусмотрены сухие хвойные пиломатериалы, защита от увлажнения и антисептирование.</label>
   `)}
   ${page(3,'Проверьте расположение и количество деталей перед созданием.',`
    <p id="foundation-result" class="foundation-result" role="status"></p>
    <div id="foundation-preview" hidden>
     <img alt="План предварительной схемы фундамента и обвязки">
     <dl id="foundation-counts" class="foundation-counts"></dl>
    </div>
    <p class="property-note">Несущую способность, осадки, сечения, стыки, армирование и крепёж подтверждают отдельным расчётом.</p>
   `)}
  </div>
  <div class="modal-actions foundation-actions">
   <button class="button" type="button" id="foundation-back" hidden>Назад</button>
   <span id="foundation-step-count"></span>
   <button class="button primary" type="submit" id="foundation-next">Далее</button>
   <button class="button primary" type="submit" id="foundation-apply" hidden>Создать в модели</button>
  </div>
 </form>`;
}

function previewImage(level,elements,dark){
 const floor={id:level.id,name:level.name,elevation:level.elevation,height:level.height,
  walls:[],rooms:[],slabs:[],dimensions:[],furniture:[],construction:[],structures:elements};
 const bounds=planBounds(floor);
 const {content}=renderPlan(floor,{bounds,dark,grid:false,labels:false,dimensions:false,materialImages:{}});
 const dots=elements.filter(isRoundStructure).map(({x,y})=>`<circle cx="${x}" cy="${y}" r="${Math.max(bounds.w,bounds.h)*.006}" fill="${dark?'#9ebcff':'#215ac6'}"/>`).join('');
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}">${content}${dots}</svg>`;
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}

export function openBearingFoundationWizard({dialog,show,project,level,target,dark,onCreate}){
 const length=(name,label,value)=>field(name,label,{value:Math.round(value*1000),min:1});
 const {screwPile,pile,pileCap,rim,beam}=STRUCTURE_TYPES;
 const blade=screwPile.sizes,cap=pileCap.sizes,binding=rim.sizes;
 show(`<form id="bearing-foundation-form" class="floor-form">
  <p id="bearing-location"></p>
  <div class="foundation-scroll">
   ${fields('Сваи',`
    <div><label for="bearing-type">Тип свай</label><select id="bearing-type" name="type"><option value="screwPile">Винтовые</option><option value="pile">Бетонные</option></select></div>
    ${length('maxSpacing','Максимальный шаг, мм',1.5)}
    ${length('foundationHeight','Длина сваи, мм',blade.height)}
    ${length('diameter','Диаметр ствола, мм',blade.diameter)}
   `)}
   ${fields('Лопасть',length('bladeDiameter','Диаметр, мм',blade.bladeDiameter)+length('bladeThickness','Толщина, мм',blade.bladeThickness)+length('bladePitch','Шаг витка, мм',blade.bladePitch),'blade')}
   <label class="foundation-check"><input name="withCaps" type="checkbox" checked> Установить оголовки</label>
   ${fields('Оголовки',`
    ${length('capWidth','Ширина, мм',cap.w)}
    ${length('capDepth','Длина, мм',cap.d)}
    ${length('capHeight','Толщина, мм',cap.height)}
    <div><label for="bearing-holes">Количество отверстий</label><select id="bearing-holes" name="holeCount">${[0,2,4,8].map(n=>`<option value="${n}" ${n===cap.holeCount?'selected':''}>${n}</option>`).join('')}</select></div>
    ${length('holeDiameter','Диаметр отверстия, мм',cap.holeDiameter)}
    ${length('holeInset','От края до центра, мм',cap.holeInset)}
   `,'caps')}
   ${fields('Обвязка',`
    <div><label for="bearing-member">Тип</label><select id="bearing-member" name="member"><option value="rim">Три доски</option><option value="beam">Цельная балка</option></select></div>
    ${length('rimWidth','Общая ширина, мм',binding.thickness)}
    ${length('rimHeight','Высота, мм',binding.height)}
   `)}
   <p id="foundation-result" class="foundation-result" role="status" hidden></p>
   <div id="foundation-preview" hidden><img alt="План раскладки свай и обвязки"><dl class="foundation-counts"></dl></div>
  </div>
  <div class="modal-actions foundation-actions">
   <button class="button" type="submit">Показать схему</button>
   <button class="button primary" type="submit" id="bearing-apply" disabled>Создать в модели</button>
  </div>
 </form>`);
 dialog.classList.add('foundation-dialog');
 dialog.querySelector('#bearing-location').textContent=`Несущие стены — ${level.name} (${level.walls.filter(w=>w.loadBearing).length}). Размещение — ${target.name}. Верх обвязки совпадёт с низом стен.`;
 const form=dialog.querySelector('form'),input=name=>form.elements.namedItem(name);
 const result=form.querySelector('#foundation-result'),preview=form.querySelector('#foundation-preview'),apply=form.querySelector('#bearing-apply');
 const lengths=['maxSpacing','foundationHeight','diameter','bladeDiameter','bladeThickness','bladePitch','capWidth','capDepth','capHeight','holeDiameter','holeInset','rimWidth','rimHeight'];
 const defaults=(name,value)=>{const control=input(name);if(control.value===control.defaultValue){control.defaultValue=Math.round(value*1000);control.value=control.defaultValue;}};
 function update(){
  const screw=input('type').value==='screwPile',caps=input('withCaps').checked,holes=caps&&Number(input('holeCount').value)>0;
  for(const [name,shown] of [['blade',screw],['caps',caps]]){
   const group=form.querySelector(`[data-foundation-group="${name}"]`);group.hidden=group.disabled=!shown;
  }
  for(const name of ['holeDiameter','holeInset']){input(name).disabled=!holes;input(name).parentElement.hidden=!holes;}
  prepared=null;apply.disabled=true;result.hidden=preview.hidden=true;
 }
 let prepared=null;
 form.oninput=update;
 form.onchange=event=>{
  if(event.target===input('type')){
   const sizes=STRUCTURE_TYPES[input('type').value].sizes;
   defaults('diameter',sizes.diameter);defaults('foundationHeight',sizes.height);
  }
  if(event.target===input('member')){
   const sizes=input('member').value==='rim'?binding:beam.sizes;
   defaults('rimWidth',sizes.thickness);defaults('rimHeight',sizes.height);
  }
  update();
 };
 form.onsubmit=event=>{
  event.preventDefault();
  if(event.submitter===apply){if(prepared)onCreate(prepared);return;}
  result.hidden=false;
  try{
   const settings=Object.fromEntries(lengths.map(name=>[name,input(name).valueAsNumber/1000]));
   Object.assign(settings,{type:input('type').value,member:input('member').value,withCaps:input('withCaps').checked,holeCount:Number(input('holeCount').value)});
   const layout=bearingWallFoundationLayout(level,settings,()=>uid('АФ'),target);
   const candidate=clone(project);
   candidate.floors.find(f=>f.id===target.id).structures.push(...clone(layout.elements));
   validateProject(candidate);
   preview.querySelector('img').src=previewImage(target,layout.elements,dark);
   const counts=[['Сваи',layout.piles],['Оголовки',layout.caps],['Участки обвязки',layout.beams],['Наибольший шаг',mm(layout.maxSpan)]];
   preview.querySelector('dl').innerHTML=counts.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
   result.textContent='Схема готова. Проверьте раскладку перед созданием.';
   result.dataset.state='ok';preview.hidden=false;prepared=layout.elements;apply.disabled=false;
   result.scrollIntoView({block:'nearest'});
  }catch(error){
   result.textContent=error.message;result.dataset.state='error';preview.hidden=true;prepared=null;apply.disabled=true;
   result.scrollIntoView({block:'nearest'});
  }
 };
 update();
}

export function openFoundationWizard({dialog,show,project,level,target,wallIds,dark,onCreate}){
 const selectedWalls=level.walls.filter(wall=>wallIds.includes(wall.id));
 const bearingWalls=level.walls.filter(wall=>wall.loadBearing);
 const key=JSON.stringify([project.id,level.id]);
 const storeys=project.floors.filter(floor=>!isFoundationFloor(floor)).length;
 show(wizardMarkup(Math.max(1,storeys),bearingWalls.length,selectedWalls.length));
 dialog.classList.add('foundation-dialog');
 const get=id=>dialog.querySelector('#foundation-'+id);
 get('floor').textContent=`Оси и отметки — ${level.name} · Размещение — ${target.name}`;
 const form=dialog.querySelector('form'),inputs=form.elements;
 const panels=[...form.querySelectorAll('[data-foundation-step]')],jumps=[...form.querySelectorAll('[data-foundation-jump]')];
 const back=get('back'),next=get('next'),apply=get('apply'),scroll=form.querySelector('.foundation-scroll');
 const controls=[...form.querySelectorAll('input[name],select[name]')];
 const meter=name=>inputs.namedItem(name).valueAsNumber/1000;
 const restored=drafts.get(key);
 let step=0,prepared=null,clearanceOK=true;
 inputs.source.value=selectedWalls.length>1?'selected':bearingWalls.length?'bearing':selectedWalls.length?'selected':'rectangle';
 for(const control of controls){
  const saved=restored?.[control.name];
  if(saved===undefined)continue;
  if(control.tagName==='SELECT'&&![...control.options].some(option=>option.value===saved&&!option.disabled))continue;
  if(control.type==='checkbox')control.checked=saved;
  else control.value=saved;
 }
 const saveDraft=()=>drafts.set(key,Object.fromEntries(controls.map(control=>[control.name,control.type==='checkbox'?control.checked:control.value])));
 const wallLevel=()=>inputs.source.value==='rectangle'?meter('wallBottom')
  :Math.min(...(inputs.source.value==='bearing'?bearingWalls:selectedWalls).map(wall=>wall.baseElevation??0));
 function updateFields(){
  const {type,source,facade}=inputs;
  const groups=new Set(['always',type.value,source.value,facade.value]);
  if(type.value!=='strip')groups.add('piles');
  for(const fieldset of form.querySelectorAll('[data-foundation-group]')){
   fieldset.hidden=fieldset.disabled=!groups.has(fieldset.dataset.foundationGroup);
  }
  const wall=wallLevel(),grade=meter('grade'),finish=facade.value==='wood'?meter('finishBottom'):null;
  const wallInfo=get('wall-level'),status=get('clearance');
  wallInfo.hidden=source.value==='rectangle';
  wallInfo.textContent=`Нижняя отметка стен по модели — ${mm(wall)}.`;
  clearanceOK=true;
  status.hidden=!Number.isFinite(wall)||!Number.isFinite(grade)||finish!==null&&!Number.isFinite(finish);
  if(status.hidden)return;
  try{
   const {wallClearance,finishClearance}=foundationClearances(wall,grade,finish);
   status.textContent=`Низ стен над землёй — ${mm(wallClearance)}${finishClearance===null?'':`, низ отделки — ${mm(finishClearance)}`}. П. 11.2.3.`;
   status.dataset.state='ok';
  }catch(error){
   clearanceOK=false;status.textContent=error.message;status.dataset.state='error';
  }
 }
 function checkLayout(){
  const result=get('result'),preview=get('preview');
  try{
   const lengths=Object.fromEntries(['grade','bearingTop','rimWidth','rimHeight','wallBottom','finishBottom','stripWidth','diameter','minSpacing','maxSpacing','bladeDiameter','bladeThickness','bladePitch','capWidth','capDepth','capHeight'].map(name=>[name,meter(name)]));
   const settings={...lengths,wallIds,type:inputs.type.value,source:inputs.source.value,facade:inputs.facade.value,
    foundationHeight:meter(inputs.type.value==='strip'?'stripHeight':'pileLength'),reference:inputs.reference.value,
    storeys:inputs.storeys.valueAsNumber,inScope:inputs.inScope.checked,timber:inputs.timber.checked,
    rectangle:{x:meter('x'),y:meter('y'),width:meter('width'),depth:meter('depth')}};
   const layout=foundationLayout(level,settings,()=>uid('АФ'),target);
   const candidate=clone(project);
   candidate.floors.find(f=>f.id===target.id).structures.push(...clone(layout.elements));
   validateProject(candidate);
   preview.querySelector('img').src=previewImage(target,layout.elements,dark);
   const counts=layout.strips?[['Участки ленты',layout.strips]]:[['Сваи',layout.piles],['Наибольший шаг',mm(layout.maxSpan)]];
   if(layout.caps)counts.push(['Оголовки',layout.caps]);
   counts.push(['Участки обвязки',layout.beams]);
   get('counts').innerHTML=counts.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
   result.textContent=`П. 11.2.3. Низ стен над землёй — ${mm(layout.wallClearance)}${layout.finishClearance===null?'':`, низ отделки — ${mm(layout.finishClearance)}`}.`;
   result.dataset.state='ok';preview.hidden=false;prepared=layout.elements;
  }catch(error){
   result.dataset.state='error';result.textContent=error.message;preview.hidden=true;prepared=null;
  }
  apply.disabled=!prepared;
 }
 function showStep(index){
  step=index;
  panels.forEach((panel,i)=>{panel.hidden=i!==step;});
  jumps.forEach((button,i)=>{
   button.disabled=i>=step;
   if(i===step)button.setAttribute('aria-current','step');
   else button.removeAttribute('aria-current');
  });
  back.hidden=step===0;
  next.hidden=step===3;
  apply.hidden=step!==3;
  next.textContent=step===2?'Проверить схему':'Далее';
  get('step-count').textContent=`Шаг ${step+1} из ${steps.length}`;
  scroll.scrollTop=0;
  if(step===3)checkLayout();
  panels[step].querySelector('h3').focus({preventScroll:true});
 }
 form.oninput=form.onchange=()=>{updateFields();saveDraft();};
 back.onclick=()=>showStep(step-1);
 jumps.forEach((button,i)=>{button.onclick=()=>showStep(i);});
 form.onsubmit=event=>{
  event.preventDefault();
  if(step===3){
   if(event.submitter===apply&&prepared&&onCreate(prepared))drafts.delete(key);
   return;
  }
  const invalid=controls.find(control=>panels[step].contains(control)&&!control.checkValidity());
  if(invalid){
   const details=invalid.closest('details');
   if(details)details.open=true;
   invalid.reportValidity();return;
  }
  if(step===1&&!clearanceOK){get('clearance').focus();return;}
  saveDraft();showStep(step+1);
 };
 updateFields();showStep(0);
}
