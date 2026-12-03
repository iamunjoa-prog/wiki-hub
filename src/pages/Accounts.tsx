import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { TopBar } from '../components/AppShell'
import { useAuth } from '../components/AuthGate'
import { ApiError, createUser, decideSignup, listAccounts, updateUser, type HubAccount } from '../lib/auth'
import type { Role } from '../types'

/** 임시 비밀번호는 한 번만 보여 준다 — 저장소에는 해시만 남아 다시 볼 수 없다 */
interface Issued {
  loginId: string
  name: string
  password: string
}

/** 서버 상한과 같게 — 넘기 전에 화면에서 막는다 */
const MAX_REJECT_REASON = 100
const MAX_REAL_NAME = 30
const TEAM_LIST_ID = 'account-teams'

/** 관리자가 알아보는 이름 — 가입 신청 계정은 실명, 예전 계정은 name */
const whoOf = (u: HubAccount) => u.realName || u.name

/** 신청일 — 관리자 PC 시간대로 MM.DD HH:mm */
function shortDate(iso?: string): string {
  const d = new Date(iso ?? '')
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 계정 관리 — 가입 신청을 승인·반려하고, 계정의 권한·사용 상태·비밀번호를 관리한다. 직접 발급도 남겨 둔다 */
export function Accounts() {
  const { user, refresh } = useAuth()
  const [users, setUsers] = useState<HubAccount[] | null>(null)
  const [teams, setTeams] = useState<string[]>([])
  const [error, setError] = useState('')
  const [issued, setIssued] = useState<Issued | null>(null)
  /** 승인·반려를 마친 뒤 초록 상자에 띄우는 문장 */
  const [done, setDone] = useState('')
  /** 이름·팀을 고치는 중인 계정 */
  const [editing, setEditing] = useState<{ loginId: string; name: string; team: string } | null>(null)
  /** 반려 사유를 적는 중인 신청 */
  const [rejecting, setRejecting] = useState<{ loginId: string; reason: string } | null>(null)
  const [deciding, setDeciding] = useState<string | null>(null)

  const [loginId, setLoginId] = useState('')
  const [name, setName] = useState('')
  const [realName, setRealName] = useState('')
  const [team, setTeam] = useState('')
  const [role, setRole] = useState<Role>('member')
  const [busy, setBusy] = useState(false)
  /** 엑셀 명단을 붙여넣어 여러 명을 한 번에 발급하는 화면 */
  const [bulk, setBulk] = useState(false)

  const load = useCallback(() => {
    setError('')
    listAccounts()
      .then((r) => {
        setUsers(r.users)
        setTeams(r.teams ?? [])
      })
      .catch((err: Error) => setError(err.message))
  }, [])

  useEffect(() => {
    if (user?.role === 'admin') load()
  }, [user?.role, load])

  if (user?.role !== 'admin') return <Navigate to="/" replace />

  const replace = (u: HubAccount) => setUsers((prev) => prev?.map((x) => (x.loginId === u.loginId ? u : x)) ?? [u])

  const pending = (users ?? [])
    .filter((u) => u.approval === 'pending')
    .sort((a, b) => (a.requestedAt ?? '').localeCompare(b.requestedAt ?? ''))
  const rejected = (users ?? []).filter((u) => u.approval === 'rejected')
  const active = (users ?? []).filter((u) => !u.approval)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    createUser({ loginId: loginId.trim(), name: name.trim(), team: team.trim(), role, realName: realName.trim() || undefined })
      .then((res) => {
        setUsers((prev) => [...(prev ?? []), res.user])
        setIssued({ loginId: res.user.loginId, name: whoOf(res.user), password: res.tempPassword })
        setLoginId('')
        setName('')
        setRealName('')
        setTeam('')
        setRole('member')
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }

  const patch = (u: HubAccount, change: Parameters<typeof updateUser>[1], confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return
    setError('')
    return updateUser(u.loginId, change)
      .then((res) => {
        replace(res.user)
        if (res.tempPassword) setIssued({ loginId: res.user.loginId, name: whoOf(res.user), password: res.tempPassword })
        // 내 이름·팀을 고쳤으면 사이드바·작성자 표시도 새 정보로 바꾼다
        if (res.user.loginId === user.loginId) refresh()
        return true
      })
      .catch((err: Error) => {
        setError(err.message)
        return false
      })
  }

  const saveEdit = (u: HubAccount) => {
    if (!editing || !editing.name.trim()) return
    // 가입 신청 계정의 공개 이름은 서버가 팀 이름으로 맞춘다 — 여기서 고치는 이름은 실명이다
    const change = u.realName
      ? { realName: editing.name.trim(), team: editing.team.trim() }
      : { name: editing.name.trim(), team: editing.team.trim() }
    patch(u, change)?.then((ok) => ok && setEditing(null))
  }

  const decide = (u: HubAccount, decision: 'approve' | 'reject') => {
    if (
      decision === 'approve' &&
      !window.confirm(`${whoOf(u)}(${u.team}) 님의 가입을 승인할까요? 승인하면 바로 로그인할 수 있습니다.`)
    ) {
      return
    }
    setError('')
    setDone('')
    setDeciding(u.loginId)
    decideSignup(u.loginId, decision, rejecting?.loginId === u.loginId ? rejecting.reason.trim() : undefined)
      .then((res) => {
        replace(res.user)
        setRejecting(null)
        setDone(
          decision === 'approve'
            ? `${whoOf(u)} 님의 가입을 승인했습니다. 본인에게 이제 로그인할 수 있다고 알려 주세요.`
            : `${whoOf(u)} 님의 가입 신청을 반려했습니다. 이 기록은 14일 뒤 지워집니다.`,
        )
        // 사이드바 계정 관리 배지 수를 맞춘다
        refresh()
      })
      .catch((err: Error) => {
        setError(err.message)
        // 다른 관리자가 먼저 처리했으면 목록이 낡은 것이다
        if (err instanceof ApiError && err.code === 'not-pending') load()
      })
      .finally(() => setDeciding(null))
  }

  return (
    <>
      <TopBar />
      <div className="content flush">
        <div className="panel-head">
          <span className="label strong">계정 관리</span>
          <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
            {users ? `${active.length}명` : ''}
          </span>
          <button
            className="btn sm"
            onClick={() => {
              load()
              refresh()
            }}
          >
            새로고침
          </button>
        </div>

        <datalist id={TEAM_LIST_ID}>
          {teams.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {pending.length > 0 && (
          <div className="account-requests">
            <div className="account-requests-head">
              <strong>가입 신청 {pending.length}건</strong>
              <span className="muted">
                본인이 맞는지 확인한 뒤 승인해 주세요. 승인하면 실무자 권한으로 바로 로그인할 수 있습니다.
              </span>
            </div>
            {pending.map((u) => (
              <div key={u.loginId} className="row account-row">
                <span className="grow" style={{ whiteSpace: 'normal' }}>
                  {whoOf(u)}{' '}
                  <span className="muted">
                    · {u.team || '소속 미등록'} · {u.loginId} · {shortDate(u.requestedAt)}
                  </span>
                </span>
                <span className="tag wait">대기 중</span>
                <button className="btn sm primary" disabled={deciding !== null} onClick={() => decide(u, 'approve')}>
                  승인
                </button>
                <button
                  className="btn sm"
                  disabled={deciding !== null || rejecting?.loginId === u.loginId}
                  onClick={() => setRejecting({ loginId: u.loginId, reason: '' })}
                >
                  반려
                </button>
                {rejecting?.loginId === u.loginId && (
                  <span className="account-reject">
                    <input
                      className="field"
                      value={rejecting.reason}
                      maxLength={MAX_REJECT_REASON}
                      onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })}
                      onKeyDown={(e) => e.key === 'Enter' && decide(u, 'reject')}
                      placeholder="반려 사유 (선택, 신청한 사람에게 보입니다)"
                      aria-label="반려 사유"
                      autoFocus
                    />
                    <button className="btn sm danger" disabled={deciding !== null} onClick={() => decide(u, 'reject')}>
                      반려하기
                    </button>
                    <button className="btn sm" onClick={() => setRejecting(null)}>
                      취소
                    </button>
                    <span className="muted">
                      다른 사람의 이름이나 연락처는 쓰지 마세요. ({rejecting.reason.length}/{MAX_REJECT_REASON})
                    </span>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {done && (
          <div className="account-issued">
            <div>{done}</div>
            <button className="btn sm" onClick={() => setDone('')}>
              닫기
            </button>
          </div>
        )}

        {issued && (
          <div className="account-issued">
            <div>
              <strong>{issued.name}</strong> ({issued.loginId}) 임시 비밀번호: <code>{issued.password}</code>
            </div>
            <div className="muted">
              지금만 보입니다. 담당자에게 아이디와 함께 전달해 주세요. 첫 로그인 때 새 비밀번호로 바꾸게 됩니다.
            </div>
            <button className="btn sm" onClick={() => setIssued(null)}>
              닫기
            </button>
          </div>
        )}

        {error && <div className="account-error">{error}</div>}

        <div>
          {users === null && !error && <div className="row muted">불러오는 중…</div>}
          {active.map((u) => {
            const self = u.loginId === user.loginId
            return (
              <div key={u.loginId} className="row account-row">
                {editing?.loginId === u.loginId ? (
                  <span className="grow account-edit">
                    <input
                      className="field"
                      value={editing.name}
                      maxLength={u.realName ? MAX_REAL_NAME : undefined}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      placeholder={u.realName ? '실명' : '이름'}
                      aria-label={u.realName ? '실명' : '이름'}
                      autoFocus
                    />
                    <input
                      className="field"
                      value={editing.team}
                      list={TEAM_LIST_ID}
                      onChange={(e) => setEditing({ ...editing, team: e.target.value })}
                      onKeyDown={(e) => e.key === 'Enter' && saveEdit(u)}
                      placeholder="팀"
                      aria-label="팀"
                    />
                    <button className="btn sm primary" disabled={!editing.name.trim()} onClick={() => saveEdit(u)}>
                      저장
                    </button>
                    <button className="btn sm" onClick={() => setEditing(null)}>
                      취소
                    </button>
                  </span>
                ) : (
                  <span className="grow" style={{ whiteSpace: 'normal' }}>
                    <span style={{ color: u.disabled ? 'var(--muted)' : 'var(--text)' }}>
                      {whoOf(u)} <span className="muted">· {u.team || '소속 미등록'} · {u.loginId}</span>
                    </span>
                    <button
                      className="btn sm account-edit-btn"
                      onClick={() => setEditing({ loginId: u.loginId, name: whoOf(u), team: u.team })}
                    >
                      정보 수정
                    </button>
                  </span>
                )}
                {u.disabled ? (
                  <span className="tag no">사용 중지</span>
                ) : u.mustChangePassword ? (
                  <span className="tag wait">첫 로그인 전</span>
                ) : (
                  <span className="tag ok">사용 중</span>
                )}
                <select
                  className="field account-role"
                  value={u.role}
                  disabled={self}
                  onChange={(e) => patch(u, { role: e.target.value as Role })}
                  aria-label={`${whoOf(u)} 권한`}
                >
                  <option value="member">실무자</option>
                  <option value="admin">관리자</option>
                </select>
                <button
                  className="btn sm"
                  disabled={self}
                  onClick={() => patch(u, { resetPassword: true }, `${whoOf(u)}님의 비밀번호를 초기화할까요?`)}
                >
                  비밀번호 초기화
                </button>
                <button
                  className="btn sm"
                  disabled={self}
                  onClick={() =>
                    patch(
                      u,
                      { disabled: !u.disabled },
                      u.disabled ? undefined : `${whoOf(u)}님 계정의 사용을 중지할까요? 바로 로그아웃됩니다.`,
                    )
                  }
                >
                  {u.disabled ? '다시 사용' : '사용 중지'}
                </button>
              </div>
            )
          })}
        </div>

        {/* 반려 기록은 14일 뒤 서버가 지운다 — 다시 살리는 버튼은 두지 않는다(본인이 새로 신청) */}
        {rejected.length > 0 && (
          <details className="account-fold">
            <summary>반려된 신청 {rejected.length}건</summary>
            {rejected.map((u) => (
              <div key={u.loginId} className="row account-row">
                <span className="grow" style={{ whiteSpace: 'normal', color: 'var(--muted)' }}>
                  {whoOf(u)} · {u.team || '소속 미등록'} · {u.loginId} · {shortDate(u.decidedAt)} 반려
                </span>
                <span className="tag no">반려</span>
                <span className="account-reason muted">
                  {u.rejectReason ? `사유: ${u.rejectReason}` : '사유 없음'} · 14일 뒤 기록이 지워지고 아이디를 다시 쓸 수
                  있습니다.
                </span>
              </div>
            ))}
          </details>
        )}

        {/* 가입 신청이 기본 길이다 — 직접 발급은 신청이 어려운 사람·급할 때만 쓰도록 접어 둔다 */}
        <details className="account-fold">
          <summary>직접 발급 (가입 신청을 못 하는 경우)</summary>
          <form className="account-form" onSubmit={submit}>
            <div className="form-grid">
              <div className="form-row">
                <span className="label strong">아이디 *</span>
                <input
                  className="field"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="영문 소문자·숫자 (예: hong.gd)"
                />
              </div>
              <div className="form-row">
                <span className="label strong">이름 *</span>
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="홍길동" />
              </div>
              <div className="form-row">
                <span className="label strong">실명 (선택)</span>
                <input
                  className="field"
                  value={realName}
                  maxLength={MAX_REAL_NAME}
                  onChange={(e) => setRealName(e.target.value)}
                  placeholder="계정 관리에만 보입니다"
                />
              </div>
              <div className="form-row">
                <span className="label strong">팀</span>
                <input
                  className="field"
                  value={team}
                  list={TEAM_LIST_ID}
                  onChange={(e) => setTeam(e.target.value)}
                  placeholder="편성기획팀"
                />
              </div>
              <div className="form-row">
                <span className="label strong">권한</span>
                <select className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                  <option value="member">실무자</option>
                  <option value="admin">관리자</option>
                </select>
              </div>
            </div>
            <div className="form-actions">
              <button className="btn primary" disabled={busy || !loginId.trim() || !name.trim()}>
                계정 발급
              </button>
              <button type="button" className="btn" onClick={() => setBulk(true)}>
                여러 명 한 번에 발급
              </button>
            </div>
          </form>

          {bulk && (
            <BulkIssue
              onCreated={(u) => setUsers((prev) => [...(prev ?? []), u])}
              onClose={() => setBulk(false)}
            />
          )}
        </details>
      </div>
    </>
  )
}

/* ── 여러 명 한 번에 발급 ─────────────────────────────── */

interface BulkRow {
  line: number
  loginId: string
  name: string
  team: string
  role: Role
}

type BulkResult = BulkRow & ({ ok: true; password: string } | { ok: false; error: string })

const ADMIN_WORDS = ['관리자', 'admin']

/**
 * 엑셀에서 복사한 명단(탭 구분) 또는 쉼표로 구분한 줄을 읽는다.
 * 열 순서: 아이디, 이름, 팀, 권한(비우면 실무자). 첫 줄이 "아이디"로 시작하면 머리글로 보고 건너뛴다.
 */
function parseRoster(text: string): BulkRow[] {
  return text
    .split(/\r?\n/)
    .map((raw, i) => ({ raw: raw.trim(), line: i + 1 }))
    .filter(({ raw }) => raw && !/^아이디/.test(raw))
    .map(({ raw, line }) => {
      const [loginId = '', name = '', team = '', role = ''] = raw.split(raw.includes('\t') ? '\t' : ',').map((c) => c.trim())
      return { line, loginId, name, team, role: ADMIN_WORDS.includes(role.toLowerCase()) ? 'admin' : 'member' }
    })
}

/** 결과표를 엑셀에 그대로 붙여넣을 수 있게 탭으로 이어 붙인다 */
const toTsv = (rows: BulkResult[]) =>
  ['아이디\t이름\t팀\t임시 비밀번호', ...rows.filter((r) => r.ok).map((r) => [r.loginId, r.name, r.team, r.ok ? r.password : ''].join('\t'))].join('\n')

function BulkIssue({ onCreated, onClose }: { onCreated: (u: HubAccount) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<BulkResult[] | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const rows = parseRoster(text)

  // 한 명씩 차례로 발급한다 — 중간에 실패한 줄이 있어도 나머지는 계속 만든다
  const run = async () => {
    const out: BulkResult[] = []
    for (const [i, row] of rows.entries()) {
      setProgress(i + 1)
      try {
        const res = await createUser(row)
        onCreated(res.user)
        out.push({ ...row, ok: true, password: res.tempPassword })
      } catch (err) {
        out.push({ ...row, ok: false, error: (err as Error).message })
      }
    }
    setProgress(null)
    setResults(out)
  }

  const copy = () => {
    if (!results) return
    navigator.clipboard
      .writeText(toTsv(results))
      .then(() => setCopied(true))
      .catch(() => setCopied(false))
  }

  const download = () => {
    if (!results) return
    // 엑셀이 한글을 깨뜨리지 않게 BOM을 붙인 CSV로 내려받는다
    const csv = toTsv(results).split('\n').map((l) => l.split('\t').map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `허브계정_임시비밀번호_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (results) {
    const okCount = results.filter((r) => r.ok).length
    return (
      <div className="account-bulk">
        <div className="account-bulk-head">
          <strong>
            {okCount}명 발급 완료{results.length > okCount && ` · ${results.length - okCount}명 실패`}
          </strong>
          <span className="muted">임시 비밀번호는 지금만 보입니다. 복사하거나 내려받아 담당자별로 전달해 주세요.</span>
        </div>
        <table className="account-bulk-table">
          <thead>
            <tr>
              <th>아이디</th>
              <th>이름</th>
              <th>팀</th>
              <th>임시 비밀번호 / 결과</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.line} className={r.ok ? '' : 'fail'}>
                <td>{r.loginId}</td>
                <td>{r.name}</td>
                <td>{r.team}</td>
                <td>{r.ok ? <code>{r.password}</code> : `${r.line}번째 줄 — ${r.error}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="form-actions">
          <button className="btn primary" disabled={okCount === 0} onClick={copy}>
            {copied ? '복사됨' : '엑셀용으로 복사'}
          </button>
          <button className="btn" disabled={okCount === 0} onClick={download}>
            CSV 내려받기
          </button>
          <button className="btn" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="account-bulk">
      <div className="account-bulk-head">
        <strong>여러 명 한 번에 발급</strong>
        <span className="muted">
          엑셀에서 <b>아이디 · 이름 · 팀 · 권한</b> 순서의 열을 복사해 붙여넣으세요. 권한을 비우면 실무자, "관리자"면 관리자입니다.
        </span>
      </div>
      <textarea
        className="field account-bulk-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'hong.gd\t홍길동\t편성기획팀\nkim.cs\t김철수\t마케팅팀\nlee.yh\t이영희\t편성기획팀\t관리자'}
        autoFocus
      />
      <div className="form-actions">
        <button className="btn primary" disabled={rows.length === 0 || progress !== null} onClick={run}>
          {progress !== null ? `발급 중… ${progress}/${rows.length}` : `${rows.length}명 발급`}
        </button>
        <button className="btn" disabled={progress !== null} onClick={onClose}>
          취소
        </button>
      </div>
    </div>
  )
}
