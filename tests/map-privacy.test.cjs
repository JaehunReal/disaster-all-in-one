/* 실제 Actions.upload + State + Maps 경로를 가상 파일/네트워크로 검증.
 * 실행: node --test tests/map-privacy.test.cjs
 * 실제 주소, 네트워크, 관제일지, 브라우저 저장소를 사용하지 않는다.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness() {
  const storage = new Map(), requests = [], pending = [];
  const el = () => ({ textContent: '', className: '', replaceChildren() {} });
  const app = {
    U: { h: el, $: () => null, fmtHM: () => '00:00', toast() {}, confirmDialog: async () => true },
    UI: { card: el, navButtons: el },
    Etc: { card: el },
    Classify: { CATS: {}, buildLines: () => ({ lines: [], baseMs: 0 }) },
    Excel: { parseFile: async () => ({ events: [{}], receiveMs: 0, meta: {} }) },
    Auto: { analyze: () => ({ place: '가상 테스트 주소', city: '가상시' }), applyTo() {} },
    emit() {}
  };
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  const ctx = vm.createContext({ window: { App: app }, localStorage, console, AbortController, setTimeout, clearTimeout,
    fetch: async url => { requests.push(url); return { ok: true, json: async () => [] }; }
  });
  for (const name of ['data.js', 'state.js', 'maps.js', 'actions.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8'), ctx, { filename: name });
  }
  // UI 및 디바운스 저장만 생략한다. 지도 조회·엑셀 업로드 핸들러는 원본 실행.
  app.State.changed = () => {};
  const autoFill = app.Maps.autoFill;
  app.Maps.autoFill = opt => { const p = autoFill(opt); pending.push(p); return p; };
  app.State.load();
  app.Actions.build(el());
  async function upload() {
    await app.Actions.upload({ name: 'synthetic.xlsx' });
    await Promise.all(pending.splice(0));
    assert.equal(app.S.log.fileName, 'synthetic.xlsx');
    assert.equal(app.Fields.get(app.S, 'place'), '가상 테스트 주소');
  }
  return { app, storage, requests, upload };
}
test('새 보고서와 재설정 후 엑셀 가져오기는 외부 주소 조회를 실행하지 않는다', async () => {
  const { app, requests, upload } = harness();
  assert.equal(app.S.mapAuto, false);
  await upload();
  assert.equal(requests.length, 0);
  app.S.mapAuto = true;
  app.State.reset();
  assert.equal(app.S.mapAuto, false);
  await upload();
  assert.equal(requests.length, 0);
});
test('이전 버전 저장값 true, 백업 복원 및 차수 복원도 자동 조회 해제', async () => {
  const { app, storage, requests, upload } = harness();
  storage.set('disaster-all-in-one:v1', JSON.stringify({ mapAuto: true, values: { title: '보존' } }));
  assert.equal(app.State.load(), true);
  assert.equal(app.S.mapAuto, false);
  assert.equal(app.Fields.get(app.S, 'title'), '보존');
  await upload(); assert.equal(requests.length, 0);
  app.State.replace({ mapAuto: true, values: { title: '복원' } });
  assert.equal(app.S.mapAuto, false);
  assert.equal(app.Fields.get(app.S, 'title'), '복원');
  await upload(); assert.equal(requests.length, 0);
  app.S.mapAuto = true;
  assert.equal(app.State.saveRevision('1보'), true);
  assert.equal(app.State.loadRevision(app.State.revisions()[0].id), true);
  assert.equal(app.S.mapAuto, false);
  await upload(); assert.equal(requests.length, 0);
});
test('현재 작업에서 직접 켠 경우만 자동 조회, 해제 후 추가 조회 없음', async () => {
  const { app, requests, upload } = harness();
  app.S.mapAuto = true;
  await upload();
  assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0]).hostname, 'nominatim.openstreetmap.org');
  assert.ok(new URL(requests[0]).searchParams.get('q').includes('가상 테스트 주소'));
  app.S.mapAuto = false;
  await upload();
  assert.equal(requests.length, 1);
});
