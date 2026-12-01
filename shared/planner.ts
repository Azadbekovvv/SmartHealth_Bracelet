export const categories = { study: 'Учёба', work: 'Работа', rest: 'Отдых', health: 'Здоровье' } as const;
export const priorities = { low: 'Низкий', normal: 'Средний', high: 'Высокий' } as const;
export type Category = keyof typeof categories;
export type Priority = keyof typeof priorities;
export type Content =
  | { kind: 'task'; title: string; category: Category; priority: Priority; completed: boolean }
  | { kind: 'habit'; title: string; category: Category }
  | { kind: 'focus'; category: Category; seconds: number }
  | { kind: 'journal'; text: string }
  | { kind: 'reflection'; text: string; score: number };
export type Entry = { id: number; version: number; day: string; data: Content };
export type Day = {
  day: string; today: string; time_zone: string; entries: Entry[];
  habits: { id: number; title: string; completed: boolean; streak: number; percent: number; calendar: string[] }[];
};
export type Overview = {
  days: { day: string; done: number; tasks: number; habits: number; focus_seconds: number }[];
  balance: Record<Category, number>;
};

export function changeDay(day: string, delta: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function displayDay(day: string) {
  return new Date(day + 'T12:00:00Z').toLocaleDateString('ru-RU', { dateStyle: 'long', timeZone: 'UTC' });
}

export function dailyTotals(day: Day | undefined) {
  const entries = day?.entries ?? [];
  const tasks = entries.filter((entry) => entry.data.kind === 'task');
  const completed = tasks.filter((entry) => entry.data.kind === 'task' && entry.data.completed).length;
  const focus = entries.reduce((seconds, { data }) => seconds + (data.kind === 'focus' ? data.seconds : 0), 0);
  const habits = day?.habits.filter((habit) => habit.completed).length ?? 0;
  return { tasks, completed, focus, habits };
}

export type Timer = {
  phase: 'work' | 'rest';
  duration: number;
  remaining: number;
  ends: number | null;
};

export function makeTimer(work = true, minutes = work ? 25 : 5): Timer {
  const duration = minutes * 60;
  return { phase: work ? 'work' : 'rest', duration, remaining: duration, ends: null };
}

export function secondsLeft(timer: Timer, now: number) {
  return timer.ends === null ? timer.remaining : Math.max(0, Math.ceil((timer.ends - now) / 1000));
}

export function durationText(seconds: number) {
  return Math.floor(seconds / 60).toString().padStart(2, '0') + ':' + (seconds % 60).toString().padStart(2, '0');
}
