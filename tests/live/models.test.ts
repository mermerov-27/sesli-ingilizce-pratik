import { pickLiveModel } from '../../src/live/models';

test('picks the newest native-audio model that supports live', () => {
  const models = [
    { name: 'models/gemini-2.5-flash-native-audio-preview-12-2025', supportedActions: ['bidiGenerateContent'] },
    { name: 'models/gemini-3.8-flash-native-audio', supportedActions: ['bidiGenerateContent'] },
    { name: 'models/gemini-3.8-flash', supportedActions: ['generateContent'] },
    { name: 'models/gemini-9-native-audio-tts', supportedActions: ['generateContent'] },
  ];
  expect(pickLiveModel(models)).toBe('gemini-3.8-flash-native-audio');
});

test('returns null when no live audio model exists', () => {
  expect(pickLiveModel([{ name: 'models/gemini-flash', supportedActions: ['generateContent'] }])).toBeNull();
});

test('describeKeyCheck reports model count and whether the live model is listed', async () => {
  const { describeKeyCheck } = await import('../../src/live/models');
  const list = async () => [{ name: 'models/m-native-audio', supportedActions: ['bidiGenerateContent'] }, { name: 'models/x' }];
  expect(await describeKeyCheck(list, 'm-native-audio')).toBe('REST ok (2 models), live model m-native-audio listed: yes; bidi: m-native-audio');
  expect(await describeKeyCheck(async () => { throw new Error('API key not valid'); }, 'm')).toBe('REST failed: API key not valid');
});

test('prefers the stable default live model when it is listed', () => {
  const models = [
    { name: 'models/gemini-3.8-live-preview-11-2026', supportedActions: ['bidiGenerateContent'] },
    { name: 'models/gemini-live-1', supportedActions: ['bidiGenerateContent'] },
    { name: 'models/gemini-3.8-flash', supportedActions: ['generateContent'] },
  ];
  expect(pickLiveModel(models)).toBe('gemini-live-1');
});

test('accepts models named "live" when the default is not listed', () => {
  expect(pickLiveModel([{ name: 'models/gemini-3.8-live', supportedActions: ['bidiGenerateContent'] }])).toBe('gemini-3.8-live');
});

test('falls back to name matching when no model lists bidiGenerateContent', () => {
  expect(pickLiveModel([{ name: 'models/gemini-3.8-live' }, { name: 'models/gemini-3.8-flash' }])).toBe('gemini-3.8-live');
});

test('default live model is no longer the retired 2.5 preview', async () => {
  const { LIVE_MODEL } = await import('../../src/config');
  expect(LIVE_MODEL).toBe('gemini-live-1');
});

test('describeKeyCheck lists all model names when none supports live', async () => {
  const { describeKeyCheck } = await import('../../src/live/models');
  const list = async () => [{ name: 'models/a', supportedActions: ['generateContent'] }, { name: 'models/b' }];
  expect(await describeKeyCheck(list, 'x')).toBe('REST ok (2 models), live model x listed: no; bidi: none; all: a, b');
});

test('pickTextModels: stable flash models that support generateContent, newest first, lite after full', async () => {
  const { pickTextModels } = await import('../../src/live/models');
  const gc = ['generateContent'];
  expect(pickTextModels([
    { name: 'models/gemini-2.5-flash', supportedActions: gc },
    { name: 'models/gemini-3.5-flash-lite', supportedActions: gc },
    { name: 'models/gemini-3.5-flash', supportedActions: gc },
    { name: 'models/gemini-3.6-flash-preview-11-2026', supportedActions: gc },
    { name: 'models/gemini-3.8-live', supportedActions: ['bidiGenerateContent'] },
    { name: 'models/gemini-3.5-flash-tts', supportedActions: gc },
    { name: 'models/gemini-3.5-flash-image', supportedActions: gc },
    { name: 'models/gemini-3.5-pro', supportedActions: gc },
  ])).toEqual(['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']);
});
