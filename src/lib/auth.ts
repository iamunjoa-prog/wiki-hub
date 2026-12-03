import type { Role, Session } from '../types'

/**
 * 허브 전용 계정 — 실무자가 가입 신청하고 관리자가 승인한다(관리자 직접 발급도 남아 있다).
 * 로그인 세션은 서버가 HttpOnly 쿠키로 관리한다.
 * 같은 사이트 요청에는 쿠키가 자동으로 실리므로 다른 API 호출은 손대지 않는다.
 * 서버에 계정 기능이 없으면(로컬 허브·설정 전 배포) 로그인 없이 데모 계정으로 연다.
 */

export interface HubAccount {
  loginId: string
  name: string
  team: string
  role: Role
  mustChangePassword: boolean
  disabled: boolean
  createdAt: string
  /** 가입 신청 상태 — 없으면 승인된 계정 */
  approval?: 'pending' | 'rejected'
  /** 실명 — 관리자 화면과 본인 사이드바에만. 공개 저장소에는 name(=팀 이름)만 나간다 */
  realName?: string
  requestedAt?: string
  decidedAt?: string
  decidedBy?: string
  rejectReason?: string
}

/** 로그인 전 화면이 [가입 신청] 버튼과 팀 목록을 그릴 때 쓴다 */
export interface SignupInfo {
  open: boolean
  teams: string[]
}

export type AuthStatus =
  | { enabled: false }
  | { enabled: true; user: HubAccount | null; signup: SignupInfo; signupPending: number }

/** 서버가 준 code·덧붙인 값을 그대로 들고 간다 — 화면이 오류 문장과 안내 상자를 가른다 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly data: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

async function call<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string }
  if (!res.ok) throw new ApiError(data.error || `HTTP ${res.status}`, res.status, data.code, data as Record<string, unknown>)
  return data
}

const CLOSED: SignupInfo = { open: false, teams: [] }

/** 로컬 허브에는 /api/auth 가 없어 화면(HTML)이 돌아온다 — 그때는 계정 기능이 꺼진 것으로 본다 */
export async function fetchAuthStatus(): Promise<AuthStatus> {
  try {
    const res = await fetch('/api/auth')
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return { enabled: false }
    const data = (await res.json()) as {
      enabled: boolean
      user: HubAccount | null
      signup?: SignupInfo
      signupPending?: number
    }
    if (!data.enabled) return { enabled: false }
    return { enabled: true, user: data.user, signup: data.signup ?? CLOSED, signupPending: data.signupPending ?? 0 }
  } catch {
    return { enabled: false }
  }
}

const post = <T>(body: unknown) => call<T>('/api/auth', { method: 'POST', body: JSON.stringify(body) })

export const login = (loginId: string, password: string) =>
  post<{ user: HubAccount }>({ action: 'login', loginId, password }).then((r) => r.user)

/** 가입 신청 — 성공해도 세션은 생기지 않는다. 관리자가 승인한 뒤 같은 아이디로 로그인한다 */
export const signup = (input: {
  loginId: string
  password: string
  realName: string
  team: string
  signupCode: string
}) => post<{ ok: true; requestedAt: string }>({ action: 'signup', ...input })

export const logout = () => post<unknown>({ action: 'logout' })

export const changePassword = (current: string, next: string) =>
  post<{ user: HubAccount }>({ action: 'password', current, next }).then((r) => r.user)

export const toSession = (a: HubAccount): Session => ({
  userId: a.loginId,
  name: a.name,
  team: a.team || '소속 미등록',
  role: a.role,
  loginId: a.loginId,
})

/* ── 계정 관리(관리자) ─────────────────────────────────── */

/** 대기·반려 계정도 함께 온다. teams 는 직접 발급 폼의 팀 고르기용 */
export const listAccounts = () => call<{ users: HubAccount[]; teams?: string[] }>('/api/users')

export const listUsers = () => listAccounts().then((r) => r.users)

export const createUser = (input: { loginId: string; name: string; team: string; role: Role; realName?: string }) =>
  call<{ user: HubAccount; tempPassword: string }>('/api/users', { method: 'POST', body: JSON.stringify(input) })

export const updateUser = (
  loginId: string,
  patch: Partial<Pick<HubAccount, 'name' | 'team' | 'role' | 'disabled' | 'realName'>> & { resetPassword?: boolean },
) =>
  call<{ user: HubAccount; tempPassword?: string }>('/api/users', {
    method: 'PATCH',
    body: JSON.stringify({ loginId, ...patch }),
  })

/** 가입 신청 승인·반려 — 승인은 항상 실무자로. 반려 사유는 신청한 사람이 로그인할 때 보인다 */
export const decideSignup = (loginId: string, decision: 'approve' | 'reject', reason?: string) =>
  call<{ user: HubAccount; reusableAt?: string | null }>('/api/users', {
    method: 'PATCH',
    body: JSON.stringify({ loginId, decision, ...(decision === 'reject' && reason ? { reason } : {}) }),
  })
