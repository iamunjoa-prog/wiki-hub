import { useMemo, useState } from 'react'
import { TopBar } from '../components/AppShell'
import { ScheduleEmptyState, ScheduleNotice, ScheduleSourceActions } from '../components/ScheduleSource'
import { dayCount, diffWithPrev, isNewSlot, kindLabel, runRows, slotsOf, type Slot } from '../lib/btvRail'
import { defaultIndex, kstToday, md, monthGroups, monthKey, monthLabel, useSchedule } from '../lib/scheduleApi'
import { SLOT_ZONES, zoneLabel, type BtvLiveDay } from '../lib/scheduleLive'

const dowClass = (dow: string) => (dow === '일' ? 'sun' : dow === '토' ? 'sat' : '')

function SlotCard({ slot, isNew }: { slot: Slot; isNew: boolean }) {
  return (
    <li className={`rail-card k-${slot.kind}${slot.kind === 'target' ? ' targeted' : ''}`} title={slot.raw}>
      <span className="rail-order">{slot.order}</span>
      <div className="rail-body">
        {/* 타겟·매스는 색만으로 가리지 않도록 이름 위에 글자 배지로 먼저 보여 준다 */}
        <div className="rail-top">
          <span className={`rail-kind k-${slot.kind}`}>
            {kindLabel[slot.kind]}
            {slot.reach && ` · ${slot.reach}`}
          </span>
          {slot.kind === 'target' && <span className="rail-only">매스 미노출</span>}
          {isNew && <span className="rail-new">신규</span>}
        </div>
        <div className="rail-name">{slot.name}</div>
        {slot.period && (
          <div className="rail-meta">
            <span className="mono muted">{slot.period}</span>
          </div>
        )}
      </div>
    </li>
  )
}

/**
 * 기간 타임라인 — 행이 배너, 열이 날짜. 한 달치를 한 화면에 깔아
 * 겹침·종료일·공백을 한눈에 본다. 막대나 날짜 머리를 누르면 그 날로 이동한다.
 */
function Timeline({
  days,
  dayIndexes,
  index,
  onPick,
}: {
  days: BtvLiveDay[]
  dayIndexes: number[]
  index: number
  onPick: (i: number) => void
}) {
  const rows = useMemo(() => runRows(days, dayIndexes), [days, dayIndexes])
  const cols = `200px repeat(${dayIndexes.length}, minmax(16px, 1fr))`
  /** 선택한 날짜 열 — 모든 행에 세로선으로 깔아 그 날 무엇이 걸려 있는지 짚어준다 */
  const cursor = dayIndexes.indexOf(index)

  if (rows.length === 0) return <div className="btv-zone-empty">이 달에는 편성이 없습니다</div>

  return (
    <div className="btv-timeline">
      <div className="tl-row tl-head" style={{ gridTemplateColumns: cols }}>
        <span className="tl-name muted mono">배너 / 콘텐츠</span>
        {dayIndexes.map((di, col) => {
          const d = days[di]
          return (
            <button
              key={d.date}
              className={`tl-date${di === index ? ' on' : ''} ${dowClass(d.dow)}`}
              onClick={() => onPick(di)}
              title={`${md(d.date)} ${d.dow}`}
              style={{ gridColumn: col + 2 }}
            >
              {Number(d.date.slice(8))}
            </button>
          )
        })}
      </div>

      {rows.map((row) => (
        <div key={row.key} className={`tl-row z-${row.zone}`} style={{ gridTemplateColumns: cols }}>
          <span className="tl-name" title={row.kind === 'target' ? `[타겟] ${row.name}` : row.name}>
            <i className={`tl-dot z-${row.zone}`} aria-hidden />
            {row.kind === 'target' && <span className="tl-kind">타겟</span>}
            <span className="nav-ellipsis">{row.name}</span>
          </span>
          {cursor >= 0 && <i className="tl-cursor" style={{ gridColumn: cursor + 2 }} aria-hidden />}
          {row.runs.map((run) => (
            <button
              key={run.from}
              className={`tl-bar z-${row.zone}${row.kind === 'target' ? ' targeted' : ''}`}
              // 커서가 1행을 차지해 자동 배치되면 막대가 다음 줄로 밀린다 — 행을 못박는다
              style={{ gridColumn: `${run.from + 2} / ${run.to + 3}`, gridRow: 1 }}
              onClick={() => onPick(dayIndexes[run.from])}
              title={`${row.kind === 'target' ? '[타겟] ' : ''}${row.name} · ${md(days[dayIndexes[run.from]].date)}~${md(days[dayIndexes[run.to]].date)} (${
                run.to - run.from + 1
              }일)`}
            >
              <span className="tl-bar-days">
                {row.kind === 'target' ? `타겟 ${run.to - run.from + 1}일` : `${run.to - run.from + 1}일`}
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

export function BtvSchedule() {
  const state = useSchedule('btv')
  const [mode, setMode] = useState<'day' | 'span'>('day')

  return (
    <>
      <TopBar />
      <div className="content flush sheetzone btv-page">
        <div className="panel-head" style={{ background: 'var(--surface)', flex: 'none' }}>
          <span className="tag solid">Today B tv 스케줄링</span>
          <div className="btv-seg" style={{ marginLeft: 'auto' }}>
            <button className={mode === 'day' ? 'on' : ''} onClick={() => setMode('day')}>
              하루 레일
            </button>
            <button className={mode === 'span' ? 'on' : ''} onClick={() => setMode('span')}>
              기간 타임라인
            </button>
          </div>
          <ScheduleSourceActions state={state} />
        </div>
        <ScheduleNotice state={state} />

        {state.data && state.data.days.length > 0 ? (
          <BtvBody days={state.data.days} mode={mode} />
        ) : state.data ? (
          <div className="panel sched-state">원본 시트에 읽을 수 있는 날짜가 없습니다.</div>
        ) : (
          <ScheduleEmptyState state={state} />
        )}
      </div>
    </>
  )
}

function BtvBody({ days, mode }: { days: BtvLiveDay[]; mode: 'day' | 'span' }) {
  const today = kstToday()
  /** 고른 날짜 — 인덱스 대신 날짜로 들고 있어 새로고침으로 목록이 바뀌어도 같은 날을 지킨다 */
  const [picked, setPicked] = useState<string | null>(null)

  const dates = useMemo(() => days.map((d) => d.date), [days])
  const found = picked ? dates.indexOf(picked) : -1
  const index = found >= 0 ? found : defaultIndex(dates, today)
  const day = days[index]
  const month = monthKey(day.date)

  const diff = useMemo(() => diffWithPrev(days, index), [days, index])
  const groups = useMemo(() => monthGroups(dates), [dates])
  const visible = useMemo(
    () => days.map((d, i) => ({ d, i })).filter(({ d }) => monthKey(d.date) === month),
    [days, month],
  )
  const dayIndexes = useMemo(() => visible.map((v) => v.i), [visible])

  const zones = SLOT_ZONES.map((z) => ({ zone: z, slots: slotsOf(day, z) }))

  const pick = (i: number) => setPicked(days[i].date)

  return (
    <div className="btv-split">
      <aside className="btv-days">
        <div className="btv-month-row">
          {groups.map((g) => (
            <span key={g.year} className="btv-month-group">
              <span className="btv-year mono muted">{g.year}</span>
              {g.months.map((m) => (
                <button
                  key={m}
                  className={`chip${m === month ? ' on' : ''}`}
                  onClick={() => {
                    // 이번 달이면 오늘을, 다른 달이면 그 달 첫날을 연다
                    const first = days.findIndex((d) => monthKey(d.date) === m)
                    const todayIdx = dates.indexOf(today)
                    pick(todayIdx >= 0 && monthKey(today) === m ? todayIdx : first)
                  }}
                >
                  {monthLabel(m)}
                </button>
              ))}
            </span>
          ))}
        </div>
        <div className="btv-day-list">
          {visible.map(({ d, i }) => (
            <button
              key={d.date}
              className={`btv-day${i === index ? ' on' : ''}${dayCount(d) === 0 ? ' idle' : ''}`}
              onClick={() => pick(i)}
            >
              <span className="btv-day-date">
                {md(d.date)}
                <em className={dowClass(d.dow)}>{d.dow}</em>
              </span>
              {/* 개수로 읽히지 않게 막대 대신 편성된 구간만 점으로 짚는다 */}
              <span className="btv-day-bars" aria-hidden>
                {SLOT_ZONES.map((z) => slotsOf(d, z).length > 0 && <i key={z} className={`tl-dot z-${z}`} />)}
              </span>
              {d.date === today && <span className="btv-today">오늘</span>}
            </button>
          ))}
        </div>
      </aside>

      <section className="btv-rail">
        <header className="btv-rail-head">
          <div>
            <h1>
              {mode === 'day' ? (
                <>
                  {md(day.date)} <em>{day.dow}요일</em>
                  {day.date === today && <span className="tag solid">오늘</span>}
                </>
              ) : (
                <>
                  {monthLabel(month)} <em>{month.slice(0, 4)}년 편성 기간</em>
                </>
              )}
            </h1>
            <p className="mono muted">
              {mode === 'day'
                ? `${day.date.slice(0, 4)}년 · 이 날 홈 Today B tv 레일에 1번부터 왼쪽 → 오른쪽으로 넘겨가며 노출됩니다 · 타겟 배너는 대상 고객에게만 보입니다`
                : "가로는 날짜, 세로는 배너입니다. '타겟' 표시가 붙은 빗금 막대는 대상 고객에게만 보이는 타겟 배너입니다"}
            </p>
          </div>
        </header>

        {mode === 'span' ? (
          <Timeline days={days} dayIndexes={dayIndexes} index={index} onPick={pick} />
        ) : (
          <>
            {diff.removed.length > 0 && (
              <div className="btv-ended">
                <span className="label">전일 종료</span>
                {diff.removed.map((r) => (
                  <span key={r} className="tag wait">
                    {r}
                  </span>
                ))}
              </div>
            )}

            {/* 실제 레일이 좌→우로 넘어가므로 화면도 앞 배너 | 콘텐츠 | 뒤 배너 3열로 눕힌다 */}
            <div className="btv-lanes">
              {zones.map(({ zone, slots }) => (
                <div key={zone} className={`btv-lane z-${zone}`}>
                  <div className="btv-zone-head">
                    <span className="label strong">{zoneLabel[zone]}</span>
                  </div>
                  {slots.length === 0 ? (
                    <div className="btv-zone-empty">편성 없음</div>
                  ) : (
                    <ol className="rail-cards lane">
                      {slots.map((s) => (
                        <SlotCard key={`${zone}-${s.order}`} slot={s} isNew={isNewSlot(diff.added, s)} />
                      ))}
                    </ol>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
