import test from 'node:test';
import assert from 'node:assert/strict';
import {localIdeas} from '../app/local-ideas.ts';
import {localDecisionEngine} from '../app/decision-engine.ts';
const base={change:"突然多出时间，我很有精神",currentPlace:"米兰",currentTime:"2026-09-13T00:00:00.000Z",currentLocalTime:"16:00",currentState:["explore"],preferences:{},nextAnchor:null,noAnchorKnown:true};
function pick(ctx,i=0){return localIdeas(ctx,localDecisionEngine(ctx,'zh'),'zh',i)}
test('City-level rotation changes actual search and avoids proximity claims',()=>{
 const ideas=[0,1,2].map(i=>pick(base,i));
 assert.equal(new Set(ideas.map(x=>x.map.query)).size,3);
 assert.match(ideas[0].scope,/城市灵感/);
 assert.equal(pick(base,3).title,ideas[0].title);
});
test('Do not transplant Milan to a different city, or override GPS',()=>{
 const other=pick({...base,currentPlace:'都灵'});
 assert.match(other.map.query,/都灵/);
 const coordinates={latitude:45,longitude:9};
 assert.deepEqual(pick({...base,currentPlace:'',coordinates}).map.center,coordinates);
});
test('An imminent appointment gets no distractions',()=>{
 assert.equal(pick({...base,nextAnchor:{time:'16:15',place:'Brera'},noAnchorKnown:false}),null);
});
test('After a move, every alternate search stays by dinner',()=>{
 const ctx={...base,change:'我有点累',currentState:['tired'],nextAnchor:{time:'18:20',place:'Navigli'},noAnchorKnown:false};
 for (const i of [0,1,2]) assert.match(pick(ctx,i).map.query,/Navigli/);
});
