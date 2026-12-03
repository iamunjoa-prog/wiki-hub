import {
  accountsEnabled,
  bootstrapAdmin,
  clearFailures,
  createSignup,
  getAccount,
  hasActiveAdmin,
  hashPassword,
  isLocked,
  isValidLoginId,
  MAX_PENDING_SIGNUPS,
  MAX_REAL_NAME,
  missingSettings,
  normalizeLoginId,
  passwordProblem,
  pendingSignupCount,
  recordFailure,
  reusableAt,
  saveAccount,
  signupCodeMatches,
  signupConfigured,
  toPublic,
  verifyPassword,
  type Account,
} from '../server/accounts.js'
import { clearCookie, currentAccount, requireUser, sessionCookie } from '../server/auth.js'
import { readHubTeams } from '../server/env.js'
import { guardApi, rateProblem, RATE_SIGNUP } from '../server/guard.js'
import { MAX_FORM_BYTES } from '../server/knowledge.js'

/**
 * 허브 로그인 — GET은 지금 로그인한 계정, POST는 로그인·로그아웃·비밀번호 변경·가입 신청.
 * 계정 기능이 꺼진 배포면 GET이 enabled:false 를 돌려주고, 화면은 데모 계정으로 연다.
 */

const error = (status: number, message: string) => Response.json({ error: message }, { status })

/** code 는 화면이 안내 화면을 고르는 데 쓴다 — 문구는 docs/sections/requests-signup.md 6절 */
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error: message, code, ...extra }, { status })

const SIGNUP_CLOSED = '지금은 가입 신청을 받지 않습니다. 허브 관리자에게 문의해 주세요.'

/** 안내 문구의 날짜 — 서버는 UTC 로 돌아서 한국 시간으로 옮겨 적는다 */
function kstDate(iso: string | undefined): string {
  const t = Date.parse(iso ?? '')
  if (!Number.isFinite(t)) return ''
  const d = new Date(t + 9 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`
}

export async function GET(request: Request): Promise<Response> {
  // 꺼져 있으면 무엇이 빠졌는지 이름만 알려 준다 — 배포에 환경변수가 안 실렸을 때 바로 짚을 수 있게
  if (!accountsEnabled()) return Response.json({ enabled: false, user: null, missing: missingSettings() })
  const account = await currentAccount(request)
  if (!account) {
    // 로그인 화면이 [가입 신청] 버튼과 팀 목록을 그릴 때 쓴다
    const open = signupConfigured() && (await hasActiveAdmin())
    return Response.json({ enabled: true, user: null, signup: { open, teams: open ? readHubTeams() : [] } })
  }
  // 대기 건수는 관리자에게만 싣는다 — 계정 관리 메뉴 배지
  const extra = account.role === 'admin' ? { signupPending: await pendingSignupCount() } : {}
  return Response.json({ enabled: true, user: toPublic(account), ...extra })
}

export async function POST(request: Request): Promise<Response> {
  if (!accountsEnabled()) return error(404, '계정 기능이 꺼져 있습니다')
  // 로그인 요청 자체라 로그인 확인은 건너뛴다 — 비밀번호 변경은 changePassword 가 따로 본다
  const guard = await guardApi(request, { user: false, maxBytes: MAX_FORM_BYTES })
  if (!guard.ok) return guard.response
  const body = (guard.body ?? {}) as Record<string, unknown>

  try {
    switch (body.action) {
      case 'login':
        return await login(normalizeLoginId(body.loginId), String(body.password ?? ''), guard.ip)
      case 'logout':
        return Response.json({ ok: true }, { headers: { 'Set-Cookie': clearCookie() } })
      case 'password':
        return await changePassword(request, String(body.current ?? ''), String(body.next ?? ''))
      case 'signup':
        return await signup(body, guard.ip)
      default:
        return error(400, '알 수 없는 요청입니다')
    }
  } catch (err) {
    console.error('[api/auth]', err)
    return error(502, (err as Error).message)
  }
}

async function login(loginId: string, password: string, ip: string): Promise<Response> {
  if (!loginId || !password) return error(400, '아이디와 비밀번호를 입력해 주세요')
  // 아이디 기준과 접속 IP 기준을 함께 본다 — 아이디를 바꿔 가며 맞춰 보는 것도 막는다
  if (await isLocked(loginId, ip)) return error(429, '로그인에 여러 번 실패했습니다. 10분 뒤에 다시 시도해 주세요')

  let account = await getAccount(loginId)
  if (!account) account = await bootstrapAdmin(loginId, password)
  else if (!(await verifyPassword(password, account.passwordHash))) account = null

  // 없는 아이디와 틀린 비밀번호를 같은 문구로 답한다 — 어떤 아이디가 있는지 드러내지 않는다
  if (!account) {
    await recordFailure(loginId, ip)
    return error(401, '아이디 또는 비밀번호가 맞지 않습니다')
  }
  if (account.disabled) return fail(403, 'disabled', '사용이 중지된 계정입니다. 관리자에게 문의해 주세요')

  await clearFailures(loginId)
  // 승인 전 상태는 비밀번호가 맞을 때만 알려 준다 — 세션은 주지 않는다
  if (account.approval) return approvalResponse(account)
  return Response.json({ user: toPublic(account) }, { headers: { 'Set-Cookie': await sessionCookie(account) } })
}

async function changePassword(request: Request, current: string, next: string): Promise<Response> {
  const auth = await requireUser(request, { allowPendingPassword: true })
  if (!auth.ok) return auth.response
  const account = auth.account!

  if (!(await verifyPassword(current, account.passwordHash))) return error(400, '지금 비밀번호가 맞지 않습니다')
  const problem = passwordProblem(next)
  if (problem) return error(400, problem)
  if (next === current) return error(400, '지금과 다른 비밀번호를 정해 주세요')

  const updated = { ...account, passwordHash: await hashPassword(next), mustChangePassword: false }
  await saveAccount(updated)
  // 비밀번호가 바뀌면 예전 세션이 풀리므로, 지금 화면은 새 세션으로 이어 준다
  return Response.json({ user: toPublic(updated) }, { headers: { 'Set-Cookie': await sessionCookie(updated) } })
}

function approvalResponse(account: Account): Response {
  if (account.approval === 'pending') {
    return fail(
      403,
      'pending',
      `아직 승인 전입니다. ${kstDate(account.requestedAt)}에 보낸 가입 신청을 관리자가 확인하고 있습니다. 승인되면 같은 아이디와 비밀번호로 다시 로그인해 주세요.`,
      { requestedAt: account.requestedAt },
    )
  }
  const until = reusableAt(account)
  const reason = account.rejectReason ? ` 사유: ${account.rejectReason}` : ''
  return fail(
    403,
    'rejected',
    `가입 신청이 반려됐습니다.${reason} 다시 신청하려면 허브 관리자에게 먼저 문의해 주세요. 이 아이디는 ${kstDate(until)} 뒤에 다시 쓸 수 있습니다.`,
    { reason: account.rejectReason ?? null, reusableAt: until ?? null },
  )
}

/**
 * 가입 신청 — 로그인 없이 저장소에 쓰는 유일한 길이라 검사를 겹겹이 둔다.
 * 순서: 설정 → IP 한도 → 가입 코드 → 사용 중 관리자 → 대기 상한 → 칸 → 아이디 선점(SET NX).
 * 가입 코드를 아이디 검사보다 먼저 봐야 밖에서 "이미 있는 아이디"로 아이디 목록을 캐 볼 수 없다
 */
async function signup(body: Record<string, unknown>, ip: string): Promise<Response> {
  if (!signupConfigured()) return fail(403, 'signup-closed', SIGNUP_CLOSED)
  // 코드를 맞춰 보는 시도도 함께 세도록 코드 검사보다 앞에 둔다
  if (await rateProblem(RATE_SIGNUP, `ip:${ip}`)) {
    return fail(429, 'rate', '가입 신청이 잠깐 많았습니다. 잠시 뒤 다시 시도해 주세요.')
  }
  if (!signupCodeMatches(String(body.signupCode ?? ''))) {
    return fail(403, 'signup-code', '가입 코드가 맞지 않습니다. 팀 공지에서 코드를 다시 확인해 주세요.')
  }
  // 사용 중인 관리자가 없을 때 신청을 받으면 첫 관리자(bootstrapAdmin)를 만들 길이 꼬인다
  if (!(await hasActiveAdmin())) return fail(403, 'signup-closed', SIGNUP_CLOSED)
  if ((await pendingSignupCount()) >= MAX_PENDING_SIGNUPS) {
    return fail(429, 'signup-full', '지금은 처리를 기다리는 가입 신청이 많아 더 받을 수 없습니다. 허브 관리자에게 알려 주세요.')
  }

  const loginId = normalizeLoginId(body.loginId)
  const password = String(body.password ?? '')
  const realName = String(body.realName ?? '').trim()
  const team = String(body.team ?? '').trim()
  if (!isValidLoginId(loginId)) {
    return fail(400, 'id-format', '아이디는 영문 소문자·숫자·점(.)·밑줄(_)·하이픈(-)으로 3~32자여야 합니다.')
  }
  const problem = passwordProblem(password)
  if (problem) return fail(400, 'password', problem)
  if (!realName) return fail(400, 'name', '이름을 입력해 주세요.')
  if (realName.length > MAX_REAL_NAME) return fail(400, 'name', `이름은 ${MAX_REAL_NAME}자 안으로 입력해 주세요.`)
  if (!readHubTeams().includes(team)) return fail(400, 'team', '팀을 목록에서 골라 주세요.')

  const now = new Date().toISOString()
  const account: Account = {
    loginId,
    // 공개 저장소에는 팀 이름만 남긴다 — 실명은 realName 으로 Redis 에만
    name: team,
    team,
    role: 'member',
    passwordHash: await hashPassword(password),
    mustChangePassword: false,
    disabled: false,
    createdAt: now,
    approval: 'pending',
    realName,
    requestedAt: now,
  }
  if (!(await createSignup(account))) return fail(409, 'id-taken', '이미 쓰고 있는 아이디입니다. 다른 아이디를 정해 주세요.')
  return Response.json({ ok: true, requestedAt: now })
}
