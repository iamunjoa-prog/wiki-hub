import { useMemo, useRef, useState, type ReactNode } from 'react'
import { diffLines, diffWordsWithSpace } from 'diff'

type Row = { left: string | null; right: string | null; kind: 'ctx' | 'add' | 'del' }

function buildRows(before: string, after: string): Row[] {
  const rows: Row[] = []
  const parts = diffLines(before, after)

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const lines = part.value.replace(/\n$/, '').split('\n')

    if (part.removed && parts[i + 1]?.added) {
      const nextLines = parts[i + 1].value.replace(/\n$/, '').split('\n')
      const max = Math.max(lines.length, nextLines.length)
      for (let j = 0; j < max; j++) {
        rows.push({
          left: lines[j] ?? null,
          right: nextLines[j] ?? null,
          kind: lines[j] === nextLines[j] ? 'ctx' : 'add',
        })
      }
      i++
      continue
    }

    for (const line of lines) {
      if (part.added) rows.push({ left: null, right: line, kind: 'add' })
      else if (part.removed) rows.push({ left: line, right: null, kind: 'del' })
      else rows.push({ left: line, right: line, kind: 'ctx' })
    }
  }
  return rows
}

export function diffStats(before: string, after: string) {
  const parts = diffLines(before, after)
  let added = 0
  let removed = 0
  for (const p of parts) {
    const count = p.value.replace(/\n$/, '').split('\n').length
    if (p.added) added += count
    if (p.removed) removed += count
  }
  return { added, removed, changed: added + removed > 0 }
}

export function DiffView({
  before,
  after,
  leftLabel,
  rightLabel,
  mode = 'split',
}: {
  before: string
  after: string
  leftLabel: string
  rightLabel: string
  mode?: 'split' | 'inline'
}) {
  const rows = useMemo(() => buildRows(before, after), [before, after])

  if (mode === 'inline') {
    return (
      <div className="panel" style={{ maxHeight: 360, overflow: 'auto' }}>
        {rows.map((r, i) => {
          if (r.kind === 'ctx')
            return (
              <div key={i} className="diff-line ctx">
                {r.left}
              </div>
            )
          return (
            <div key={i}>
              {r.left !== null && <div className="diff-line del">- {r.left}</div>}
              {r.right !== null && <div className="diff-line add">+ {r.right}</div>}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="diff-split" style={{ maxHeight: 360, overflow: 'auto' }}>
      <div className="diff-col">
        <div className="h label">{leftLabel}</div>
        {rows.map((r, i) => (
          <div
            key={i}
            className={`diff-line ${r.left === null ? 'pad' : r.kind === 'ctx' ? 'ctx' : 'del'}`}
          >
            {r.left ?? ''}
          </div>
        ))}
      </div>
      <div className="diff-col">
        <div className="h label strong">{rightLabel}</div>
        {rows.map((r, i) => (
          <div
            key={i}
            className={`diff-line ${r.right === null ? 'pad' : r.kind === 'ctx' ? 'ctx' : 'add'}`}
          >
            {r.right ?? ''}
          </div>
        ))}
      </div>
    </div>
  )
}

/** 바뀐 곳 앞뒤로 남기는 줄 수 */
const CONTEXT = 2

const lineOf = (r: Row) => r.right ?? r.left ?? ''

/** 바뀐 줄 근처만 묶은 구간 — 가까운 구간은 하나로 합친다 */
function hunksOf(rows: Row[]) {
  const hunks: { start: number; end: number; first: number }[] = []
  rows.forEach((r, i) => {
    if (r.left === r.right) return
    const start = Math.max(0, i - CONTEXT)
    const end = Math.min(rows.length - 1, i + CONTEXT)
    const last = hunks[hunks.length - 1]
    if (last && start <= last.end + 2) last.end = end
    else hunks.push({ start, end, first: i })
  })
  return hunks
}

function headingAbove(rows: Row[], at: number) {
  for (let i = at; i >= 0; i--) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(lineOf(rows[i]))
    if (m) return m[1]
  }
  return '문서 첫머리'
}

/** 긴 표 가운데가 바뀌면 열 이름이 안 보인다 — 구간 밖에 있는 표 머리 줄 */
function tableHeadAbove(rows: Row[], first: number, start: number) {
  const isRow = (i: number) => lineOf(rows[i]).trimStart().startsWith('|')
  if (!isRow(first)) return null
  let i = first
  while (i > 0 && isRow(i - 1)) i--
  return i < start ? rows[i] : null
}

/** 긴 줄(표 행) 안에서 달라진 낱말만 칠한다 — 거의 다 다른 줄은 칠하지 않는다 */
function markWords(left: string, right: string): [ReactNode, ReactNode] {
  const parts = diffWordsWithSpace(left, right)
  const same = parts.reduce((n, p) => (p.added || p.removed ? n : n + p.value.length), 0)
  if (same < Math.max(left.length, right.length) * 0.3) return [left, right]
  const side = (skip: 'added' | 'removed') =>
    parts.filter((p) => !p[skip]).map((p, i) => (p.added || p.removed ? <mark key={i}>{p.value}</mark> : p.value))
  return [side('added'), side('removed')]
}

function PairRow({ row }: { row: Row }) {
  const changed = row.left !== row.right
  const [left, right] = changed && row.left !== null && row.right !== null ? markWords(row.left, row.right) : [row.left, row.right]
  const kind = (text: string | null, on: 'del' | 'add') => (text === null ? 'pad' : changed ? on : 'ctx')
  return (
    <div className="chg-row">
      <div className={`diff-line ${kind(row.left, 'del')}`}>{left}</div>
      <div className={`diff-line ${kind(row.right, 'add')}`}>{right}</div>
    </div>
  )
}

const withEnd = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\n*$/, '\n')

/** 승인용 이전/수정 비교 — 바뀐 곳만 펼치고 좌우 줄 높이를 맞춘다. 좁으면 위아래로 쌓인다 */
export function ChangedBlocks({ before, after }: { before: string; after: string }) {
  const rows = useMemo(() => buildRows(withEnd(before), withEnd(after)), [before, after])
  const hunks = useMemo(() => hunksOf(rows), [rows])
  const [opened, setOpened] = useState<number[]>([])
  const refs = useRef<(HTMLElement | null)[]>([])

  const gap = (from: number, to: number) => {
    if (to <= from) return null
    if (!opened.includes(from))
      return (
        <button className="chg-gap" onClick={() => setOpened((o) => [...o, from])}>
          ⋯ 바뀌지 않은 {to - from}줄 보기
        </button>
      )
    return (
      <div className="chg-hunk">
        {rows.slice(from, to).map((r, i) => (
          <PairRow key={i} row={r} />
        ))}
      </div>
    )
  }

  return (
    <div className="chg">
      {hunks.length > 1 && (
        <div className="chg-nav">
          <span className="label strong">바뀐 곳 {hunks.length}군데</span>
          {hunks.map((h, i) => (
            <button key={h.start} className="btn sm" onClick={() => refs.current[i]?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
              {i + 1}. {headingAbove(rows, h.first)}
            </button>
          ))}
        </div>
      )}
      {hunks.map((h, i) => {
        const head = tableHeadAbove(rows, h.first, h.start)
        return (
          <div key={h.start} className="chg">
            {gap(i === 0 ? 0 : hunks[i - 1].end + 1, h.start)}
            <section
              className="chg-hunk"
              ref={(el) => {
                refs.current[i] = el
              }}
            >
              <div className="chg-title label strong">
                바뀐 곳 {i + 1}/{hunks.length} · {headingAbove(rows, h.first)}
              </div>
              <div className="chg-row chg-sides">
                <div className="label">이전</div>
                <div className="label strong">수정</div>
              </div>
              {head && (
                <>
                  <PairRow row={head} />
                  <div className="chg-skip">⋯ 표 중간 줄 생략</div>
                </>
              )}
              {rows.slice(h.start, h.end + 1).map((r, j) => (
                <PairRow key={j} row={r} />
              ))}
            </section>
          </div>
        )
      })}
      {hunks.length > 0 && gap(hunks[hunks.length - 1].end + 1, rows.length)}
    </div>
  )
}
