import { useInterfaceLanguage } from '../interface-language'
import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChartBar, ChartPie, Check, Leaf, ListChecks, Timer } from 'lucide-react'
import { categories, priorities, changeDay, dailyTotals, displayDay, durationText, makeTimer, secondsLeft } from '../../../shared/planner'
import type { Category, Content, Day, Entry, Overview, Priority } from '../../../shared/planner'
import type { Api } from './WellnessPanel'
import ProgressRing from './ProgressRing'

const panels = ['Задачи', 'Привычки', 'Focus Timer', 'Дневник', 'Итоги дня', 'Обзоры'] as const
const icons = [ListChecks, Leaf, Timer, BookOpen, ChartBar, ChartPie] as const
type Panel = typeof panels[number]

export default function PlannerPanel({ api }: { api: Api }) {
  const ui = useInterfaceLanguage()
  const [selected, setSelected] = useState('')
  const [value, setValue] = useState<Day>()
  const [panel, setPanel] = useState<Panel>('Задачи')
  const [entry, setEntry] = useState<Entry>()
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [score, setScore] = useState(3)
  const [priority, setPriority] = useState<Priority>('normal')
  const [category, setCategory] = useState<Category>('work')
  const [confirm, setConfirm] = useState<number>()
  const [period, setPeriod] = useState<'week' | 'month'>('week')
  const [overview, setOverview] = useState<Overview>()
  const [review, setReview] = useState('')
  const [consent, setConsent] = useState(false)
  const [work, setWork] = useState(25)
  const [rest, setRest] = useState(5)
  const [timer, setTimer] = useState(makeTimer)
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const url = '/planner/day' + (selected ? '?day=' + selected : '')
  useEffect(() => {
    let active = true
    void api<Day>(url).then((result) => { if (active) setValue(result) })
      .catch((reason: unknown) => { if (active) setError(String(reason instanceof Error ? reason.message : reason)) })
    return () => { active = false }
  }, [api, url])
  useEffect(() => {
    if (panel !== 'Обзоры') return
    let active = true
    void api<Overview>(`/planner/overview?period=${period}${selected ? '&end=' + selected : ''}`).then((result) => {
      if (active) setOverview(result)
    }).catch((reason: unknown) => { if (active) setError(String(reason instanceof Error ? reason.message : reason)) })
    return () => { active = false }
  }, [api, panel, period, selected])
  useEffect(() => {
    if (timer.ends === null) return
    const interval = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(interval)
  }, [timer.ends])
  const day = selected && selected !== value?.day ? undefined : value
  const shownDate = selected || value?.day
  const { tasks, completed, focus, habits } = dailyTotals(day)
  const left = secondsLeft(timer, now)
  function reset() { setEntry(undefined); setTitle(''); setText(''); setConfirm(undefined); setError('') }
  function openDate(date: string) { setSelected(date); reset(); setOverview(undefined); setReview(''); setConsent(false) }
  async function action(work: () => Promise<void>, reload = true) {
    if (locked.current) return
    locked.current = true; setBusy(true); setError('')
    try { await work(); if (reload) setValue(await api<Day>(url)) }
    catch (reason) { setError(String(reason instanceof Error ? reason.message : reason)) }
    finally { locked.current = false; setBusy(false) }
  }
  async function save(data: Content, current?: Entry, date = day?.day) {
    if (date) await api(current ? '/planner/entries/' + current.id : '/planner/entries', current ? 'PUT' : 'POST',
      { day: date, data, ...(current ? { version: current.version } : {}) })
  }
  function edit(current: Entry) {
    setEntry(current)
    if (current.data.kind === 'task') {
      setPriority(current.data.priority); setCategory(current.data.category); setTitle(current.data.title)
    } else if (current.data.kind === 'journal') setText(current.data.text)
  }
  function switchTimer() {
    const instant = Date.now()
    if (timer.ends !== null) { setTimer({ ...timer, ends: null, remaining: secondsLeft(timer, instant) }); return }
    const minutes = timer.phase === 'work' ? work : rest
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) { setError('Укажи время от 1 до 120 минут.'); return }
    const next = timer.remaining === timer.duration ? makeTimer(timer.phase === 'work', minutes) : timer
    setNow(instant); setTimer({ ...next, ends: instant + next.remaining * 1000 })
  }
  return <>
    <h1>{ui.planner}</h1>
    <section className="wellness-card sh-mint">
      <h2>{shownDate ? displayDay(shownDate) : 'Загружаем дату…'}</h2>
      <div className="wellness-tabs">
        <button className="secondary-button" type="button" disabled={!day || busy} onClick={() => day && openDate(changeDay(day.day, -1))}>{ui.t("← Предыдущий")}</button>
        <button className="secondary-button" type="button" disabled={!day || busy} onClick={() => day && openDate(changeDay(day.day, 1))}>{ui.t("Следующий →")}</button>
        {value && <button type="button" className="secondary-button" disabled={busy} onClick={() => openDate(value.today)}>{ui.t("Сегодня")}</button>}
      </div>
      <label>Задачи выполнены · {completed} из {tasks.length}
        <progress value={completed} max={Math.max(1, tasks.length)} />
      </label>
    </section>
    <nav className="wellness-tabs sh-plan-nav" aria-label="Разделы планировщика">
      {panels.map((label, index) => {
        const Icon = icons[index]
        return <button type="button" key={label} className="secondary-button" disabled={busy} aria-pressed={panel === label}
          onClick={() => { reset(); setPanel(label) }}><Icon size={19} aria-hidden="true" />{ui.t(label)}</button>
      })}
    </nav>
    {error && <p className="error-message" role="alert">{error} <button className="secondary-button" type="button" onClick={() => void action(async () => {})}>{ui.t("Обновить данные")}</button></p>}
    {!day && !error && <p role="status">{ui.t("Загружаем день…")}</p>}
    {day && <section className="wellness-card" key={panel}>
      <h2>{ui.t(panel)}</h2>
      {panel === 'Задачи' && <>
        {!tasks.length && <p>{ui.t("На этот день задач пока нет.")}</p>}
        {tasks.map((task) => {
          const data = task.data
          if (data.kind !== 'task') return null
          return <article key={task.id} className="sh-item">
            <label className="sh-check sh-task"><input type="checkbox" checked={data.completed} disabled={busy}
              onChange={(event) => void action(() => save({ ...data, completed: event.target.checked }, task))} />
              <Check className="sh-task-tick" size={16} aria-hidden="true" /><span className="sh-task-title">{data.title}</span></label>
            <p>{priorities[data.priority]} приоритет · {categories[data.category]}</p>
            <div className="wellness-tabs">
              <button type="button" className="secondary-button" disabled={busy} onClick={() => edit(task)}>{ui.t("Редактировать")}</button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => {
                if (confirm !== task.id) { setConfirm(task.id); return }
                void action(async () => { await api('/planner/entries/' + task.id + '?version=' + task.version, 'DELETE'); reset() })
              }}>{confirm === task.id ? 'Подтвердить удаление' : 'Удалить'}</button>
              {confirm === task.id && <button type="button" className="secondary-button" onClick={() => setConfirm(undefined)}>{ui.t("Отмена")}</button>}
            </div>
          </article>
        })}
        <form onSubmit={(event) => { event.preventDefault(); void action(async () => {
          await save({ kind: 'task', title, priority, category, completed: entry?.data.kind === 'task' && entry.data.completed }, entry); reset()
        }) }}>
          <label>{ui.t("Название задачи")}<input required value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} /></label>
          <div className="sh-fields">
            <label>Приоритет<select value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>
              {Object.entries(priorities).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label>Категория<select value={category} onChange={(event) => setCategory(event.target.value as Category)}>
              {Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          </div>
          <button className="primary-button" disabled={busy || !title.trim()}>{entry ? 'Сохранить задачу' : 'Добавить задачу'}</button>
        </form>
      </>}
      {panel === 'Привычки' && <>
        {day.habits.map((habit) => <article key={habit.id} className="sh-item">
          <label className="sh-check"><input type="checkbox" checked={habit.completed} disabled={busy || day.day > day.today} onChange={(event) =>
            void action(() => api('/planner/habits/' + habit.id + '/days/' + day.day, 'PUT', { completed: event.target.checked }))} /> {habit.title}</label>
          <p>Серия {habit.streak} дн. · Выполнение {habit.percent}%</p>
          <p>Календарь · {habit.calendar.map((date) => date.slice(5)).join(', ') || 'Отметок пока нет'}</p>
        </article>)}
        <form onSubmit={(event) => { event.preventDefault(); void action(async () => { await save({ kind: 'habit', title, category: 'health' }); setTitle('') }) }}>
          <label>{ui.t("Название привычки")}<input required value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} /></label>
          <button className="primary-button" disabled={busy || !title.trim()}>{ui.t("Добавить привычку")}</button>
        </form>
      </>}
      {panel === 'Focus Timer' && <>
        <ProgressRing progress={100 * left / timer.duration} label={ui.t(timer.phase === 'work' ? 'Фокус' : 'Перерыв')}>
          <Timer size={22} aria-hidden="true" />
          <strong>{durationText(left)}</strong>
          <span>{ui.t(timer.phase === 'work' ? 'Фокус' : 'Перерыв')}</span>
        </ProgressRing>
        <div className="sh-fields">
          <label>{ui.t("Минуты фокуса")}<input type="number" min={1} max={120} value={work} onChange={(event) => setWork(Number(event.target.value))} /></label>
          <label>{ui.t("Минуты перерыва")}<input type="number" min={1} max={120} value={rest} onChange={(event) => setRest(Number(event.target.value))} /></label>
        </div>
        <div className="wellness-tabs">
          <button type="button" className="primary-button" disabled={busy || !left} onClick={switchTimer}>{timer.ends !== null ? 'Пауза' : left < timer.duration ? 'Продолжить' : 'Старт'}</button>
          <button type="button" className="secondary-button" disabled={busy || left === timer.duration} onClick={() => {
            const next = timer.phase === 'work' ? rest : work
            if (!Number.isInteger(next) || next < 1 || next > 120) { setError('Укажи время от 1 до 120 минут.'); return }
            const elapsed = timer.duration - secondsLeft(timer, Date.now())
            void action(async () => {
              if (timer.phase === 'work' && elapsed > 0) await save({ kind: 'focus', category, seconds: elapsed }, undefined, day.today)
              setTimer(makeTimer(timer.phase === 'rest', next))
            })
          }}>{timer.phase === 'work' ? 'Завершить фокус' : 'Завершить перерыв'}</button>
        </div>
        <h3>{ui.t("История фокус-сессий")}</h3>
        {day.entries.map(({ id, data }) => data.kind === 'focus' && <p key={id}>{durationText(data.seconds)}</p>)}
      </>}
      {panel === 'Дневник' && <>
        <p>Записи доступны только твоему аккаунту.</p>
        {day.entries.map((current) => current.data.kind === 'journal' && <article key={current.id} className="sh-item">
          <p>{current.data.text}</p><button type="button" className="secondary-button" disabled={busy} onClick={() => edit(current)}>Редактировать запись</button>
        </article>)}
        <form onSubmit={(event) => { event.preventDefault(); void action(async () => { await save({ kind: 'journal', text }, entry); reset() }) }}>
          <label>{ui.t("Запись дневника")}<textarea required value={text} onChange={(event) => setText(event.target.value)} maxLength={12000} /></label>
          <button className="primary-button" disabled={busy || !text.trim()}>{entry ? 'Сохранить запись' : 'Добавить запись'}</button>
        </form>
      </>}
      {panel === 'Итоги дня' && <>
        <p>Выполнено задач {completed} · Привычек {habits} · Фокус {Math.floor(focus / 60)} мин.</p>
        {day.entries.map(({ id, data }) => data.kind === 'reflection' && <p key={id}>{data.score}/5 · {data.text}</p>)}
        <form onSubmit={(event) => { event.preventDefault(); void action(async () => { await save({ kind: 'reflection', score, text }); setText('') }) }}>
          <label>Самооценка продуктивности<select value={score} onChange={(event) => setScore(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}
          </select></label>
          <label>Личная заметка<textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={4000} /></label>
          <button className="primary-button" disabled={busy}>{ui.t("Сохранить итог")}</button>
        </form>
      </>}
      {panel === 'Обзоры' && <>
        <div className="wellness-tabs">
          {([['week', 'Неделя'], ['month', 'Месяц']] as const).map(([id, label]) => <button key={id} type="button"
            className="secondary-button" aria-pressed={id === period} onClick={() => { if (id !== period) { setOverview(undefined); setPeriod(id) } }}>{label}</button>)}
        </div>
        {overview && <>
          <h3>Life Balance · выполненные задачи</h3>
          {Object.entries(categories).map(([id, label]) => <p key={id}>{label} · {overview.balance[id as Category]}</p>)}
          <p>Достижения · {overview.days.filter((row) => row.tasks > 0 && row.tasks === row.done).length} дн. выполнены все задачи</p>
          {overview.days.map((row) => <p key={row.day}>{displayDay(row.day)} · задачи {row.done}/{row.tasks} · привычки {row.habits} · {Math.floor(row.focus_seconds / 60)} мин.</p>)}
        </>}
        {period === 'week' && <>
          <label className="sh-check"><input type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); setReview('') }} />{ui.t("Разрешить локальной модели обработать статистику и фрагменты дневника")}</label>
          {consent && (['daily', 'weekly'] as const).map((period) => <button key={period} type="button" className="secondary-button" disabled={busy} onClick={() =>
            void action(async () => {
              setReview('')
              setReview((await api<{ text: string }>('/planner/' + period + '-review', 'POST', { consent: true, include_journal: true, end: day.day })).text)
            }, false)}>{ui.t(period === 'daily' ? 'AI-обзор дня' : 'AI-обзор недели')}</button>)}
          {review && <p role="status">{review}</p>}
        </>}
      </>}
    </section>}
  </>
}
