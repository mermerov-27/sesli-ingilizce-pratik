import type { Level, Profile, Topic } from '../types';

const t = (level: Level, id: string, titleTr: string, scenarioEn: string): Topic =>
  ({ id: `${level.toLowerCase()}-${id}`, level, titleTr, scenarioEn });

const BASIC: [string, string, string, string][] = [
  // id, başlık, A1 senaryosu, A2 senaryosu
  ['intro', 'Kendini tanıtma',
    'You meet the learner for the first time at a friend\'s party. Ask their name, where they are from and what they do.',
    'You are a new neighbour. Get to know the learner: name, hometown, job, how long they have lived here, hobbies.'],
  ['family', 'Aile',
    'Ask the learner simple questions about their family: brothers, sisters, parents, children.',
    'You are showing each other family photos. Ask about family members, what they do and what they are like.'],
  ['work', 'İş ve okul',
    'Ask the learner where they work or study and what they do there.',
    'You are a colleague on a coffee break. Talk about the learner\'s job, their tasks and what they like or dislike about it.'],
  ['routine', 'Günlük rutin',
    'Ask the learner about their day: when they wake up, eat, work and sleep.',
    'Compare daily routines with the learner: mornings, commute, evenings and weekends.'],
  ['shopping', 'Alışveriş',
    'You are a shop assistant in a clothes shop. Help the learner buy a T-shirt: colour, size, price.',
    'You are a shop assistant. The learner wants to return or exchange something and ask about other options.'],
  ['ordering', 'Yemek siparişi',
    'You are a waiter in a café. Take the learner\'s order for a drink and something to eat.',
    'You are a waiter in a restaurant. Take the full order, answer questions about the menu and bring the bill.'],
  ['directions', 'Yol tarifi',
    'You are a person on the street. The learner asks how to get to the train station. Give simple directions.',
    'You are a local. The learner is a tourist looking for a museum, a pharmacy and a good place to eat.'],
  ['weather', 'Hava durumu',
    'Talk with the learner about today\'s weather and what they like to wear.',
    'Small talk about the weather, the seasons and what the learner likes to do in each season.'],
  ['weekend', 'Hafta sonu planları',
    'Ask the learner what they do at the weekend.',
    'You are a friend making plans for the weekend with the learner. Suggest activities and agree on a time and place.'],
];

export const TOPICS: Topic[] = [
  ...BASIC.map(([id, tr, a1]) => t('A1', id, tr, a1)),
  ...BASIC.map(([id, tr, , a2]) => t('A2', id, tr, a2)),
  t('B1', 'experiences', 'Geçmiş deneyimler', 'You are a friend catching up. Ask about a memorable experience: what happened, how they felt, what they learned.'),
  t('B1', 'travel', 'Tatil ve seyahat', 'You are a hotel receptionist and then a fellow traveller. Handle check-in and chat about travel plans and past trips.'),
  t('B1', 'doctor', 'Doktor ve eczane', 'You are a doctor and then a pharmacist. The learner describes symptoms, you ask questions and give advice.'),
  t('B1', 'phone', 'Telefonda konuşma', 'Phone call: the learner calls to book a table, then to change the booking. Speak naturally like on the phone.'),
  t('B1', 'complaint', 'Şikâyet etme', 'You are a customer service agent. The learner complains about a late delivery. Be polite, ask details, offer solutions.'),
  t('B1', 'opinions', 'Fikir belirtme', 'Chat about everyday topics (social media, city vs village life). Ask the learner\'s opinion and why.'),
  t('B2', 'debate', 'Tartışma', 'Take the opposite side in a friendly debate on remote work. Push the learner to defend their view.'),
  t('B2', 'persuade', 'İkna etme', 'The learner must persuade you (a sceptical friend) to join a weekend trip. Raise realistic objections.'),
  t('B2', 'news', 'Haber ve güncel konular', 'Discuss a recent everyday news topic the learner chooses. Ask for their analysis and predictions.'),
  t('B2', 'interview', 'İş görüşmesi', 'You are an interviewer for a job the learner wants. Ask typical and follow-up interview questions.'),
  t('B2', 'story', 'Hikâye anlatma', 'Ask the learner to tell a story (funny, strange or important) and ask follow-up questions about details.'),
];

const forLevel = (level: Level) => TOPICS.filter((x) => x.level === level);

/** Seviyenin listesinde topicIndex'ten başlayıp atlanmamış ilk konu; liste biterse başa döner. */
export function nextTopic(p: Profile): Topic {
  const level = p.level ?? 'A1';
  const list = forLevel(level);
  const start = p.topicIndex[level] % list.length;
  for (let i = 0; i < list.length; i++) {
    const topic = list[(start + i) % list.length];
    if (!p.skipped.includes(topic.id)) return topic;
  }
  return list[start];
}

export function skipTopic(p: Profile, topicId: string): Profile {
  return p.skipped.includes(topicId) ? p : { ...p, skipped: [...p.skipped, topicId] };
}

/** Bugünkü konuyu tamamlandı sayar; sıradaki konu nextTopic ile gelir. */
export function completeTopic(p: Profile): Profile {
  const level = p.level ?? 'A1';
  const list = forLevel(level);
  const current = list.indexOf(nextTopic(p));
  return { ...p, topicIndex: { ...p.topicIndex, [level]: (current + 1) % list.length } };
}

export function topicById(id: string | undefined): Topic | undefined {
  return TOPICS.find((x) => x.id === id);
}
