import type { Lesson, Level, Profile, Topic } from '../types';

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

/** Konu başına son (sayılan) dersin zamanı. */
function lastPracticed(lessons: Lesson[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const l of lessons) {
    if (l.kind !== 'lesson' || !l.counted || !l.topicId) continue;
    const prev = m.get(l.topicId);
    if (!prev || l.startedAt > prev) m.set(l.topicId, l.startedAt);
  }
  return m;
}

/**
 * Sıradaki konu: önce hiç yapılmamış ve atlanmamış konular (liste sırasıyla), sonra atlanmış
 * ama yapılmamış konular; hepsi yapıldıysa en uzun süredir yapılmayan konu (tekrar turu).
 * Böylece liste bitince en başa "sıfırlanmış" gibi dönülmez ve atlanan konu kaybolmaz.
 */
export function nextTopic(p: Profile, lessons: Lesson[] = []): Topic {
  const list = forLevel(p.level ?? 'A1');
  const last = lastPracticed(lessons);
  const key = (t: Topic, i: number): [number, number, string, number] =>
    [last.has(t.id) ? 1 : 0, p.skipped.includes(t.id) ? 1 : 0, last.get(t.id) ?? '', i];
  const ranked = list.map((t, i) => ({ t, k: key(t, i) })).sort((a, b) => {
    for (let j = 0; j < 4; j++) {
      if (a.k[j] < b.k[j]) return -1;
      if (a.k[j] > b.k[j]) return 1;
    }
    return 0;
  });
  return ranked[0].t;
}

export function skipTopic(p: Profile, topicId: string): Profile {
  return p.skipped.includes(topicId) ? p : { ...p, skipped: [...p.skipped, topicId] };
}

export function unskipTopic(p: Profile, topicId: string): Profile {
  return p.skipped.includes(topicId) ? { ...p, skipped: p.skipped.filter((x) => x !== topicId) } : p;
}

/** Ders yapılan konu artık "atlandı" sayılmaz. */
export function completeTopic(p: Profile, topicId: string | undefined): Profile {
  return topicId ? unskipTopic(p, topicId) : p;
}

export function topicById(id: string | undefined): Topic | undefined {
  return TOPICS.find((x) => x.id === id);
}
