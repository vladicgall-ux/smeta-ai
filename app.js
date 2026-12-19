"use strict";
const $=id=>document.getElementById(id);
const fields=['project','number','company','customer','phone','date','discount','markup','notes'];
const localDate=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const emptyRow=()=>({name:'',qty:1,unit:'шт.',price:0});
const blank=()=>({project:'',number:'001',company:'',customer:'',phone:'',date:localDate(),discount:0,markup:0,notes:'',rows:[emptyRow()]});
const key='smeta-ai-v1';
let state=blank();try{const stored=JSON.parse(localStorage.getItem(key));if(stored&&Array.isArray(stored.rows)&&stored.rows.every(r=>r&&typeof r==='object'))state={...state,...stored,rows:stored.rows.slice(0,200)}}catch(e){}
const num=(v,max=1e9)=>{const n=Number(String(v).trim().replace(/\s/g,'').replace(',','.'));return Number.isFinite(n)?Math.min(max,Math.max(0,n)):0};
const kop=v=>Math.round((v+Number.EPSILON)*100);
const fmtK=k=>(Math.round(k)/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
function calculate(s){const line=s.rows.map(r=>kop(num(r.qty,1e6)*num(r.price)));const subtotal=line.reduce((a,b)=>a+b,0);const markup=Math.round(subtotal*num(s.markup,100)/100);const discount=Math.round((subtotal+markup)*num(s.discount,100)/100);return {line,subtotal,markup,discount,total:subtotal+markup-discount}}
function save(){try{localStorage.setItem(key,JSON.stringify(state));$('saveStatus').textContent='✓ Черновик сохранён на устройстве.'}catch(e){$('saveStatus').textContent='Хранение недоступно. Сохраните PDF или CSV.'}}
function paper(s,c){const rows=s.rows.filter(r=>r.name.trim()||num(r.price)>0);return `<article class="paperDoc"><div class="paperMeta">КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ\n • № ${esc(s.number||'—')} · ${esc(s.date||'')}</div><h2>${esc(s.project||'Название проекта')}</h2><p class="paperMeta">Исполнитель: ${esc(s.company||'—')}<br>Заказчик: ${esc(s.customer||'—')}<br>${s.phone?'Контакт: '+esc(s.phone):''}</p><table><thead><tr><th>Наименование</th><th>Кол-во</th><th>Цена</th><th>Сумма</th></tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td>${esc(r.name||'Позиция')}</td><td>${esc(num(r.qty,1e6))} ${esc(r.unit)}</td><td>${fmtK(kop(num(r.price)))}</td><td>${fmtK(kop(num(r.qty,1e6)*num(r.price)))}</td></tr>`).join(''):'<tr><td colspan="4">Добавьте позиции в смету</td></tr>'}</tbody></table><div class="sumRow"><span>Промежуточный итог</span><b>${fmtK(c.subtotal)}</b></div>${c.markup?`<div class="sumRow"><span>Надбавка</span><b>${fmtK(c.markup)}</b></div>`:''}${c.discount?`<div class="sumRow"><span>Скидка</span><b>−${fmtK(c.discount)}</b></div>`:''}<div class="paperTotal"><span>Итого</span><b>${fmtK(c.total)}</b></div><div class="notes">${esc(s.notes||'Смета для согласования стоимости работ.')}</div></article>`}
function refresh(){const c=calculate(state);$('total').textContent=fmtK(c.total);$('subtotal').textContent=fmtK(c.subtotal);$('markupSum').textContent=fmtK(c.markup);$('discountSum').textContent='−'+fmtK(c.discount);$('rowCount').textContent=state.rows.length+' позиций';document.querySelectorAll('.amount').forEach((el,i)=>el.textContent=fmtK(c.line[i]));const html=paper(state,c);$('preview').innerHTML=html;$('printdoc').innerHTML=html;save()}
function rowRender(){const wrap=$('rows');wrap.replaceChildren();state.rows.forEach((r,i)=>{const el=document.createElement('div');el.className='line';const specs=[['name','Наименование','text'],['qty','Кол-во','number'],['unit','Ед.','text'],['price','Цена, ₽','number']];for(const [field,title,type] of specs){const label=document.createElement('label'),span=document.createElement('span'),input=document.createElement('input');span.textContent=title;label.append(span);input.type=type;input.setAttribute('aria-label',title+' позиции '+(i+1));input.value=r[field]??'';if(field==='name')input.placeholder='Название';if(type==='number'){input.min=0;input.step='any';input.max=field==='qty'?1e6:1e9;input.inputMode='decimal'}input.addEventListener('input',()=>{r[field]=type==='number'?num(input.value,field==='qty'?1e6:1e9):input.value;refresh()});label.append(input);el.append(label)}const a=document.createElement('span');a.className='amount';el.append(a);const del=document.createElement('button');del.type='button';del.className='remove';del.setAttribute('aria-label','Удалить позицию '+(i+1));del.textContent='×';del.onclick=()=>{state.rows.splice(i,1);rowRender()};el.append(del);wrap.append(el)});refresh()}
function loadFields(){fields.forEach(f=>$(f).value=state[f]??'');rowRender()}
fields.forEach(f=>$(f).addEventListener('input',()=>{state[f]=f==='markup'||f==='discount'?num($(f).value,100):$(f).value;refresh()}));
function pushRows(rows){if(state.rows.length===1&&!state.rows[0].name&&!num(state.rows[0].price))state.rows=[];state.rows.push(...rows.slice(0,Math.max(0,200-state.rows.length)));rowRender()}
$('add').onclick=()=>{if(state.rows.length<200){state.rows.push(emptyRow());rowRender();$('rows').lastElementChild?.querySelector('input')?.focus()}};
$('template').onclick=()=>pushRows([{name:'Подготовка поверхности',qty:20,unit:'м²',price:300}]);
function sample(){if(state.rows.some(r=>r.name)&&!confirm('Заменить текущий черновик примером?'))return;state={...blank(),project:'Ремонт квартиры (пример)',company:'Мастерская — пример',customer:'Заказчик — пример',notes:'Пример сметы. Расценки условные. Срок и условия оплаты по согласованию.',rows:[{name:'Подготовка стен',qty:60,unit:'м²',price:300},{name:'Покраска стен',qty:60,unit:'м²',price:400},{name:'Материалы',qty:1,unit:'компл.',price:12500}]};loadFields();$('editor').scrollIntoView()}
$('sample').onclick=sample;$('sampleHero').onclick=sample;
$('new').onclick=()=>{if(confirm('Очистить текущий черновик? Сохраните PDF перед очисткой, если он нужен.')){state=blank();loadFields()}};
function parseLine(raw){const parts=raw.trim().split(';').map(x=>x.trim());if(parts.length===4&&parts[0]&&parts[2]&&/^[0-9]+(?:[.,][0-9]+)?$/.test(parts[1].replace(/\s/g,''))&&/^[0-9]+(?:[.,][0-9]+)?$/.test(parts[3].replace(/\s/g,'')))return {name:parts[0],qty:num(parts[1],1e6),unit:parts[2],price:num(parts[3])};const m=raw.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(м²|м2|квадратов|квадратных метров|метров|м|шт\.?|штук)\s+(?:по\s+)?(\d+(?:[.,]\d+)?)\s*(?:рублей|рубля|руб|₽)?\.?$/i);return m?{name:m[1],qty:num(m[2],1e6),unit:m[3]==='м2'?'м²':m[3],price:num(m[4])}:null}
function parseDictatedBlock(raw){
  const normalized=raw.trim().replace(/(^|[^\d.,])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?!\d)/g,(_,prefix,n)=>prefix+n.replace(/[ \u00a0\u202f]/g,''));
  // Keep structured rows intact and split clear sentence boundaries without touching decimals.
  const chunks=normalized.includes(';')?[normalized]:normalized.split(/[.!?]+\s+(?=[А-ЯЁA-Z])/u);
  const rows=chunks.map(x=>{
    const row=parseLine(x.trim());
    if(!row||(!normalized.includes(';')&&/\d\s*(?:м²|м2|м³|м3|квадрат[а-яё ]*|метр[а-яё]*|м|шт\.?|штук[аи]?|кг|л)\s*[,:\-]?\s+(?:(?:по|за)\s+)?\d/iu.test(row.name)))return null;
    return row;
  });
  // If a line contains multiple jobs and one is unclear, keep the whole line for correction.
  return rows.every(Boolean)?rows:null;
}
$('parse').onclick=()=>{
  const input=$('dictation'), good=[], bad=[];
  const capacity=200-(state.rows.length===1&&!state.rows[0].name&&!num(state.rows[0].price)?0:state.rows.length);
  for(const raw of input.value.split(/\n+/).map(x=>x.trim()).filter(Boolean)){
    const rows=parseDictatedBlock(raw);
    if(rows&&rows.length<=capacity-good.length)good.push(...rows);else bad.push(raw);
  }
  if(good.length)pushRows(good);
  input.value=bad.join('\n');
  $('voiceHint').textContent=(good.length?'Добавлено: '+good.length+'. ':'')+(bad.length?'Не добавлены строки: '+bad.length+'. Уточните количество и цену; вводите по одной работе на строку. Лимит сметы: 200 позиций.':good.length?'Проверьте цены и количество.':'Введите работы и цены.');
};
$('voice').onclick=()=>{const R=window.SpeechRecognition||window.webkitSpeechRecognition;if(!R){$('voiceHint').textContent='Распознавание недоступно в браузере. На iPhone используйте микрофон на клавиатуре.';$('dictation').focus();return}if(!confirm('Разрешить браузеру распознать речь? Аудио может передаваться сервису распознавания браузера.'))return;try{const r=new R();r.lang='ru-RU';r.interimResults=false;r.onresult=e=>{$('dictation').value+=($('dictation').value?'\n':'')+e.results[0][0].transcript;$('voiceHint').textContent='Текст готов. Проверьте числа, укажите цену, нажмите «Добавить из текста».'};r.onerror=()=>{$('voiceHint').textContent='Микрофон недоступен. Используйте диктовку клавиатуры или ручной ввод.'};r.start();$('voiceHint').textContent='Говорите: «Покраска стен 20 м² по 450 рублей».'}catch(e){$('voiceHint').textContent='Распознавание не запустилось. Используйте диктовку клавиатуры.'}};
$('pdf').onclick=()=>{if(!state.rows.some(r=>r.name.trim()&&num(r.qty)>0)){$('saveStatus').textContent='Добавьте хотя бы одну работу перед экспортом.';return}refresh();window.print()};
function csvCell(v){let text=String(v??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"'}
$('csv').onclick=()=>{const c=calculate(state);const lines=[['Наименование','Количество','Единица','Цена, руб.','Сумма, руб.'],...state.rows.map((r,i)=>[r.name,num(r.qty),r.unit,num(r.price),c.line[i]/100]),['Надбавка','','','',c.markup/100],['Скидка','','','',c.discount/100],['Итого','','','',c.total/100]];const data='\ufeff'+lines.map(l=>l.map(csvCell).join(';')).join('\r\n');const blob=new Blob([data],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='smeta.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
loadFields();
