'use strict';
// V2.0.56: product demand is computed from actual (non-D) sales grouped by stable
// product ID, not names. Status history is read-only and authorization is server-side.
const ProductDemandReport=(()=>{
 const headers=['מוצר','קטגוריה','מחיר נוכחי ₪','סטטוס נוכחי','לא פעיל מתאריך','יחידות שנמכרו','יחידות זיכוי','כמות נטו','סכום נטו ₪','מכירה אחרונה (הכל)','ימי פעילות לפריט','יחידות ליום','ביקוש','בסיס האומדן'];
 const n=x=>Number.isFinite(Number(x))?Number(x):0;
 const round=x=>Math.round((x+Number.EPSILON)*100)/100;
 const date=x=>x?String(x).split('-').reverse().join('/'):'—';
 const byId=list=>{const map=new Map();for(const r of list){const id=r.product_id;if(!map.has(id))map.set(id,[]);map.get(id).push(r);}return map;};
 const category=p=>p.is_special?'ספיישל':p.category;
 function calculate(snapshot,opts={}){
  const days=[...new Set(snapshot.open_days||[])].sort(),events=byId(snapshot.events||[]),daily=byId(snapshot.daily||[]);
  const result=(snapshot.products||[]).map(p=>{
   const history=events.get(p.id)||[],sales=daily.get(p.id)||[],created=p.created_date;
   // A newly imported inactive item does not establish its historic deactivation date.
   const initial=history.find(e=>e.action==='created');
   const flips=history.filter(e=>e.action==='activated'||e.action==='deactivated');
   let active=initial?initial.active===true:(flips.length?flips[0].old_active===true:p.active===true);
   const initialActive=active,intervals=[];
   let start=active?created:null;
   for(const e of flips){
    if(e.active===true&&!active){start=e.day;active=true;}
    else if(e.active===false&&active){if(start)intervals.push([start,e.day]);start=null;active=false;}
   }
   if(active&&start)intervals.push([start,null]);
   const lastFlip=flips.at(-1);
   const inactiveSince=p.active?'—':lastFlip?.action==='deactivated'?date(lastFlip.day):'לא ידוע';
   const documented=new Set(days.filter(day=>intervals.some(([a,b])=>day>=a&&(!b||day<=b))));
   const estimated=new Set();
   // Historical desktop sales may predate the catalog import. There is no
   // trustworthy pre-import state history. Use the observed span as an explicitly
   // labelled estimate, without treating inactivity after the last sale as zero demand.
   if(p.first_sale&&created&&p.first_sale<created){
    const end=initialActive?created:p.last_sale_before_creation;
    if(end)for(const day of days)if(day>=p.first_sale&&day<=end&&day<created)estimated.add(day);
   }
   // A confirmed sale proves the product was offered that day, even if an audit
   // event is missing. Mark the denominator as estimated in such a case.
   for(const row of sales)if(n(row.sold)>0&&!documented.has(row.day))estimated.add(row.day);
   const availableDays=new Set([...documented,...estimated]).size;
   const sold=sales.reduce((s,r)=>s+n(r.sold),0),refunded=sales.reduce((s,r)=>s+n(r.refunded),0);
   const net=round(sales.reduce((s,r)=>s+n(r.net_amount),0));
   const rate=availableDays?sold/availableDays:null;
   return {id:p.id,name:p.name,category:category(p),price:n(p.price),active:p.active===true,inactiveSince,
    sold,refunded,netQty:sold-refunded,net,lastSale:date(p.last_sale),availableDays,rate,
    estimated:estimated.size>0,quality:!availableDays?'אין ימי פעילות ידועים':estimated.size?'משוער · היסטוריה חלקית':'מתועד'};
  });
  // The reference mean includes all measurable products in the category, independent
  // of the current UI status/category filters. A zero-sale available product is real zero demand.
  const means=new Map();
  for(const r of result)if(r.rate!==null){const m=means.get(r.category)||{sum:0,count:0};m.sum+=r.rate;m.count++;means.set(r.category,m);}
  for(const r of result){
   const m=means.get(r.category),mean=m?m.sum/m.count:0;
   r.demand=r.rate===null?'לא ניתן למדוד':r.rate===0?'ללא ביקוש':r.rate>=mean*1.25?'גבוה':r.rate<mean*0.75?'נמוך':'בינוני';
  }
  const filtered=result.filter(r=>(!opts.category||r.category===opts.category)&&(!opts.status||(opts.status==='active'?r.active:!r.active)));
  const byName=(a,b)=>a.name.localeCompare(b.name,'he');
  if(opts.sort==='name')filtered.sort(byName);
  else if(opts.sort==='quantity')filtered.sort((a,b)=>b.sold-a.sold||byName(a,b));
  else if(opts.sort==='low')filtered.sort((a,b)=>(a.rate??Infinity)-(b.rate??Infinity)||byName(a,b));
  else filtered.sort((a,b)=>(b.rate??-1)-(a.rate??-1)||byName(a,b));
  return {title:'דוח מוצרים וביקושים',headers,rows:filtered.map(r=>[r.name,r.category,r.price,r.active?'פעיל':'לא פעיל',r.inactiveSince,r.sold,r.refunded,r.netQty,r.net,r.lastSale,r.availableDays,r.rate===null?'—':round(r.rate),r.demand,r.quality]),records:filtered,openDays:days.length,categories:[...new Set(result.map(r=>r.category))].sort((a,b)=>a.localeCompare(b,'he'))};
 }
 let serial=0,currentSnapshot=null,visible=false;
 const $=id=>document.getElementById(id);
 const filterIds=['demandCategory','demandStatus','demandSort'];
 function selected(){return typeof canViewFullReports==='function'&&canViewFullReports()&&$('reportType').value==='productDemand';}
 function toggle(on){
  visible=on;
  for(const id of ['demandCategoryLabel','demandStatusLabel','demandSortLabel','productDemandNote'])$(id).classList.toggle('hidden',!on);
  $('reportCustomer').closest('label').classList.toggle('hidden',on);
  $('reportTable').classList.toggle('product-demand-table',on);
 }
 function enableExports(enabled){for(const id of ['exportExcelBtn','exportCsvBtn','printBtn',...filterIds])$(id).disabled=!enabled;}
 function leave(){
  serial++;currentSnapshot=null;
  if(!visible)return;
  toggle(false);enableExports(canViewFullReports());$('productDemandNote').textContent='';
 }
 function notice(text){$('productDemandNote').textContent=text;}
 function blank(text){
  $('reportHead').replaceChildren();$('reportBody').replaceChildren();$('reportSummary').replaceChildren();
  const tr=document.createElement('tr'),td=document.createElement('td');td.textContent=text;td.className='empty';tr.append(td);$('reportBody').append(tr);
  state.currentReport=null;
 }
 function filters(){return {category:$('demandCategory').value,status:$('demandStatus').value,sort:$('demandSort').value};}
 function syncCategories(categories){
  const field=$('demandCategory'),old=field.value;field.replaceChildren();
  for(const value of ['',...categories]){const opt=document.createElement('option');opt.value=value;opt.textContent=value||'כל הקטגוריות';field.append(opt);}
  field.value=categories.includes(old)?old:'';
 }
 function paint(snapshot){
  if(!selected())return null;
  const r=calculate(snapshot,filters());state.currentReport=r;
  const head=$('reportHead'),body=$('reportBody');head.replaceChildren();body.replaceChildren();
  const tr=document.createElement('tr');
  for(const h of r.headers){const th=document.createElement('th');th.textContent=h;tr.append(th);}head.append(tr);
  const colors={'גבוה':'high','בינוני':'medium','נמוך':'low','ללא ביקוש':'low','לא ניתן למדוד':'unknown'};
  for(const row of r.rows){
   const line=document.createElement('tr');
   row.forEach((value,i)=>{const td=document.createElement('td');td.textContent=typeof value==='number'?value.toLocaleString('he-IL',{maximumFractionDigits:2}):value;
    if(i===3)td.className=value==='פעיל'?'demand-high':'demand-low';
    if(i===12)td.className='demand-'+colors[value];line.append(td);});
   body.append(line);
  }
  if(!r.rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=headers.length;td.className='empty';td.textContent='לא נמצאו מוצרים לפי הסינון';tr.append(td);body.append(tr);}
  const cards=[['מוצרים',r.records.length],['פעילים',r.records.filter(x=>x.active).length],['לא פעילים',r.records.filter(x=>!x.active).length],['ימי פעילות בפאב',r.openDays],['יחידות שנמכרו',r.records.reduce((s,x)=>s+x.sold,0)]];
  const summary=$('reportSummary');summary.replaceChildren();
  for(const [label,value] of cards){const card=document.createElement('div');card.className='summary-card';const small=document.createElement('small');small.textContent=label;const strong=document.createElement('strong');strong.textContent=value.toLocaleString('he-IL');card.append(small,strong);summary.append(card);}
  const from=$('fromDate').value,to=$('toDate').value;
  const period=(from?date(from):'תחילת הארכיון')+' עד '+(to?date(to):'היום');
  notice('תקופת הדוח: '+period+' · ללא תחזוקה D. ימי פעילות = ימים עם חיוב אמת. ביקוש = יחידות שנמכרו ליום פעילות של הפריט (לפני זיכויים); גבוה ≥ 125% מממוצע הקטגוריה, נמוך < 75%. היסטוריה ישנה ללא תיעוד זמינות מסומנת משוער; ללא ימי פעילות ידועים אין דירוג.');
  enableExports(true);return r;
 }
 async function render(){
  if(!selected()){leave();return null;}
  toggle(true);enableExports(false);currentSnapshot=null;
  $('reportTable').parentElement.classList.remove('limited-24h-ten-rows');
  const token=++serial,from=$('fromDate').value,to=$('toDate').value,employee=RemotePos.employee?.user_id;
  if(from&&to&&from>to){blank('תאריך התחלה גדול מתאריך סיום');notice('יש לבחור טווח תאריכים תקין.');return null;}
  blank('טוען דוח מוצרים וביקושים…');notice('מחשב נתוני מכירות והיסטוריית פעילות מהענן…');
  const valid=()=>token===serial&&selected()&&RemotePos.employee?.user_id===employee&&$('fromDate').value===from&&$('toDate').value===to;
  try{
   const data=await RemotePos.request('/rest/v1/rpc/pos_product_demand_data_v2056',{method:'POST',body:{p_from:from||null,p_to:to||null}});
   if(!valid())return null;
   if(!data||!Array.isArray(data.products)||!Array.isArray(data.daily)||!Array.isArray(data.events)||!Array.isArray(data.open_days))throw new Error('השרת לא החזיר דוח תקין');
   currentSnapshot=data;syncCategories([...new Set(data.products.map(category))].sort((a,b)=>a.localeCompare(b,'he')));
   return paint(data);
  }catch(error){
   if(valid()){console.warn('Product demand report failed',error);blank('לא ניתן לטעון את הדוח. נסה שוב בלחיצה על הצג.');notice('הדוח לא עודכן ולא ניתן לייצא נתונים חלקיים.');}
   return null;
  }
 }
 function filter(){if(selected()&&currentSnapshot)return paint(currentSnapshot);return null;}
 return {calculate,render,leave,filter,selected};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=ProductDemandReport;
