---
title: 모바일 B tv 링크(URL) 만드는 법
code: PPC-M-04
category: promotion
subcategory: mobile-btv
version: 1
updatedBy: 허브 관리자
updatedAt: 2026-12-04
ownerId: ppc-team
scope: 공통
systems: [EUXP, oasis]
parent: null
order: 630
status: 정리완료
source: "Confluence · 모바일 B tv 마케팅 가이드 (모바일 B tv의 URL 생성 방법 장). 사내 서버 주소는 {자리표시}로 바꿨다"
---

> 적용대상 **공통** · 관련 시스템 EUXP, oasis · 링크를 싣는 채널은 [모바일 B tv 고객 Comm. 형태](PPC-M-02)

## 이 문서는

문자·카카오톡·배너·이벤트 페이지에 넣을 **모바일 B tv 앱 링크**를 만드는 법을 정리합니다.

링크는 **어디에 싣느냐**에 따라 형식이 다릅니다. 앱 밖(문자·카카오톡)에서는 `https://mobilebtv.com/...` 형식을, 앱 안(이벤트 페이지)에서는 `btvplus://...` 형식을 씁니다. 그리고 앱 밖 링크에는 **path값을 꼭 붙여야** 몇 명이 들어왔는지 셀 수 있습니다.

이 문서 안의 챕터

| 챕터 | 언제 보나 |
| --- | --- |
| **문자·카카오톡에 넣는 링크** | LMS·MMS·알림톡·카카오톡으로 보낼 때 |
| **이벤트 페이지 안에 넣는 링크** | 이벤트 페이지·배너에서 앱 안 화면으로 보낼 때 |
| **path값 붙이기** | 앱 밖 링크에 유입 집계용 값을 붙일 때 |
| **메뉴별 바로가기 링크** | 홈·무료·MY 같은 메뉴로 보낼 때 |

## 문자·카카오톡에 넣는 링크

아래 형식에서 `{ }` 부분만 바꿔 씁니다. 끝에 path값(문자 `106`, 카카오톡 `kakao`)을 붙입니다.

| 랜딩 | 형식 |
| --- | --- |
| 시놉시스 | `https://mobilebtv.com/view/v3.0/applink?type=10&id={콘텐츠 ID}` |
| 이벤트 페이지 | `https://mobilebtv.com/view/v3.0/applink?type=event_url&id={이벤트 페이지 주소}` |
| 메뉴·테마관 | `https://mobilebtv.com/view/v3.0/applink?type=menu&id={메뉴 경로}` |

예) 시놉시스를 카카오톡으로 보낼 때:

```
https://mobilebtv.com/view/v3.0/applink?type=10&id=CE0000006043&path=kakao
```

**메뉴·테마관 경로 쉽게 찾기** — EUXP 접속 → UI5.0 메뉴관리 → 이벤트 관리 → 아무 이벤트나 클릭 → 가운데 **링크/호출정보** 영역에서 **메뉴 바로가기** 선택 → **블록 ID** 선택(블록 트리 탭) → 맨 아래 나오는 호출 URL을 복사합니다. 이때 `ㅣ`로 표시된 부분은 `/`로 바꿔 씁니다.

메뉴 경로 예: `BP_08/NM2000000262/NM2000011234`

## 이벤트 페이지 안에 넣는 링크

이벤트 페이지 안의 버튼·배너는 앱 안에서 바로 화면을 여는 **`btvplus://`** 형식을 씁니다.

| 랜딩 | 형식 |
| --- | --- |
| 이벤트 페이지 | `btvplus://event?event_url={이벤트 페이지 주소}` |
| 메뉴·테마관 | `btvplus://menu?menus={메뉴 경로}` |
| 시놉시스 | `btvplus://synopsis?type=10&id={콘텐츠 ID}` |
| 월정액 결제창 | 아래 버튼 코드 |

월정액 결제창으로 보내는 버튼(B tv+ 예시):

```html
<button onclick="getSTBInfo('{결제창 주소}/view/v3.0/purchase/list?epsd_id={에피소드 ID}&sris_id={시리즈 ID}&synopsis_type=01&ptype=30&conTitle=B tv+&pid={상품 ID}&pidOnly=true')" title="B tv+ 가입하기"></button>
```

> **주의** 월정액마다 결제창 링크 값이 다릅니다. 월정액별 링크 정리 문서를 참고하고, **이벤트를 편성한 뒤 반드시 테스트**하세요.

## path값 붙이기

**왜 붙이나** — path값이 없으면 그 링크로 고객이 몇 명 들어왔는지 **확인할 수 없습니다.** path값을 붙이면 oasis에서 그 값으로 들어온 고객 수를 조회할 수 있습니다. 앱 밖에 싣는 링크에는 무조건 붙입니다.

**붙이는 위치** — 링크 맨 끝에 `path=값`을 붙입니다.

| 링크 모양 | 붙이는 법 | 예 |
| --- | --- | --- |
| 중간에 `?`가 없음 | `?path=값` | `https://mobilebtv.com/home?path=106` |
| 중간에 `?`가 있음 | `&path=값` | `.../applink?type=coupon&id=6543210987654320&path=106` |
| `?` 뒤에 다른 URL이 들어 있음 | 안쪽 URL 끝에 `?path=값` | `.../applink?type=event_url&id={이벤트 페이지 주소}/index.html?path=106` |

> **주의** 단축 URL을 쓸 때는 **전체 URL에 path값을 먼저 붙인 뒤** 단축합니다. 단축 URL 뒤에 path값을 붙이면 앱에 들어갈 때 값이 사라집니다.

> 확인 필요: 원문의 예시 `https://mobilebtv.com/kids&path=106`은 `?`가 없는 링크인데 `&`로 붙어 있어 위 규칙과 다릅니다. 규칙대로라면 `?path=106`입니다.

### 경로별 path값

마케팅용으로 링크를 직접 고쳐 쓰는 경로입니다. 본인이 쓴 path값으로 oasis에서 실적을 조회합니다.

| 경로 | path값 | 설명 |
| --- | --- | --- |
| 홈페이지 | `hpqr` | 회사 홈페이지의 앱 다운로드 QR·앱 이동 메뉴로 앱 실행 후 특정 메뉴 이동 |
| 홈페이지 (시놉 이동) | `hpsynop` | 회사 홈페이지의 전시 콘텐츠로 앱 실행 후 특정 콘텐츠 시놉시스 이동 |
| 전단지 QR | `frqr` | 실물 전단지의 앱 다운로드 QR로 앱 실행 |
| 106 문자 | `106` | 106 번호로 받은 모바일 B tv 문자 속 링크 |
| 카카오 플러스친구 | `kakao` | 'B tv' 카카오 플러스친구로 받은 메시지 속 링크 |
| 네이버 검색 배너 | `naver` | 네이버에서 '모바일 B tv' 검색 후 배너 선택 |
| 시놉시스 콘텐츠 공유 | `synopshare` | 시놉시스의 공유하기로 받은 메시지 속 링크 |
| 시놉시스 콘텐츠 추천 | `synoprecomm` | 시놉시스의 추천하기로 받은 메시지 속 링크 |
| 이벤트 공유 | `event` | 이벤트 페이지의 공유하기로 받은 메시지 속 링크. 이벤트 페이지를 만들 때 개발에서 넣어 줌 |
| 가족 초대 | `familyinvite` | MY › B tv 연결관리 › 우리가족 B tv 연결 초대하기로 받은 링크 |
| STB 간편페어링 문자 | `stbinvite` | STB 설정의 '문자로 연결하기'로 받은 문자 속 링크 |
| STB 프로모션 배너 | `stbbanner` | STB 프로모션 배너 페이지의 QR·링크로 앱 실행 |
| OAP | `oap` | STB OAP의 QR·링크로 앱 실행 |
| 자체 발송 문자 | `campaign_mms` | 자체 마케팅용으로 보내는 모바일 B tv 문자 속 링크 |
| 유튜브 콘텐츠 채널 | `youtube` | 유튜브 콘텐츠 채널의 모바일 B tv 링크 |
| 유튜브 공식 기업 채널 | `youtubecorp` | 유튜브 공식 기업 채널의 모바일 B tv 링크 |
| STB 시놉시스 QR | `stbsynop` | STB 시놉시스에서 댓글 작성용으로 주는 QR |
| STB 엔딩 시놉시스 QR | `stbendsynop` | STB 엔딩 시놉시스에서 AI 쇼핑 정보 확인용으로 주는 QR (AI 쇼핑 탭 선택 상태로 이동) |
| SKT ZEM 부모앱 푸시 | `sktzemapp` | ZEM 부모앱 사용자 대상 푸시 속 링크 |
| 인스타그램 | `instagram` | 인스타그램 프로모션 링크 |
| 페이스북 | `facebook` | 페이스북 프로모션 링크 |
| 외부 커뮤니티 | `cmntpromo` | 외부 커뮤니티 홍보용 |
| 외부 앱 | `extapp` | 다른 앱 안의 프로모션으로 앱 실행 |
| 블로그 | `blog` | 블로그 프로모션 링크 |
| 미디어 에이전트 | `mediaagent` | 에이닷 앱의 미디어 에이전트로 VOD 시놉시스 진입 |

> 확인 필요: 원문 표가 칸이 섞여 있어 path값 일부는 줄바꿈을 이어 붙여 옮겼습니다(`synoprecomm`, `campaign_mms`, `youtubecorp`, `stbendsynop`, `mediaagent`). 원문 표로 한 번 확인하세요. 외부 광고 플랫폼 이름이 들어간 path값과 서비스가 중지된 앱의 path값은 뺐습니다.

## 메뉴별 바로가기 링크

### 앱 밖에서 쓰는 짧은 링크

문자·카카오톡에는 짧은 링크를 쓸 수 있습니다. path값을 붙여 씁니다.

| 메뉴 | 이동하는 곳 | 짧은 링크 | 전체 링크 |
| --- | --- | --- | --- |
| 홈 | 홈 | `https://mobilebtv.com/home` | `.../applink?type=menu&id=BP_01` |
| 무료 | GNB '무료' 선택 상태 | `https://mobilebtv.com/free` | `.../applink?type=menu&id=BP_04/NM2000000262/NM2000102805` |
| 무료 › Free채널 | Free채널 탭의 특정 채널 위치 | `https://mobilebtv.com/fast_ch?ch_id={채널 ID}` | `.../applink?type=fast_ch?ch_id={채널 ID}` |
| AI PICK | GNB 'AI PICK' 선택 상태 | `https://mobilebtv.com/aipick` | `.../applink?type=menu&id=BP_10/NM2000000262/NM2000102806` |
| 탐색 | GNB '탐색' 선택 상태 | `https://mobilebtv.com/search` | `.../applink?type=menu&id=BP_11/NM2000000262/NM2000102807` |
| MY | GNB 'MY' 선택 상태 | `https://mobilebtv.com/my` | `.../applink?type=menu&id=BP_09/NM2000000262/NM2000102808` |
| ZEM | ZEM 전용 화면 | `https://mobilebtv.com/kids` | `.../applink?type=menu&id=BP_07/07/NM2000000262/NM2000030087/NM2000031454` |
| 영화 | 탐색 › 영화 › 홈 | `https://mobilebtv.com/movie` | `.../applink?type=menu&id=BP_03_01/NM2000000262/NM2000105375/NM2000105969/NM2000105970` |
| TV다시보기 | 탐색 › TV다시보기 › 홈 | `https://mobilebtv.com/tv` | `.../applink?type=menu&id=BP_03_03/NM2000000262/NM2000105375/NM2000105745/NM2000105746` |
| OCEAN | 탐색 › OCEAN | `https://mobilebtv.com/ocean` | `.../applink?type=menu&id=BP_03_17/NM2000000262/NM2000105375/NM2000107905/NM2000107453` |
| 월정액 | 퀵메뉴 › 월정액 | `https://mobilebtv.com/monthly` | `.../applink?type=menu&id=BP_02/NM2000000262/NM2000000271` |

`...`는 `https://mobilebtv.com/view/v3.0`입니다.

> 확인 필요: Free채널 특정 채널 이동은 채널마다 채널 ID를 다르게 넣어야 해서 가능한지 검토가 필요하다고 원문에 적혀 있습니다.

### 이벤트 페이지 안에서 쓰는 링크

이벤트 페이지 안에서는 `btvplus://`로 시작하는 링크를 씁니다.

| 화면 | 형식 |
| --- | --- |
| 홈 (특정 메뉴·카드 포함) | `btvplus://menu?menus=BP_01//NM2000000262\|NM2000102804` |
| 무료 (특정 메뉴·카드 포함) | `btvplus://menu?menus=BP_04//NM2000000262\|NM2000102805` |
| AI PICK | `btvplus://menu?menus=BP_10//NM2000000262\|NM2000102806` |
| 탐색 (특정 카테고리 포함) | `btvplus://menu?menus=BP_03//NM2000000262\|NM2000102807` |
| 이벤트 메뉴 | `btvplus://event?menu_id={이벤트 ID}` |
| 이벤트 페이지 | `btvplus://event?event_url={이벤트 페이지 주소}` |
| MY | `btvplus://my` |
| B캐시 화면 | `btvplus://point={값}` |
| B캐시 입력 팝업 | `btvplus://point?extra={값}` |
| 쿠폰 화면 | `btvplus://coupon={값}` |
| 쿠폰 입력 팝업 | `btvplus://coupon?extra={값}` |
| B포인트 화면 | `btvplus://bpoint={값}` |
| B포인트 입력 팝업 | `btvplus://bpoint?extra={값}` |
| OK캐쉬백 카드 등록 | `btvplus://ocb/register` |
| 설정 | `btvplus://settings` |
| 일반 시놉시스 | `btvplus://synopsis?type={값}` (에피소드 ID) |
| 패키지 시놉시스 | `btvplus://synopsis?type={값}` (시리즈 ID) |
| ZEM (특정 메뉴·카드 포함) | `btvplus://menu?menus=BP_03/BP_03_04/NM2000000262\|NM2000098533\|NM2000030087` |
| 채널 B(FAST 채널) | `btvplus://fast_ch` |
| 채널 B 특정 콘텐츠 | `btvplus://fast_ch&ch_id={채널 ID}` |
| 채널 B 특정 콘텐츠 풀플레이어 | `btvplus://fast_ch&ch_id={채널 ID}&fullplayer=Y` |
| 가족 초대 | `btvplus://family_invite?pairing_token={토큰}&nickname=` |

특정 메뉴·카드까지 보내려면 메뉴 경로 끝에 `|이동할 메뉴 ID`를 이어 붙입니다.

> 확인 필요: 메뉴 경로의 `//`와 `|` 표기는 원문 그대로 옮겼습니다. 편성 전에 테스트로 열리는지 확인하세요.

## 다음에 볼 문서

| 문서 | 언제 보나 |
| --- | --- |
| [모바일 B tv 고객 Comm. 형태](PPC-M-02) | 링크를 실을 채널을 고를 때 |
| [모바일 B tv 프로모션 유형](PPC-M-01) | 이벤트 페이지 기획·테스트 순서를 볼 때 |
| [ACS 시스템 매뉴얼](PPC-ACS) | 앱푸쉬에 링크를 넣을 때 (단축 URL 규칙) |
