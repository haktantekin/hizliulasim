import assert from 'node:assert/strict';
import test from 'node:test';
import {currentArrivals,readBoard,readFeed,lineArrivals} from './stop-board.ts';
import { parseIettStopArrivals } from '../../../services/iett-stop-arrivals.ts';
import { createLiveArrivalsHandler } from '../../api/transit/nearby-departures/live/handler.ts';
import {visibleLayer,toggleFilter,initialFilters,type Layer} from './layers.ts';

test('the two Bakkal platforms are never substituted for one another',()=>{
 const now=Date.parse('2026-12-29T17:00Z');
 const lines = {'222491':[{lineCode:'11SA',direction:'Uğur Mumcu',way:'G' as const}]};
 assert.equal(readBoard(lines,'222491')[0].way,'G');
 assert.throws(()=>readBoard(lines,'222492'));
 const board={stopCode:'222492',status:'available' as const,updatedAt:new Date(now).toISOString(),arrivals:
  [8,3,-2].map(n=>({lineCode:'11SA',direction:'Yenidoğan',estimatedAt:new Date(now+n*60000).toISOString()}))};
 assert.throws(()=>readFeed({stops:[board]},'222491'));
 const data=readFeed({stops:[board]},'222492');
 assert.deepEqual(currentArrivals(data,now)?.map(x=>x.minutes),[3,8]);
 assert.deepEqual(currentArrivals(data,now+60000)?.map(x=>x.minutes),[2,7]);
 assert.equal(currentArrivals(data,now+90000),null);
 assert.deepEqual(currentArrivals({...data,arrivals:[]},now),[]);
 assert.throws(()=>readFeed({stops:[{stopCode:'222492',status:'unavailable'}]},'222492'));
});

test('guide and mall switches can expose the same linked pin independently',()=>{
 const poi=[2903150,4099962,'mall','Tepe Nautilus Alışveriş Merkezi','/ulasim-rehberi/avmler/tepe-nautilus-avm'] as const;
 assert.equal(visibleLayer([...poi],initialFilters),'guides');
 const hidden=toggleFilter(initialFilters,'guides');
 assert.equal(visibleLayer([...poi],hidden),undefined);
 assert.equal(visibleLayer([...poi],toggleFilter(hidden,'shopping')),'shopping');
 assert.equal(visibleLayer([0,0,'bus_stop','Bakkal','222491'],initialFilters),'bus');
 assert.equal(visibleLayer([0,0,'park','Park'],initialFilters),undefined);
});

test('cafe features are combined, removed after closing and never leaked to duty filters',()=>{
 const config={visible:['cafes','work'] as Layer[],features:['i','p']};
 assert.equal(visibleLayer([0,0,'cafes','A','i'],config),undefined);
 assert.equal(visibleLayer([0,0,'cafes','A','ip'],config),'cafes');
 assert.equal(visibleLayer([0,0,'cafes','A','ipw'],config),'work');
 assert.deepEqual(toggleFilter(toggleFilter(config,'work'),'cafes').features,[]);
 const duty={visible:['pharmacies'] as Layer[],features:[]};
 assert.equal(visibleLayer([0,0,'pharmacy','A'],duty),undefined);
 assert.equal(visibleLayer([0,0,'pharmacies','B'],duty),'pharmacies');
});

test('the selected stop shows only fresh arrivals for the requested line and direction', () => {
  const now = Date.parse('2026-12-30T10:00Z');
  const row = { lineCode: '7', direction: 'RASATHANE', way: 'D' as const };
  const board = {
    stopCode: '220121', status: 'available' as const, updatedAt: new Date(now).toISOString(),
    arrivals: [['7','Rasathane',8],['7','Kadıköy',1],['7A','Rasathane',2],['7','Rasathane',3]]
      .map(([lineCode, direction, minutes]) => ({
        lineCode: String(lineCode), direction: String(direction),
        estimatedAt: new Date(now + Number(minutes) * 60000).toISOString(),
      })),
  };
  const feed = readFeed({stops: [board]}, '220121');
  const rows = currentArrivals(feed, now)!;
  assert.deepEqual(lineArrivals(rows, row).map(a => a.minutes), [3, 8]);
  assert.deepEqual(lineArrivals(rows, {...row, lineCode: '7B'}), []);
  assert.equal(currentArrivals(feed, now + 91000), null);
});

const iettRows = (times: string[]) => '<div class="departure-times-header"></div><div class="line-list">' +
  times.map(time => '<div class="line-item"><div class="content"><span>500T</span><p>ŞİFA SONDURAK - 4.LEVENT METRO <b>' +
    time + '</b></p></div></div>').join('') + '</div>';

test('Kartal Köprüsü uses the posted minutes even when the wall clock rounds down', () => {
  const at = Date.parse('2026-12-30T13:31:41.420+03:00');
  const html = iettRows(['(13:32) 1 dk', '(13:38) 8 dk', '(13:45) 14 dk', '(13:52) 2 dk', '(13:33) 2 dk B']);
  const arrivals = parseIettStopArrivals(html, at, Infinity, 'countdown');
  const board = {stopCode: '225761', status: 'available' as const, updatedAt: new Date(at).toISOString(), arrivals};
  assert.deepEqual(currentArrivals(board, at - 950)?.map(v => v.minutes), [1, 8, 14]);
  assert.equal(currentArrivals(board, at - 16000), null);
  assert.deepEqual(currentArrivals(board, at + 5000)?.map(v => v.minutes), [1, 8, 14]);
  assert.deepEqual(currentArrivals(board, at + 60000)?.map(v => v.minutes), [0, 7, 13]);
  assert.equal(currentArrivals(board, at + 90000), null);
});

test('Kartal Bölge Trafik keeps the 9 minute vehicle and isolates alert and map caches', async () => {
  let at = Date.parse('2026-12-30T13:32:05.217+03:00');
  const html = iettRows(['(13:33) 2 dk', '(13:39) 9 dk', '(13:47) 16 dk', '(13:59) 28 dk']);
  const calls: string[] = [];
  const serve = createLiveArrivalsHandler({
    now: () => at,
    verifySession: async () => 'valid',
    loadArrivals: async (_, limit, timing) => {
      calls.push(timing ?? 'clock');
      return { updatedAt: new Date(at).toISOString(), arrivals: parseIettStopArrivals(html, at, limit, timing) };
    },
  });
  const request = async (query: string) => {
    const response = await serve(new Request('http://localhost/?stopCodes=227461&' + query, {
      headers: {cookie: 'auth_token=local'},
    }));
    return currentArrivals(readFeed(await response.json(), '227461'), at)?.map(v => v.minutes);
  };
  const map = 'scope=directions&timing=countdown';
  assert.deepEqual(await request('scope=alerts&timing=countdown'), [1, 15, 27]);
  assert.deepEqual(await request(map), [2, 9, 16, 28]);
  assert.deepEqual(await request('scope=directions'), [1, 15, 27]);
  assert.deepEqual(await request(map), [2, 9, 16, 28]);
  assert.deepEqual(calls, ['clock', 'countdown']);
  at += 58000;
  await request(map);
  assert.deepEqual(calls, ['clock', 'countdown', 'countdown']);
});
