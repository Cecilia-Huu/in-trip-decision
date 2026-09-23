import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContextFromText, needsAnchorQuestion } from '../app/context-parser.ts';
import { localDecisionEngine } from '../app/decision-engine.ts';
import { buildDecisionContext } from '../app/decision-model.ts';
import { ANCHOR_THRESHOLDS } from '../app/decision-rules.ts';

const input = (change, currentLocalTime = '16:40', overrides = {}) => {
  const parsed = extractContextFromText(change, 'zh');
  return {
    change,
    currentPlace: parsed.currentPlace || '米兰大教堂附近',
    currentTime: '2026-09-23T08:00:00.000Z',
    currentLocalTime,
    nextAnchor: parsed.nextAnchor || null,
    noAnchorKnown: parsed.noAnchor,
    currentState: parsed.currentState ? [parsed.currentState] : [],
    preferences: {},
    ...overrides,
  };
};

for (const sentence of ['博物馆关了，我有点累。', '突然多出时间。', '提前逛完了，不知道去哪。', '原来的安排取消了。']) {
  test(`Anchor UNKNOWN asks once: ${sentence}`, () => {
    const parsed = extractContextFromText(sentence, 'zh');
    assert.equal(parsed.fixedAnchorStatus, 'UNKNOWN');
    assert.equal(needsAnchorQuestion(parsed), true);
  });
}

test('Known and explicitly absent anchors do not ask again', () => {
  const known = extractContextFromText('突然多出时间，晚上七点在 Navigli 吃饭。', 'zh');
  assert.equal(known.fixedAnchorStatus, 'KNOWN');
  assert.equal(known.nextAnchor?.time, '19:00');
  assert.equal(known.nextAnchor?.label, '晚餐');
  assert.equal(known.nextAnchor?.place, 'Navigli');
  assert.equal(needsAnchorQuestion(known), false);

  const none = extractContextFromText('突然多出时间，但后面没有安排。', 'zh');
  assert.equal(none.fixedAnchorStatus, 'NONE');
  assert.equal(none.noAnchor, true);
  assert.equal(needsAnchorQuestion(none), false);
});

test('Anchor ranges and event labels remain separate structured fields', () => {
  const dinner = extractContextFromText('19:00–20:30 有晚餐', 'zh');
  assert.deepEqual(
    { time: dinner.nextAnchor?.time, endTime: dinner.nextAnchor?.endTime, label: dinner.nextAnchor?.label },
    { time: '19:00', endTime: '20:30', label: '晚餐' },
  );
  assert.equal(extractContextFromText('17:00 要赶火车', 'zh').nextAnchor?.label, '火车');
  assert.equal(extractContextFromText('晚上 8 点有演出', 'zh').nextAnchor?.label, '演出');
});

test('A nearby anchor constrains the engine and a distant anchor stays within its time budget', () => {
  const anchor = { time: '19:00', endTime: '20:30', label: '晚餐', place: 'Navigli', destination: 'Navigli' };
  const near = input('博物馆关了。', '18:40', { nextAnchor: anchor });
  assert.equal(localDecisionEngine(near, 'zh').strategy, 'MOVE_TO_ANCHOR');

  const earlier = input('博物馆关了，我有点累。', '16:40', { nextAnchor: anchor, currentState: ['tired'] });
  assert.equal(buildDecisionContext(earlier).minutesToAnchor, 140);
  const result = localDecisionEngine(earlier, 'zh');
  assert.equal(result.steps.at(-1)?.anchor, true);
  assert.match(result.steps.at(-1)?.title || '', /19:00–20:30 · 晚餐/);
  assert.equal(result.steps.at(-1)?.detail, 'Navigli');
  assert.deepEqual(ANCHOR_THRESHOLDS, { imminent: 30, near: 60, window: 180 });
});
