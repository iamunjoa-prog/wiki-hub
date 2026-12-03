import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  ApiError,
  changePassword,
  fetchAuthStatus,
  login,
  logout,
  signup,
  toSession,
  type HubAccount,
  type SignupInfo,
} from '../lib/auth'
import type { Session } from '../types'

interface AuthState {
  /** 로그인한 담당자. 계정 기능이 꺼진 데모 모드면 null — 이때 허브는 데모 계정으로 돈다 */
  user: Session | null
  /** 실명 — 가입 신청으로 만든 계정만 있다. 사이드바 내 계정 줄에만 쓴다 */
  realName?: string
  /** 처리를 기다리는 가입 신청 수 — 관리자에게만 온다. 허브를 열거나 refresh 한 때 기준 */
  signupPending: number
  signOut: () => void
  /** 내 계정 정보(이름·팀)나 가입 신청 수가 바뀌었을 때 다시 읽는다 */
  refresh: () => void
}

const AuthCtx = createContext<AuthState>({ user: null, signupPending: 0, signOut: () => {}, refresh: () => {} })

export const useAuth = () => useContext(AuthCtx)

type State =
  | { status: 'loading' }
  | { status: 'demo' }
  | { status: 'signedOut'; signup: SignupInfo }
  | { status: 'signedIn'; account: HubAccount; signupPending: number }

const CLOSED: SignupInfo = { open: false, teams: [] }

/** 허브 계정으로 로그인해야 허브를 연다. 서버에 계정 기능이 없으면 그대로 통과시킨다. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' })

  const refresh = useCallback(() => {
    fetchAuthStatus().then((s) =>
      setState(
        !s.enabled
          ? { status: 'demo' }
          : s.user
            ? { status: 'signedIn', account: s.user, signupPending: s.signupPending }
            : { status: 'signedOut', signup: s.signup },
      ),
    )
  }, [])

  useEffect(refresh, [refresh])

  const signOut = () => {
    // 로그인 화면의 [가입 신청] 버튼은 로그아웃 상태 응답에만 실려 오므로 한 번 더 읽는다
    logout().finally(() => {
      setState({ status: 'signedOut', signup: CLOSED })
      fetchAuthStatus().then((s) => s.enabled && !s.user && setState({ status: 'signedOut', signup: s.signup }))
    })
  }

  const signedIn = (account: HubAccount) => {
    setState({ status: 'signedIn', account, signupPending: 0 })
    // 로그인 응답에는 가입 신청 수가 없다 — 관리자면 배지용으로 다시 읽는다
    if (account.role === 'admin') refresh()
  }

  if (state.status === 'demo') {
    return <AuthCtx.Provider value={{ user: null, signupPending: 0, signOut, refresh }}>{children}</AuthCtx.Provider>
  }
  if (state.status === 'loading') return <LoginFrame><p className="muted">불러오는 중…</p></LoginFrame>
  if (state.status === 'signedOut') return <SignedOut signupInfo={state.signup} onDone={signedIn} />
  if (state.account.mustChangePassword) {
    return <PasswordForm account={state.account} onDone={signedIn} onCancel={signOut} />
  }
  return (
    <AuthCtx.Provider
      value={{
        user: toSession(state.account),
        realName: state.account.realName,
        signupPending: state.signupPending,
        signOut,
        refresh,
      }}
    >
      {children}
    </AuthCtx.Provider>
  )
}

function LoginFrame({ children }: { children: ReactNode }) {
  return (
    <div className="login-screen">
      <div className="login-box">
        <h1>플랫폼 담당 지식 허브</h1>
        {children}
      </div>
    </div>
  )
}

/** 서버 이름 칸 상한과 같게 — 넘기 전에 화면에서 막는다 */
const MAX_REAL_NAME = 30

type Screen =
  | { kind: 'login' }
  /** 대기·반려 계정으로 로그인했을 때 — 오류가 아니라 지금 상태를 알려 주는 안내 */
  | { kind: 'notice'; tone: 'wait' | 'no'; lines: string[] }
  | { kind: 'signup' }
  | { kind: 'signupDone' }

/** 날짜만 — 안내 문구용 YYYY.MM.DD */
function dayOf(iso: unknown): string {
  const d = new Date(typeof iso === 'string' ? iso : '')
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`
}

/** 반려 안내는 사유를 따로 한 줄로 보이게 칸 값으로 다시 짠다 (requests-signup 6-3). 칸이 없으면 서버 문장 그대로 */
function rejectedLines(err: ApiError): string[] {
  const until = dayOf(err.data.reusableAt)
  if (!until) return [err.message]
  const reason = typeof err.data.reason === 'string' && err.data.reason ? err.data.reason : ''
  return [
    '가입 신청이 반려됐습니다.',
    ...(reason ? [`사유: ${reason}`] : []),
    `다시 신청하려면 허브 관리자에게 먼저 문의해 주세요. 이 아이디는 ${until} 뒤에 다시 쓸 수 있습니다.`,
  ]
}

/** 로그인 전 화면 — 로그인·가입 신청·신청 완료·승인 전 안내를 오간다. 아이디는 화면을 오가도 남긴다 */
function SignedOut({ signupInfo, onDone }: { signupInfo: SignupInfo; onDone: (account: HubAccount) => void }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'login' })
  const [loginId, setLoginId] = useState('')
  const toLogin = () => setScreen({ kind: 'login' })

  if (screen.kind === 'notice') {
    return (
      <LoginFrame>
        <div className={`login-notice ${screen.tone}`} role="status">
          {screen.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <button className="btn block login-back" onClick={toLogin}>
          로그인 화면으로
        </button>
      </LoginFrame>
    )
  }
  if (screen.kind === 'signupDone') {
    return (
      <LoginFrame>
        <div className="login-notice ok" role="status">
          가입 신청을 보냈습니다. 관리자가 승인하면 지금 정한 아이디와 비밀번호로 로그인할 수 있습니다. 승인 알림은 따로
          가지 않으니, 급하면 허브 관리자에게 말씀해 주세요.
        </div>
        <button className="btn primary block login-back" onClick={toLogin}>
          로그인 화면으로
        </button>
      </LoginFrame>
    )
  }
  if (screen.kind === 'signup' && signupInfo.open) {
    return (
      <SignupForm
        teams={signupInfo.teams}
        onDone={(id) => {
          setLoginId(id)
          setScreen({ kind: 'signupDone' })
        }}
        onCancel={toLogin}
      />
    )
  }
  return (
    <LoginForm
      loginId={loginId}
      setLoginId={setLoginId}
      signupOpen={signupInfo.open}
      onDone={onDone}
      onNotice={(tone, lines) => setScreen({ kind: 'notice', tone, lines })}
      onSignup={() => setScreen({ kind: 'signup' })}
    />
  )
}

function LoginForm({
  loginId,
  setLoginId,
  signupOpen,
  onDone,
  onNotice,
  onSignup,
}: {
  loginId: string
  setLoginId: (v: string) => void
  signupOpen: boolean
  onDone: (account: HubAccount) => void
  onNotice: (tone: 'wait' | 'no', lines: string[]) => void
  onSignup: () => void
}) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    login(loginId.trim(), password)
      .then(onDone)
      .catch((err: Error) => {
        // 승인 전·반려는 비밀번호가 맞았다는 뜻이라 오류 글씨 대신 안내 상자로 보여 준다
        if (!(err instanceof ApiError)) return setError(err.message)
        if (err.code === 'pending') return onNotice('wait', [err.message])
        if (err.code === 'rejected') return onNotice('no', rejectedLines(err))
        setError(err.message)
      })
      .finally(() => setBusy(false))
  }

  return (
    <LoginFrame>
      <p className="muted">허브 계정으로 로그인합니다.</p>
      <form className="login-form" onSubmit={submit}>
        <input
          className="field"
          placeholder="아이디"
          autoComplete="username"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          autoFocus
        />
        <input
          className="field"
          type="password"
          placeholder="비밀번호"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button className="btn primary block" disabled={busy || !loginId.trim() || !password}>
          로그인
        </button>
      </form>
      {error && <p className="login-error">{error}</p>}
      {signupOpen && (
        <button type="button" className="btn block login-signup" onClick={onSignup}>
          처음이에요 — 가입 신청
        </button>
      )}
      {/* 가입 신청을 받지 않는 배포면 계정을 받는 길도 관리자뿐이라 예전 문구를 남긴다 */}
      <p className="login-help muted">
        {signupOpen
          ? '비밀번호를 잊었으면 허브 관리자에게 초기화를 요청해 주세요.'
          : '계정이 없거나 비밀번호를 잊었으면 허브 관리자에게 요청해 주세요.'}
      </p>
      {/* 로그인 전이라 ZIP 은 못 받는다 — 받는 곳만 알리고, 로그인 폼보다 눈에 띄지 않게 접어 둔다 */}
      <details className="cli-fold login-engine">
        <summary>챗봇은 어떤 AI로 답하나요?</summary>
        <p>허브 챗봇은 위키 문서를 근거로 답해요. 답하는 AI는 두 가지 중 하나예요.</p>
        <ul>
          <li>
            <b>내 AI 계정</b> — Claude나 ChatGPT를 유료로 쓰고 있다면 내 PC용 허브를 설치해서 쓰세요. 문서를 더 꼼꼼히 읽고
            답하고, Jira 스케줄 확인도 돼요.
          </li>
          <li>
            <b>공용 AI 엔진</b> — 계정이 없으면 여기서 로그인해 바로 쓰면 돼요. 설치할 건 없어요.
          </li>
        </ul>
        <p>
          내 PC용 허브는 로그인한 뒤 대시보드의 <b>⚙ 연결 설정</b>에서 받을 수 있어요.
        </p>
      </details>
    </LoginFrame>
  )
}

/** 가입 신청 — 신청만 저장되고 로그인은 관리자가 승인한 뒤에 된다 (docs/sections/requests-signup.md 6-2) */
function SignupForm({
  teams,
  onDone,
  onCancel,
}: {
  teams: string[]
  onDone: (loginId: string) => void
  onCancel: () => void
}) {
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [realName, setRealName] = useState('')
  const [team, setTeam] = useState('')
  const [signupCode, setSignupCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const filled = loginId.trim() && password && confirm && realName.trim() && team && signupCode.trim()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // 확인 칸은 화면에서만 맞춰 본다 — 서버에는 한 번만 보낸다
    if (password !== confirm) return setError('비밀번호와 비밀번호 확인이 서로 다릅니다.')
    setBusy(true)
    setError('')
    const id = loginId.trim().toLowerCase()
    signup({ loginId: id, password, realName: realName.trim(), team, signupCode: signupCode.trim() })
      .then(() => onDone(id))
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <LoginFrame>
      <h2 className="login-sub">허브 가입 신청</h2>
      <p className="muted">
        신청하면 관리자가 확인한 뒤 승인합니다. 승인되면 여기서 정한 아이디와 비밀번호로 바로 로그인할 수 있습니다.
      </p>
      <form className="login-form" onSubmit={submit}>
        <input
          className="field"
          placeholder="아이디 (영문 소문자·숫자, 예: hong.gd)"
          autoComplete="username"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          autoFocus
        />
        <span className="login-hint">
          로그인할 때 씁니다. 사내 메일 아이디 앞부분을 쓰면 관리자가 알아보기 쉽습니다. 나중에 바꿀 수 없습니다.
        </span>
        <input
          className="field"
          type="password"
          placeholder="비밀번호 (8자 이상, 영문+숫자)"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <input
          className="field"
          type="password"
          placeholder="비밀번호 확인"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <input
          className="field"
          placeholder="이름 (예: 홍길동)"
          autoComplete="name"
          maxLength={MAX_REAL_NAME}
          value={realName}
          onChange={(e) => setRealName(e.target.value)}
        />
        <span className="login-hint">
          관리자가 누구인지 확인하는 데만 씁니다. 위키·제안 기록에는 이름 대신 팀 이름이 남습니다.
        </span>
        <select className="field" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="팀">
          <option value="">팀을 고르세요</option>
          {teams.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <span className="login-hint">내 요청 현황에는 같은 팀이 올린 제안이 함께 보입니다.</span>
        <input
          className="field"
          placeholder="가입 코드"
          autoComplete="off"
          value={signupCode}
          onChange={(e) => setSignupCode(e.target.value)}
        />
        <span className="login-hint">팀 공지로 받은 코드입니다. 모르면 허브 관리자에게 물어보세요.</span>
        <button className="btn primary block" disabled={busy || !filled}>
          {busy ? '보내는 중…' : '가입 신청'}
        </button>
      </form>
      {error && <p className="login-error">{error}</p>}
      <button type="button" className="btn block login-back" onClick={onCancel}>
        로그인 화면으로
      </button>
    </LoginFrame>
  )
}

function PasswordForm({
  account,
  onDone,
  onCancel,
}: {
  account: HubAccount
  onDone: (account: HubAccount) => void
  onCancel: () => void
}) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (next !== confirm) return setError('새 비밀번호가 서로 다릅니다')
    setBusy(true)
    setError('')
    changePassword(current, next)
      .then(onDone)
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <LoginFrame>
      <p className="muted">
        {account.name}님, 처음 로그인했거나 비밀번호가 초기화됐습니다. 사용할 비밀번호로 바꿔 주세요.
      </p>
      <form className="login-form" onSubmit={submit}>
        <input
          className="field"
          type="password"
          placeholder="받은 임시 비밀번호"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoFocus
        />
        <input
          className="field"
          type="password"
          placeholder="새 비밀번호 (8자 이상, 영문+숫자)"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        <input
          className="field"
          type="password"
          placeholder="새 비밀번호 확인"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <button className="btn primary block" disabled={busy || !current || !next || !confirm}>
          비밀번호 바꾸고 시작하기
        </button>
      </form>
      {error && <p className="login-error">{error}</p>}
      <button className="btn sm login-help" onClick={onCancel}>
        다른 계정으로 로그인
      </button>
    </LoginFrame>
  )
}
