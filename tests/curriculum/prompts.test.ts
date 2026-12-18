import {
  buildPlacementPrompt, buildLessonPrompt, buildFriendPrompt, SILENCE_NUDGE_TEXT, WRAP_UP_TEXT, OPENER_IDEAS, pickOpenerIdea,
} from '../../src/curriculum/prompts';
import { TOPICS } from '../../src/curriculum/topics';
import { makeMistake } from '../helpers/fixtures';

const topic = TOPICS.find((t) => t.id === 'a2-ordering')!;

test('lesson prompt contains topic scenario', () => {
  expect(buildLessonPrompt({ level: 'A2', topic, warmup: [] })).toContain(topic.scenarioEn);
});

test('lesson prompt lists warmup said phrases', () => {
  const p = buildLessonPrompt({ level: 'A2', topic, warmup: [makeMistake({ said: 'I go yesterday' })] });
  expect(p).toContain('I go yesterday');
});

test('prompts forbid mid-conversation correction', () => {
  for (const p of [buildPlacementPrompt(), buildLessonPrompt({ level: 'B1', topic, warmup: [] }),
    buildFriendPrompt({ level: 'A2', now: new Date(), memoryNotes: [] })]) {
    expect(p).toMatch(/do not correct/i);
    expect(p).toMatch(/turkish/i);
  }
});

test('A1 prompt asks for short sentences and slow speech', () => {
  const p = buildLessonPrompt({ level: 'A1', topic, warmup: [] });
  expect(p).toMatch(/short/i);
  expect(p).toMatch(/slow/i);
});

test('friend prompt greets for the time of day', () => {
  expect(buildFriendPrompt({ level: 'A2', now: new Date('2026-12-17T06:00:00Z'), memoryNotes: [] })).toMatch(/morning/i); // 09:00 İstanbul
  expect(buildFriendPrompt({ level: 'A2', now: new Date('2026-12-17T16:00:00Z'), memoryNotes: [] })).toMatch(/evening/i); // 19:00 İstanbul
});

test('friend prompt includes memory notes', () => {
  const p = buildFriendPrompt({ level: 'A2', now: new Date(), memoryNotes: [{ at: '2026-12-17T10:00:00Z', note: 'He had lunch at a kebab place.' }] });
  expect(p).toContain('He had lunch at a kebab place.');
});

test('friend prompt has no topic or wrap-up corrections', () => {
  const p = buildFriendPrompt({ level: 'A2', now: new Date(), memoryNotes: [] });
  expect(p).not.toContain('Scenario');
  expect(p).not.toMatch(/3 most important corrections/i);
});

test('nudge and wrap-up texts exist', () => {
  expect(SILENCE_NUDGE_TEXT).toMatch(/silent/i);
  expect(WRAP_UP_TEXT).toMatch(/corrections/i);
});

test('tutor does not take over when the learner pauses mid-sentence', async () => {
  const { buildFriendPrompt } = await import('../../src/curriculum/prompts');
  expect(buildFriendPrompt({ level: 'A2', now: new Date(), memoryNotes: [] })).toMatch(/unfinished/);
});

test('lesson prompt uses the opener idea and lists recent openings so they are not repeated', () => {
  const topic = TOPICS.find((t) => t.level === 'A1')!;
  const p = buildLessonPrompt({ level: 'A1', topic, warmup: [], openerIdea: 'a pet or an animal they like', recentOpenings: ['What are your plans for the weekend?'] });
  expect(p).toContain('a pet or an animal they like');
  expect(p).toContain('"What are your plans for the weekend?"');
  expect(p).toMatch(/do NOT reuse/);
  expect(p).not.toContain('small talk about their day');
});

test('friend prompt lists recent openings', () => {
  const p = buildFriendPrompt({ level: 'A2', now: new Date(), memoryNotes: [], recentOpenings: ['Hey! What are you doing now?'] });
  expect(p).toContain('"Hey! What are you doing now?"');
});

test('pickOpenerIdea picks from the list', () => {
  expect(OPENER_IDEAS).toContain(pickOpenerIdea(() => 0.999));
  expect(pickOpenerIdea(() => 0)).toBe(OPENER_IDEAS[0]);
});
