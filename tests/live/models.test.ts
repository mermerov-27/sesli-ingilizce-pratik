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
  expect(await describeKeyCheck(list, 'm-native-audio')).toBe('REST ok (2 models), live model m-native-audio listed: yes');
  expect(await describeKeyCheck(async () => { throw new Error('API key not valid'); }, 'm')).toBe('REST failed: API key not valid');
});
