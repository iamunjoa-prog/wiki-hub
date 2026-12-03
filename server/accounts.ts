import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { readHubTeams, readSignupCode } from './env.js'
import {
  readRedis,
  redis as redisCall,
  redisPipeline,
  storeConnected as redisConnected,
  type Env,
  type RedisCommand,
} from './redisStore.js'

/**
 * 허브 전용 계정 — 사내 메일 계정은 클라우드 PC에서만 쓸 수 있어, 일반 PC에서 쓰는 허브는 계정을 따로 둔다.
 * 실무자가 가입 신청하고 관리자가 승인하면 쓸 수 있다. 관리자가 직접 발급(임시 비밀번호)하는 길도 남겨 둔다.
 *
 * 저장은 Upstash Redis(Vercel Marketplace에서 연결) 한 곳 — 연결 코드(server/redisStore.ts)는 대화 기록과 함께 쓴다.
 */

export type AccountRole = 'member' | 'admin'

/** 가입 신청 상태 — 칸이 없으면 승인된 계정이다(기존 계정은 고쳐 쓰지 않고 그대로 승인된 것으로 본다) */
export type AccountApproval = 'pending' | 'rejected'

export interface Account {
  loginId: string
  /** 공개 저장소(PR·승인 댓글)에 남는 이름 — 가입 신청 계정은 서버가 팀 이름을 넣는다 */
  name: string
  team: string
  role: AccountRole
  passwordHash: string
  /** 관리자가 발급·초기화한 비밀번호 그대로면 true — 바꾸기 전에는 허브를 열지 않는다 */
  mustChangePassword: boolean
  disabled: boolean
  createdAt: string
  approval?: AccountApproval
  /** 실명 — Redis 에만 두고 공개 저장소로 내보내지 않는다 */
  realName?: string
  requestedAt?: string
  decidedAt?: string
  /** 승인·반려한 관리자 아이디 */
  decidedBy?: string
  rejectReason?: string
}

/** 화면에 내보내는 모양 — 비밀번호 해시는 절대 내보내지 않는다 */
export type PublicAccount = Omit<Account, 'passwordHash'>

export const toPublic = ({ passwordHash: _hash, ...rest }: Account): PublicAccount => rest

/** 계정 기능을 켤지 — 세션 서명 키와 저장소가 모두 있어야 한다. 하나라도 없으면 지금처럼 데모 계정으로 돈다 */
export function accountsEnabled(env: Env = process.env): boolean {
  return missingSettings(env).length === 0
}

/** 계정 기능을 켜는 데 빠진 설정 이름 — 배포 점검용. 값은 절대 내보내지 않는다 */
export function missingSettings(env: Env = process.env): string[] {
  const missing: string[] = []
  if (!env.HUB_AUTH_SECRET?.trim()) missing.push('HUB_AUTH_SECRET')
  if (!readRedis(env)) missing.push('KV_REST_API_URL / KV_REST_API_TOKEN')
  return missing
}

// 오류 문구는 로그인 화면에 그대로 보이므로 지금 문구("계정 저장소 …")를 지킨다
const redis = <T = unknown>(command: RedisCommand, env: Env = process.env): Promise<T> =>
  redisCall<T>(command, env, { label: '계정 저장소' })

const KEY_IDS = 'hub:accounts'
const keyOf = (loginId: string) => `hub:account:${loginId}`

/** 아이디는 소문자 영문·숫자·점·밑줄·하이픈만 — 대소문자 다른 같은 아이디가 둘 생기지 않게 한다 */
export const normalizeLoginId = (raw: unknown) => String(raw ?? '').trim().toLowerCase()
export const isValidLoginId = (id: string) => /^[a-z0-9._-]{3,32}$/.test(id)

export async function getAccount(loginId: string): Promise<Account | null> {
  const raw = await redis<string | null>(['GET', keyOf(loginId)])
  return raw ? (JSON.parse(raw) as Account) : null
}

export async function saveAccount(account: Account): Promise<void> {
  await redis(['SET', keyOf(account.loginId), JSON.stringify(account)])
  await redis(['SADD', KEY_IDS, account.loginId])
}

export async function listAccounts(): Promise<Account[]> {
  const ids = (await redis<string[]>(['SMEMBERS', KEY_IDS])) ?? []
  if (ids.length === 0) return []
  const raws = await redis<(string | null)[]>(['MGET', ...ids.map(keyOf)])
  // 반려 기록은 만료로 지워진다 — 목록에 남은 아이디도 함께 치운다
  const gone = ids.filter((_, i) => !raws[i])
  if (gone.length > 0) await redis(['SREM', KEY_IDS, ...gone])
  return raws
    .filter((r): r is string => Boolean(r))
    .map((r) => JSON.parse(r) as Account)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/* ── 비밀번호 ───────────────────────────────────────────── */

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, 32)
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false
  const expected = Buffer.from(hashB64, 'base64')
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length)
  return timingSafeEqual(actual, expected)
}

/** 새 비밀번호 규칙 — 8자 이상, 영문과 숫자를 함께 */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return '비밀번호는 8자 이상이어야 합니다'
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return '비밀번호에 영문과 숫자를 함께 넣어 주세요'
  return null
}

/** 관리자가 발급·초기화할 때 쓰는 임시 비밀번호 — 헷갈리는 글자(0·O·1·l)는 뺀다 */
export function tempPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz'
  const digits = '23456789'
  const pick = (set: string, n: number) => Array.from(randomBytes(n), (b) => set[b % set.length]).join('')
  return `${pick(letters, 4)}${pick(digits, 4)}`
}

/* ── 로그인 실패 제한 ───────────────────────────────────── */

const MAX_FAILURES = 5
const LOCK_SECONDS = 10 * 60
// 아이디를 바꿔 가며 비밀번호를 맞춰 보는 것을 막는다 — 한 사무실이 같은 IP 를 쓰므로 아이디 기준보다 넉넉하게 둔다
const MAX_IP_FAILURES = 30
const failKey = (loginId: string) => `hub:login-fail:${loginId}`
const ipFailKey = (ip: string) => `hub:login-fail-ip:${ip}`

export async function isLocked(loginId: string, ip: string): Promise<boolean> {
  const [byId, byIp] = await redis<(string | null)[]>(['MGET', failKey(loginId), ipFailKey(ip)])
  return Number(byId) >= MAX_FAILURES || Number(byIp) >= MAX_IP_FAILURES
}

export async function recordFailure(loginId: string, ip: string): Promise<void> {
  await countHit(failKey(loginId), LOCK_SECONDS)
  await countHit(ipFailKey(ip), LOCK_SECONDS)
}

/** 로그인에 성공하면 아이디 기준만 푼다 — IP 기준까지 풀면 아는 계정 하나로 잠금을 계속 되돌릴 수 있다 */
export async function clearFailures(loginId: string): Promise<void> {
  await redis(['DEL', failKey(loginId)])
}

/* ── 호출 횟수 제한 ─────────────────────────────────────── */

/** 저장소가 연결됐는지 — 호출 횟수 제한은 저장소가 있을 때만 건다(server/guard.ts) */
export const storeConnected = redisConnected

/** 키의 횟수를 하나 올리고 올린 뒤 값을 돌려준다. 처음 올릴 때 창 길이만큼 만료를 건다 */
export async function countHit(key: string, windowSeconds: number): Promise<number> {
  const n = await redis<number>(['INCR', key])
  if (n === 1) await redis(['EXPIRE', key, windowSeconds])
  return n
}

/** 승인됐고 중지되지 않은 관리자인지 — 첫 관리자 만들기와 가입 신청 열기가 같은 기준을 쓴다 */
const isActiveAdmin = (a: Account) => a.role === 'admin' && !a.disabled && !a.approval

export async function hasActiveAdmin(): Promise<boolean> {
  return (await listAccounts()).some(isActiveAdmin)
}

/**
 * 첫 관리자 — 사용 중인 관리자가 하나도 없을 때만, Vercel 환경변수 HUB_ADMIN_ID / HUB_ADMIN_PASSWORD 로 로그인하면
 * 그 아이디로 관리자 계정을 만든다. 만든 뒤에는 이 환경변수를 지워도 된다.
 */
export async function bootstrapAdmin(loginId: string, password: string, env: Env = process.env): Promise<Account | null> {
  const id = normalizeLoginId(env.HUB_ADMIN_ID)
  const pw = env.HUB_ADMIN_PASSWORD ?? ''
  if (!id || !pw || id !== loginId || pw !== password) return null
  if (await hasActiveAdmin()) return null
  const account: Account = {
    loginId: id,
    name: '허브 관리자',
    team: '',
    role: 'admin',
    passwordHash: await hashPassword(password),
    mustChangePassword: true,
    disabled: false,
    createdAt: new Date().toISOString(),
  }
  await saveAccount(account)
  return account
}

/* ── 가입 신청 ──────────────────────────────────────────── */

const KEY_REQUESTS = 'hub:account-requests'
/** 대기 상한 — Redis 무료 한도와 관리자 목록을 지킨다 */
export const MAX_PENDING_SIGNUPS = 30
/** 반려 기록은 이만큼 뒤 지워지고 아이디가 다시 비어진다 */
export const REJECT_KEEP_DAYS = 14
export const MAX_REJECT_REASON = 100
export const MAX_REAL_NAME = 30

/** 가입 신청을 받을 설정이 다 있는지 — 가입 코드와 팀 목록 중 하나라도 비면 닫는다 */
export function signupConfigured(env: Env = process.env): boolean {
  return Boolean(readSignupCode(env)) && readHubTeams(env).length > 0
}

/** 가입 코드 비교 — 해시해서 길이를 맞춘 뒤 비교해, 걸린 시간으로 코드를 캐 볼 수 없게 한다 */
export function signupCodeMatches(input: string, env: Env = process.env): boolean {
  const code = readSignupCode(env)
  if (!code) return false
  const digest = (v: string) => createHash('sha256').update(v).digest()
  return timingSafeEqual(digest(input.trim()), digest(code))
}

export const pendingSignupCount = async (): Promise<number> => Number(await redis<number>(['SCARD', KEY_REQUESTS])) || 0

/** 대기 중 계정을 아이디가 비어 있을 때만 저장한다(SET NX) — 같은 아이디 신청이 동시에 와도 하나만 남는다 */
export async function createSignup(account: Account): Promise<boolean> {
  const set = await redis<string | null>(['SET', keyOf(account.loginId), JSON.stringify(account), 'NX'])
  if (set !== 'OK') return false
  await redisPipeline([
    ['SADD', KEY_IDS, account.loginId],
    ['SADD', KEY_REQUESTS, account.loginId],
  ], process.env, { label: '계정 저장소' })
  return true
}

/** 승인 — 항상 실무자로. 관리자 권한은 승인 뒤 기존 권한 칸에서 준다 */
export async function approveSignup(target: Account, adminId: string): Promise<Account> {
  const { approval: _approval, rejectReason: _reason, ...rest } = target
  const updated: Account = { ...rest, role: 'member', mustChangePassword: false, decidedAt: new Date().toISOString(), decidedBy: adminId }
  await saveAccount(updated)
  await redis(['SREM', KEY_REQUESTS, target.loginId])
  return updated
}

/** 반려 — 기록에 만료를 걸어 14일 뒤 지워지게 한다. 사유는 Redis 에만 남는다 */
export async function rejectSignup(target: Account, adminId: string, reason: string): Promise<Account> {
  const updated: Account = { ...target, approval: 'rejected', decidedAt: new Date().toISOString(), decidedBy: adminId }
  if (reason) updated.rejectReason = reason
  else delete updated.rejectReason
  await redis(['SET', keyOf(target.loginId), JSON.stringify(updated), 'EX', REJECT_KEEP_DAYS * 24 * 60 * 60])
  await redis(['SREM', KEY_REQUESTS, target.loginId])
  return updated
}

/** 반려된 아이디를 다시 쓸 수 있게 되는 때 */
export const reusableAt = (account: Account): string | undefined =>
  account.decidedAt ? new Date(Date.parse(account.decidedAt) + REJECT_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString() : undefined
