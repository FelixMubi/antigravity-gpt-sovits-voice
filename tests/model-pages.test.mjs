import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const context = vm.createContext({window:{}});
vm.runInContext(readFileSync(new URL('../manager/ui/models.js',import.meta.url),'utf8'),context);
const Pager=context.window.VoiceModelPages;
const reply=(page,pages=8,query='')=>({page,pages,total:pages*24,items:[{id:`${query}-${page}`} ]});
test('滚动加载保留最近三页，并可向上补回上一页',async()=>{
 const p=new Pager(async({page})=>reply(page),()=>{});await p.jump();
 for(let i=0;i<4;i++)await p.more();assert.deepEqual([...p.range()],[3,4,5]);
 await p.more('previous');assert.deepEqual([...p.range()],[2,3,4]);
});
test('首页、末页直接跳转并清理旧页面',async()=>{
 const requests=[];const p=new Pager(async({page})=>{requests.push(page);return reply(page);},()=>{});
 await p.jump(8);assert.deepEqual([...p.range()],[8]);await p.more();assert.deepEqual(requests,[8]);
 await p.jump(1);await p.more('previous');assert.deepEqual([...p.range()],[1]);assert.deepEqual(requests,[8,1]);
});
test('筛选改变后丢弃迟到的旧请求',async()=>{
 let finish;const p=new Pager(({page,query})=>query==='old'?new Promise(r=>{finish=()=>r(reply(page,8,'old'));}):Promise.resolve(reply(page,8,query)),()=>{});
 const old=p.jump(6,{query:'old'});await p.jump(1,{query:'new'});finish();await old;
 assert.equal(p.info.items[0].id,'new-1');assert.deepEqual([...p.range()],[1]);assert.equal(p.busy,false);
});
test('重复的滚动回调不会同时请求同一页',async()=>{
 let finish;const requests=[];const p=new Pager(({page})=>{requests.push(page);return page===2?new Promise(r=>{finish=()=>r(reply(2));}):Promise.resolve(reply(page));},()=>{});
 await p.jump();const second=p.more();await p.more();assert.deepEqual(requests,[1,2]);finish();await second;
});
test('失败后释放加载状态，保留原列表并允许重试',async()=>{
 let fail=true;const p=new Pager(async({page})=>{if(page===2&&fail)throw new Error('offline');return reply(page);},()=>{});
 await p.jump();await assert.rejects(p.more(),/offline/);assert.equal(p.busy,false);assert.deepEqual([...p.range()],[1]);
 fail=false;await p.more();assert.deepEqual([...p.range()],[1,2]);
});
test('轮询刷新当前三页，不重置浏览位置',async()=>{
 const p=new Pager(async({page})=>reply(page),()=>{});await p.jump(3);await p.more();await p.more();await p.refresh();assert.deepEqual([...p.range()],[3,4,5]);
});
