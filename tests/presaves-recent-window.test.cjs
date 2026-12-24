'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/js/presaves.js'),'utf8');
const item=(id,date,extra={})=>({id:String(id),title:'Fixture '+id,releaseDate:date,available:true,...extra});

// At 20:59Z it is December 24 in the catalogue's Moscow timezone; one minute
// later it is December 25. Civil dates already belong to that calendar.
function scenario(now){
  const instant=new Date(now),calls=[],reads=[],listeners={};
  class FixedDate extends Date {constructor(...args){super(...(args.length?args:[instant]));}static now(){return +instant;}}
  let data;
  const el={isConnected:true,dataset:{},innerHTML:''};
  const window={addEventListener(){},removeEventListener(){}};
  const document={hidden:false,querySelectorAll:()=>[],addEventListener(){},removeEventListener(){}};
  const ctx=vm.createContext({
    Date:FixedDate,Intl,window,document,me:{uid:'42'},setInterval:()=>1,clearInterval(){},
    queueMicrotask(){},watchTrackPage(){},esc:String,svg:()=>'',explicitMarkup:()=>'',cardImg:()=>'',albumCard(a){calls.push(a.id);return '<album>'+a.id+'</album>';},
    jgetTimed(...args){reads.push(args);return Promise.resolve(data);}
  });
  vm.runInContext(source,ctx);
  async function render(upcoming,released){
    data={ok:true,upcoming,released};calls.length=0;
    window.ymmPresaves.shelf(el);
    await new Promise(resolve=>setImmediate(resolve));
    return {html:el.innerHTML,ids:calls.slice(),calls:reads.slice()};
  }
  return {render,labels:window.ymmPresaves.dateLabel};
}
test('released shelf keeps exactly the last 30 Moscow calendar dates; upstream data stays intact',async()=>{
  const past=[
    item(1,'2026-12-24'),item(2,'2026-11-25'),item(3,'2026-11-24'),
    item(4,'2026-11-24T21:00:00Z'),item(5,'2026-11-24T20:59:59Z'),
    item(6,'2026-12-24T21:00:00Z'),item(7,''),item(8,'2026-02-31'),
    item(9,'2026-12-24T99:00:00'),item(10,undefined),item(11,'2026-11-25T00:00:00+03:00'),
    item(12,'2026-11-25T00:00:00'),item(13,'2026-12-24T20:59:59Z'),
  ];
  const pending=[item(44,'2027-01-01',{upcoming:true,available:false,presaved:true})];
  const snapshot=JSON.stringify({pending,past});
  const day24=scenario('2026-12-24T20:59:59Z'),a=await day24.render(pending,past);
  assert.deepEqual(a.ids,['1','2','4','11','12','13']);
  assert.match(a.html,/data-presave-card="44"/);assert.match(a.html,/<h3>Уже вышли<\/h3>/);
  assert.deepEqual(a.calls,[['/api/presaves?account=42',10000,true]]);
  const next=await scenario('2026-12-24T21:00:00Z').render(pending,past);
  assert.deepEqual(next.ids,['1','6','13']);
  assert.equal(JSON.stringify({pending,past}),snapshot,'rendering must not mutate returned albums or delete presaves');
});
test('old, future and unknown release dates never look fresh; empty list hides released heading',async()=>{
  const pending=[item(44,'2030-01-01',{upcoming:true,available:false,presaved:true})];
  const ctx=scenario('2026-12-25T10:00:00Z');
  for(const rows of [[],[item(1,'2025-01-01'),item(2,'2031-01-01'),item(3,''),item(4,'bad'),item(5,null)]]){
    const r=await ctx.render(pending,rows);assert.deepEqual(r.ids,[]);assert(!r.html.includes('<h3>Уже вышли</h3>'));assert.match(r.html,/data-presave-card="44"/);
  }
  const empty=await ctx.render([],[]);assert.match(empty.html,/Пока нет предстоящих релизов/);assert(!empty.html.includes('<h3>Уже вышли</h3>'));
});
test('date label retains the Moscow day and rejects invalid timestamps',()=>{
  const {labels}=scenario('2026-12-25T10:00:00Z');
  assert.deepEqual(['2026-12-24T21:00:00Z','2026-12-25T00:00:00+03:00','2026-12-25','2026-12-25T00:00:00','2026-12-24T20:59:59Z','2026-02-31','2026-12-25T25:00:00','unknown'].map(labels),
  ['выйдет 25 декабря 2026','выйдет 25 декабря 2026','выйдет 25 декабря 2026','выйдет 25 декабря 2026','выйдет 24 декабря 2026','Дата выхода пока не объявлена','Дата выхода пока не объявлена','Дата выхода пока не объявлена']);
});
