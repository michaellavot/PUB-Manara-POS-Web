const assert=require('node:assert/strict');
const {calculate}=require('../product_demand');
const open_days=['2026-11-01','2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06'];
const p=(id,more={})=>({id,name:id,category:'beer',price:10,created_date:'2026-11-01',active:true,first_sale:null,last_sale:null,...more});
const e=(product_id,action,day,active,old_active)=>({product_id,action,day,active,old_active});
const d=(product_id,day,sold,refunded=0)=>({product_id,day,sold,refunded,net_amount:(sold-refunded)*10});
const snapshot={open_days,products:[
 p('a',{last_sale:'2026-11-06'}),p('b',{active:false,last_sale:'2026-11-02'}),p('c'),p('d',{created_date:'2026-11-05',active:false,first_sale:'2026-11-01',last_sale_before_creation:'2026-11-03',last_sale:'2026-11-03'}),p('e',{active:false,created_date:'2026-11-02'}),p('f',{created_date:'2026-11-03',last_sale:'2026-11-06'}),p('g',{category:'other',active:false})],
 events:[e('a','created','2026-11-01',true,null),e('b','created','2026-11-01',true,null),e('b','deactivated','2026-11-02',false,true),e('d','created','2026-11-05',false,null),e('e','created','2026-11-02',false,null),e('f','created','2026-11-03',true,null),e('f','deactivated','2026-11-03',false,true),e('f','activated','2026-11-05',true,false),e('g','created','2026-11-01',false,null)],
 daily:[d('a','2026-11-06',12,2),d('b','2026-11-02',6),d('d','2026-11-01',2),d('d','2026-11-03',1),d('f','2026-11-06',3)]
};
const r=calculate(snapshot),find=id=>r.records.find(x=>x.id===id);
assert.equal(r.rows.length,7);
assert.equal(find('a').rate,2);assert.equal(find('a').netQty,10);assert.equal(find('a').net,100);
assert.equal(find('b').rate,3);assert.equal(find('b').inactiveSince,'02/11/2026');
assert.equal(find('c').rate,0);assert.equal(find('c').demand,'ללא ביקוש');
assert.equal(find('d').rate,1);assert.equal(find('d').estimated,true);assert.equal(find('d').inactiveSince,'לא ידוע');
assert.equal(find('e').rate,null);assert.equal(find('e').inactiveSince,'לא ידוע');
assert.equal(find('f').availableDays,3);assert.equal(find('f').inactiveSince,'—');
assert.equal(calculate(snapshot,{status:'inactive',category:'beer'}).records.length,3);
assert.equal(calculate(snapshot,{status:'inactive',category:'beer'}).records.find(r=>r.id==='b').demand,find('b').demand);
assert.equal(calculate(snapshot,{sort:'low'}).records.at(-1).rate,null);
assert.equal(calculate({open_days:[],products:[p('no')],events:[],daily:[]}).records[0].demand,'לא ניתן למדוד');
console.log('PASS: product ID, activation/deactivation, reactivation, unknown dates, historical estimate, refunds, no sales, no activity, filters and rankings.');
