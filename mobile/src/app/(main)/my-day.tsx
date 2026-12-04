import { useInterfaceLanguage } from '../../interface-language';
import { ScreenBackdrop } from '../../components/screen-backdrop';
import { palette, primaryGradient } from '../../smarthealth-theme';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { categories, priorities, changeDay, dailyTotals, displayDay, durationText, makeTimer, secondsLeft } from '../../../../shared/planner';
import type { Category, Content, Day, Entry, Overview, Priority } from '../../../../shared/planner';
import { mainScreenStyles } from '../../components/main-screen-styles';
import { MotionPressable, ProgressRing, Reveal } from '../../components/smarthealth-motion';
import { WellnessButton, WellnessInput, wellnessStyles as styles } from '../../components/wellness-ui';
import { messageOf, wellnessApi } from '../../wellness-api';

const sections = ['Задачи', 'Привычки', 'Focus Timer', 'Дневник', 'Итоги дня', 'Обзоры'] as const;
type Section = typeof sections[number];
const sectionIcons: Record<Section, SymbolViewProps['name']> = {
  'Задачи': { ios: 'checkmark.square', android: 'task_alt', web: 'task_alt' },
  'Привычки': { ios: 'leaf', android: 'eco', web: 'eco' },
  'Focus Timer': { ios: 'timer', android: 'timer', web: 'timer' },
  'Дневник': { ios: 'book', android: 'menu_book', web: 'menu_book' },
  'Итоги дня': { ios: 'chart.bar', android: 'bar_chart', web: 'bar_chart' },
  'Обзоры': { ios: 'chart.pie', android: 'pie_chart', web: 'pie_chart' },
};

export default function MyDayScreen() {
    const ui = useInterfaceLanguage();
  const [day, setDay] = useState<Day>();
  const [selected, setSelected] = useState<string>();
  const [section, setSection] = useState<Section>('Задачи');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<Entry>();
  const [confirm, setConfirm] = useState<number>();
  const [category, setCategory] = useState<Category>('work');
  const [priority, setPriority] = useState<Priority>('normal');
  const [score, setScore] = useState(3);
  const [work, setWork] = useState('25');
  const [rest, setRest] = useState('5');
  const [timer, setTimer] = useState(makeTimer);
  const [now, setNow] = useState(Date.now);
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [overview, setOverview] = useState<Overview>();
  const [consent, setConsent] = useState(false);
  const [review, setReview] = useState('');
  const dateQuery = selected ? '?day=' + selected : '';
  const load = useCallback(async () => setDay(await wellnessApi<Day>('/planner/day' + dateQuery)), [dateQuery]);
  useFocusEffect(useCallback(() => {
    let active = true;
    void wellnessApi<Day>('/planner/day' + dateQuery).then((result) => { if (active) setDay(result); })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); });
    return () => { active = false; };
  }, [dateQuery]));
  useEffect(() => {
    if (section !== 'Обзоры') return;
    let active = true;
    void wellnessApi<Overview>('/planner/overview?period=' + period + (selected ? '&end=' + selected : ''))
      .then((result) => { if (active) setOverview(result); }).catch((reason: unknown) => { if (active) setError(messageOf(reason)); });
    return () => { active = false; };
  }, [section, period, selected]);
  useEffect(() => {
    if (timer.ends === null) return;
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [timer.ends]);
  const view = selected && selected !== day?.day ? undefined : day;
  const shownDate = selected ?? day?.day;
  const { tasks, completed, focus, habits } = dailyTotals(view);
  const left = secondsLeft(timer, now);

  async function run(action: () => Promise<void>, refresh = true) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try { await action(); if (refresh) await load(); } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); locked.current = false; }
  }
  async function save(content: Content, entry?: Entry, writeDay = view?.day) {
    if (!writeDay) return;
    await wellnessApi(entry ? '/planner/entries/' + entry.id : '/planner/entries', entry ? 'PUT' : 'POST',
      { day: writeDay, data: content, ...(entry ? { version: entry.version } : {}) });
  }
  function resetEditor() { setEditing(undefined); setTitle(''); setText(''); setConfirm(undefined); setError(''); }
  function changeDate(value: string) { resetEditor(); setSelected(value); setOverview(undefined); setReview(''); setConsent(false); }
  function edit(entry: Entry) {
    setEditing(entry);
    if (entry.data.kind === 'task') {
      setTitle(entry.data.title); setPriority(entry.data.priority); setCategory(entry.data.category);
    } else if (entry.data.kind === 'journal') setText(entry.data.text);
  }
  function finishTimer() {
    if (!view) return;
    const current = secondsLeft(timer, Date.now());
    const elapsed = Math.max(0, timer.duration - current);
    const minutes = Number(timer.phase === 'work' ? rest : work);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
      setError('Укажи длительность от 1 до 120 минут.'); return;
    }
    void run(async () => {
      if (timer.phase === 'work' && elapsed > 0) await save({ kind: 'focus', category, seconds: elapsed }, undefined, view.today);
      setTimer(makeTimer(timer.phase !== 'work', minutes));
    });
  }

  function generateReview(period: 'daily' | 'weekly', date: string) {
    void run(async () => {
      setReview('');
      const result = await wellnessApi<{ text: string }>(
        '/planner/' + period + '-review', 'POST',
        { consent: true, include_journal: true, end: date }, new AbortController().signal,
      );
      setReview(result.text);
    }, false);
  }
  return <SafeAreaView style={mainScreenStyles.safeArea} edges={['top', 'left', 'right']}>
    <ScreenBackdrop bottom />
    <KeyboardAvoidingView style={mainScreenStyles.column} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.shell} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.heading}>{ui.planner}</Text>
        <Reveal style={[styles.card, dayStyles.overview]}>
          <View style={styles.row}>
            <SymbolView name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }} tintColor={palette.accent} size={20} />
            <Text style={styles.title}>{shownDate ? displayDay(shownDate) : 'Загружаем дату…'}</Text>
          </View>
          <View style={styles.row}>
            <WellnessButton quiet title={ui.t("← Предыдущий день")} disabled={!view || busy} onPress={() => view && changeDate(changeDay(view.day, -1))} />
            <WellnessButton quiet title={ui.t("Следующий день →")} disabled={!view || busy} onPress={() => view && changeDate(changeDay(view.day, 1))} />
            {day && <WellnessButton quiet title={ui.t("Сегодня")} disabled={busy} onPress={() => changeDate(day.today)} />}
          </View>
          <Text style={styles.text}>Задачи выполнены · {completed} из {tasks.length}</Text>
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: Math.max(1, tasks.length), now: completed }}
            style={{ backgroundColor: palette.track, borderRadius: 6, height: 8 }}>
            <View style={{ backgroundColor: palette.accent, backgroundImage: primaryGradient, borderRadius: 6, height: 8, width: (tasks.length ? completed * 100 / tasks.length : 0) + '%' }} />
          </View>
        </Reveal>
        <View style={dayStyles.sections}>{sections.map((name) => <MotionPressable key={name} accessibilityRole="button"
          accessibilityState={{ selected: section === name, disabled: busy }} disabled={busy}
          style={[dayStyles.section, section === name && dayStyles.sectionActive]}
          onPress={() => { resetEditor(); setSection(name); }}>
          <SymbolView name={sectionIcons[name]} tintColor={section === name ? palette.text : palette.accent} size={20} />
          <Text style={dayStyles.sectionLabel}>{ui.t(name)}</Text>
        </MotionPressable>)}</View>
        {!view && !error && <Text style={styles.note}>{ui.t("Загружаем день…")}</Text>}
        {!!error && <View style={styles.card}><Text accessibilityRole="alert" style={styles.error}>{ui.t(error)}</Text>
          <WellnessButton quiet title={ui.t("Обновить данные")} disabled={busy} onPress={() => void run(load, false)} /></View>}
        {view && <Reveal key={section} style={styles.card}>
          <Text style={styles.title}>{ui.t(section)}</Text>
          {section === 'Задачи' && <>
            {tasks.length === 0 && <Text style={styles.note}>{ui.t("На этот день задач пока нет.")}</Text>}
            {tasks.map((entry) => {
              const task = entry.data;
              if (task.kind !== 'task') return null;
              return <View key={entry.id} style={[dayStyles.task, task.completed && dayStyles.taskDone]}>
                <MotionPressable accessibilityRole="checkbox" accessibilityState={{ checked: task.completed, disabled: busy }}
                  disabled={busy} accessibilityLabel={task.title} style={dayStyles.taskLabel}
                  onPress={() => void run(() => save({ ...task, completed: !task.completed }, entry))}>
                  <View style={[dayStyles.check, task.completed && dayStyles.checked]}>
                    {task.completed && <Reveal>
                      <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={16} tintColor={palette.text} />
                    </Reveal>}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.text, task.completed && dayStyles.doneLabel]}>{task.title}</Text>
                    <Text style={styles.note}>{priorities[task.priority]} приоритет</Text>
                  </View>
                </MotionPressable>
                <View style={styles.row}>
                  <WellnessButton quiet disabled={busy} title={ui.t("Редактировать")} onPress={() => edit(entry)} />
                  <WellnessButton quiet disabled={busy} title={confirm === entry.id ? 'Подтвердить удаление' : 'Удалить'} onPress={() => {
                    if (confirm !== entry.id) { setConfirm(entry.id); return; }
                    void run(async () => { await wellnessApi('/planner/entries/' + entry.id + '?version=' + entry.version, 'DELETE'); resetEditor(); });
                  }} />
                  {confirm === entry.id && <WellnessButton quiet title={ui.t("Отмена")} onPress={() => setConfirm(undefined)} />}
                </View>
              </View>;
            })}
            <WellnessInput accessibilityLabel={ui.t("Название задачи")} placeholder={ui.t("Название задачи")} maxLength={120} value={title} onChangeText={setTitle} />
            <View style={styles.row}>{(Object.keys(priorities) as Priority[]).map((key) => <WellnessButton key={key}
              title={priorities[key]} quiet={key !== priority} onPress={() => setPriority(key)} />)}</View>
            <View style={styles.row}>{(Object.keys(categories) as Category[]).map((key) => <WellnessButton key={key}
              title={categories[key]} quiet={key !== category} onPress={() => setCategory(key)} />)}</View>
            <WellnessButton disabled={busy || !title.trim()} title={ui.t(editing ? 'Сохранить задачу' : 'Добавить задачу')} onPress={() => void run(async () => {
              await save({ kind: 'task', title, priority, category, completed: editing?.data.kind === 'task' && editing.data.completed }, editing);
              resetEditor();
            })} />
          </>}
          {section === 'Привычки' && <>
            {view.habits.map((habit) => <View key={habit.id} style={styles.card}>
              <Text style={styles.title}>{habit.title}</Text>
              <Text style={styles.note}>Серия {habit.streak} дн. · Выполнение {habit.percent}% за последние 30 дней</Text>
              <Text style={styles.note}>Календарь · {habit.calendar.map((date) => date.slice(5)).join(', ') || 'Отметок пока нет'}</Text>
              <WellnessButton quiet title={habit.completed ? 'Снять отметку' : 'Отметить привычку'} disabled={busy || view.day > view.today}
                onPress={() => void run(() => wellnessApi('/planner/habits/' + habit.id + '/days/' + view.day, 'PUT', { completed: !habit.completed }))} />
            </View>)}
            <WellnessInput accessibilityLabel={ui.t("Название привычки")} placeholder={ui.t("Название привычки")} value={title} maxLength={120} onChangeText={setTitle} />
            <WellnessButton title={ui.t("Добавить привычку")} disabled={busy || !title.trim()} onPress={() => void run(async () => {
              await save({ kind: 'habit', title, category: 'health' }); setTitle('');
            })} />
          </>}
          {section === 'Focus Timer' && <>
            <ProgressRing progress={left / timer.duration} color="#55DCC2">
              <SymbolView name={sectionIcons['Focus Timer']} tintColor={palette.accent} size={24} />
              <Text style={dayStyles.timer}>{durationText(left)}</Text>
              <Text style={styles.note}>{ui.t(timer.phase === 'work' ? 'Фокус' : 'Перерыв')}</Text>
            </ProgressRing>
            <Text style={styles.note}>Фокус и перерыв в минутах</Text>
            <View style={styles.row}>
              <WellnessInput accessibilityLabel={ui.t("Минуты фокуса")} value={work} onChangeText={setWork} keyboardType="number-pad" maxLength={3} />
              <WellnessInput accessibilityLabel={ui.t("Минуты перерыва")} value={rest} onChangeText={setRest} keyboardType="number-pad" maxLength={3} />
              <WellnessButton title={timer.ends !== null && left > 0 ? 'Пауза' : left < timer.duration ? 'Продолжить' : 'Старт'}
                disabled={busy || left === 0} onPress={() => {
                  const instant = Date.now();
                  if (timer.ends !== null) { setTimer({ ...timer, ends: null, remaining: secondsLeft(timer, instant) }); return; }
                  const minutes = Number(timer.phase === 'work' ? work : rest);
                  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) { setError('Укажи время от 1 до 120 минут.'); return; }
                  const next = timer.remaining === timer.duration ? makeTimer(timer.phase === 'work', minutes) : timer;
                  setNow(instant); setTimer({ ...next, ends: instant + next.remaining * 1000 });
                }} />
              <WellnessButton quiet title={timer.phase === 'work' ? 'Завершить фокус' : 'Завершить перерыв'} disabled={busy || left === timer.duration}
                onPress={finishTimer} />
            </View>
            <Text style={styles.note}>История фокус-сессий за выбранный день</Text>
            {view.entries.filter(({ data }) => data.kind === 'focus').map(({ id, data }) => data.kind === 'focus' &&
              <Text key={id} style={styles.text}>{durationText(data.seconds)}</Text>)}
          </>}
          {section === 'Дневник' && <>
            <Text style={styles.note}>Записи доступны только твоему аккаунту.</Text>
            {view.entries.map((entry) => entry.data.kind === 'journal' && <View key={entry.id} style={styles.card}>
              <Text style={styles.text}>{entry.data.text}</Text>
              <WellnessButton quiet title="Редактировать запись" disabled={busy} onPress={() => edit(entry)} />
            </View>)}
            <WellnessInput accessibilityLabel={ui.t("Запись дневника")} placeholder={ui.t("Мои мысли…")} multiline value={text} onChangeText={setText} maxLength={12000} />
            <WellnessButton title={editing ? 'Сохранить запись' : 'Добавить запись'} disabled={busy || !text.trim()}
              onPress={() => void run(async () => { await save({ kind: 'journal', text }, editing); resetEditor(); })} />
          </>}
          {section === 'Итоги дня' && <>
            <Text style={styles.text}>Выполнено задач {completed} · Привычек {habits} · Фокус {Math.floor(focus / 60)} мин.</Text>
            {view.entries.map(({ data, id }) => data.kind === 'reflection' && <Text key={id} style={styles.text}>{data.score}/5 · {data.text}</Text>)}
            <Text style={styles.note}>Самооценка продуктивности</Text>
            <View style={styles.row}>{[1, 2, 3, 4, 5].map((value) => <WellnessButton key={value} quiet={value !== score}
              title={String(value)} onPress={() => setScore(value)} />)}</View>
            <WellnessInput accessibilityLabel="Личная заметка" placeholder="Личная заметка" multiline value={text} onChangeText={setText} maxLength={4000} />
            <WellnessButton title={ui.t("Сохранить итог")} disabled={busy} onPress={() => void run(async () => { await save({ kind: 'reflection', score, text }); setText(''); })} />
          </>}
          {section === 'Обзоры' && <>
            <View style={styles.row}><WellnessButton title={ui.t("Неделя")} quiet={period !== 'week'} onPress={() => { setOverview(undefined); setPeriod('week'); }} />
              <WellnessButton title={ui.t("Месяц")} quiet={period !== 'month'} onPress={() => { setOverview(undefined); setPeriod('month'); }} /></View>
            {overview && <>
              <Text style={styles.title}>Life Balance · выполненные задачи</Text>
              {(Object.keys(categories) as Category[]).map((key) => <Text key={key} style={styles.text}>{categories[key]} · {overview.balance[key]}</Text>)}
              <Text style={styles.note}>Достижения · {overview.days.filter((row) => row.tasks > 0 && row.tasks === row.done).length} дн. выполнены все задачи</Text>
              {overview.days.map((row) => <Text key={row.day} style={styles.text}>{row.day} · задачи {row.done}/{row.tasks} · привычки {row.habits} · {Math.floor(row.focus_seconds / 60)} мин.</Text>)}
            </>}
            {period === 'week' && <>
              <WellnessButton quiet title={consent ? 'Отозвать согласие' : 'Разрешить локальной модели обработать статистику и фрагменты дневника'} onPress={() => { setConsent(!consent); setReview(''); }} />
              {consent && <>
                <WellnessButton title={ui.t("AI-обзор дня")} disabled={busy} onPress={() => generateReview('daily', view.day)} />
                <WellnessButton title={ui.t("AI-обзор недели")} disabled={busy} onPress={() => generateReview('weekly', view.day)} />
              </>}
              {!!review && <Text style={styles.text}>{review}</Text>}
            </>}
          </>}
        </Reveal>}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const dayStyles = StyleSheet.create({
  overview: { backgroundColor: palette.emeraldDark, backgroundImage: 'linear-gradient(145deg, #193831, #15292B)' },
  sections: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  section: { flexBasis: '30%', flexGrow: 1, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 5,
    paddingHorizontal: 6, paddingVertical: 8, borderRadius: 13, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  sectionActive: { borderColor: palette.accent, backgroundColor: palette.emerald, backgroundImage: primaryGradient },
  sectionLabel: { color: palette.text, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  task: { backgroundColor: palette.surfaceRaised, borderRadius: 13, paddingHorizontal: 10, paddingBottom: 8, gap: 4 },
  taskDone: { backgroundColor: palette.emeraldDark },
  taskLabel: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingVertical: 6 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 1, borderColor: palette.muted, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: palette.accent, backgroundColor: palette.emerald, backgroundImage: primaryGradient },
  doneLabel: { color: palette.muted, textDecorationLine: 'line-through' },
  timer: { color: palette.text, fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
