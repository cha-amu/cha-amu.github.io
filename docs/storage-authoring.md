# Storage repo 작성 규칙

`cha-amu/storage`는 메인 사이트가 읽는 정적 원본 저장소다. 글은 이 저장소의 Markdown 파일만을 원본으로 사용한다. 메인 사이트의 자료 화면 주소는 계속 `/archive/`이고, 실제 파일 URL은 `https://blog.chaamu.net/storage/...`를 쓴다. 예전 주소 `https://cha-amu.github.io/storage/...`도 새 주소로 리디렉트된다.

## 폴더 구조

```txt
posts/
  2026/
    first-post.md

assets/
  images/
    2026/
      sample.png
  files/
    2026/
      sample.pdf

manifests/
  posts.json
  assets.json

manifest.json
```

- `posts/`에는 직접 작성한 Markdown 글을 둔다.
- `assets/images/`에는 이미지 파일을 둔다.
- `assets/files/`에는 PDF, ZIP, TXT 같은 일반 파일을 둔다.
- `manifests/`와 `manifest.json`은 GitHub Actions가 생성하므로 직접 편집하지 않는다.

## 포스트 작성 양식

파일명은 사람이 읽을 수 있게 쓴다. UUID를 직접 만들 필요 없다.

```txt
posts/2026/my-first-post.md
```

본문은 frontmatter와 Markdown으로 작성한다.

```md
---
title: 첫 글
date: 2026-07-09
tags: [기록, 테스트]
status: published
excerpt: 목록과 검색에 보일 짧은 설명
---

본문을 Markdown으로 쓴다.

![이미지](../../assets/images/2026/sample.png)

[PDF 파일](../../assets/files/2026/sample.pdf)
```

## Frontmatter 필드

```txt
title      필수. 글 제목.
date       권장. YYYY-MM-DD 또는 ISO 날짜.
createdAt  선택. 최초 작성 시각을 보존할 때 ISO 날짜로 지정.
updatedAt  선택. 생략하거나 날짜만 쓰면 마지막 Git 커밋 시각을 사용.
publishedAt 선택. 공개 시각을 작성 시각과 따로 보존할 때 ISO 날짜로 지정.
tags       선택. [태그1, 태그2] 형식.
status     선택. published, draft, hidden 중 하나. 생략하면 published. published인 글만 사이트에 표시하고, 그 밖의 값은 표시하지 않는다.
excerpt    선택. 비워두면 본문에서 자동 생성.
id         선택. 보통 쓰지 않는다. 없으면 posts/... 경로로 자동 생성.
```

## 이미지와 파일 링크

포스트 안에서는 상대경로를 권장한다.

```md
![이미지](../../assets/images/2026/sample.png)
[첨부파일](../../assets/files/2026/sample.pdf)
```

메인 사이트는 이 상대경로를 `https://blog.chaamu.net/storage/...` URL로 풀어서 표시한다.

외부 URL도 가능하다.

```md
![외부 이미지](https://example.com/image.png)
[외부 링크](https://example.com/file.pdf)
```

## 유튜브 영상

유튜브 링크를 별도 줄에 두면 포스트 안에 썸네일과 재생 버튼이 표시되고, 누르면 그 자리에서 영상 플레이어가 열린다. 영상 제목을 함께 적는 형식을 권장한다.

```md
[영상 제목](https://youtu.be/kcu0r7O-TzY)
```

주소만 한 줄에 적어도 같은 방식으로 표시된다.

```md
https://www.youtube.com/watch?v=kcu0r7O-TzY
```

## 용어 사전 예시

용어 사전 「그거 이름이 뭐더라」의 용어 주소를 별도 줄에 두면 그 용어의 조작 예시가 글 안에 표시된다. 예시 이름을 함께 적는 형식을 권장한다. 이름은 화면 낭독기가 읽는 프레임 제목이 된다.

```md
[터널링 예시](https://whatsitcalled.chaamu.net/ko/tunneling/)
```

주소만 한 줄에 적어도 같은 방식으로 표시된다. 주소의 `ko`, `en`이 예시의 언어를 정한다. 문장이나 목록 안에 쓴 주소는 일반 링크로 남는다.

```md
https://whatsitcalled.chaamu.net/ko/tunneling/
```

## 자료 파일 업로드

이미지는 `assets/images/YYYY/` 아래에 둔다.

```txt
assets/images/2026/sample.png
```

이미지가 아닌 파일은 `assets/files/YYYY/` 아래에 둔다.

```txt
assets/files/2026/sample.pdf
assets/files/2026/reference.zip
```

자료 파일명은 아래 형식을 권장한다.

```txt
검색이름--태그1+태그2+태그3--짧은설명.확장자
```

예시:

```txt
assets/images/2026/고양이포즈--동물+레퍼런스--측면자세.webp
assets/files/2026/설정자료--pdf+설정집--캐릭터 문서.pdf
```

- `검색이름`은 자료 카드 제목이 된다.
- `태그1+태그2`는 자료 태그가 된다.
- `짧은설명`은 자료 설명이 된다.
- 필드 구분자는 `--`, 태그 구분자는 `+`를 쓴다.
- 파일명 안의 `_`는 표시할 때 공백처럼 처리한다.
- URL, 긴 설명, 여러 줄 메모는 파일명에 넣지 말고 같은 이름의 `.md` 파일에 넣는다.

생략도 가능하다.

```txt
검색이름--태그1+태그2.확장자
검색이름----짧은설명.확장자
--태그1+태그2--짧은설명.확장자
검색이름.확장자
```

모두 생략한 `.확장자` 파일명은 숨김 파일처럼 보일 수 있으므로 쓰지 않는다. 최소한 `untitled.png`처럼 이름을 둔다.

GitHub Actions가 파일 경로를 기준으로 자동 id를 만든다.

```txt
assets/images/2026/sample.png -> asset:assets/images/2026/sample.png
posts/2026/my-first-post.md   -> post:posts/2026/my-first-post.md
```

## 자료 긴 설명 사이드카

자료 파일과 같은 경로에 같은 파일명의 `.md`를 두면, 그 `.md`는 별도 자료로 노출되지 않고 해당 자료의 메타데이터로 사용된다.

```txt
assets/images/2026/고양이포즈--동물+레퍼런스--측면자세.webp
assets/images/2026/고양이포즈--동물+레퍼런스--측면자세.md
```

사이드카 예시:

```md
---
title: 고양이 포즈 참고
tags: [동물, 레퍼런스, 포즈]
sourceUrl: https://example.com/original-page
status: visible
sortOrder: 20
---

측면 자세 참고용 이미지.

- 여러 줄 설명 가능
- [관련 링크](https://example.com)
- 같은 폴더 파일 링크도 가능: [원본](./source.pdf)
```

사이드카가 있으면 아래 값은 파일명보다 우선한다.

```txt
title       자료 제목
tags        자료 태그. [태그1, 태그2] 형식
description 짧은 설명. 없으면 본문 전체를 설명으로 사용
sourceUrl   원본/출처 URL
status      visible, hidden, deleted
sortOrder   낮을수록 먼저 표시
```

본문은 Markdown으로 표시된다. 상대 링크는 storage repo의 같은 경로 기준으로 해석된다.

같은 이름의 실제 자료가 있으면 `.md`는 사이드카로 처리된다. 같은 이름의 실제 자료가 없으면 `.md`도 일반 파일 자료로 등록된다.

## 공개 상태와 sync 규칙

글의 원본은 `cha-amu/storage`의 Markdown 파일 하나다. D1에는 글 본문이나 공개 상태를 저장하지 않으며, 관리자 화면에서는 글을 편집하지 않는다.

- frontmatter의 `status: published`인 글만 아무 글 목록, 검색, 위키 연결에 표시한다. `draft`와 `hidden`은 사이트 목록에 표시하지 않는다.
- storage repo는 공개 저장소다. `draft`와 `hidden` 파일도 GitHub와 파일 URL로 누구나 읽을 수 있으므로 비공개 보관 용도로 쓰지 않는다.
- 글을 삭제하려면 storage repo에서 해당 Markdown 파일을 삭제하고 커밋한다. sync가 manifest에서 항목을 제거한다.
- sync는 `cha-amu/storage` repo의 `Sync storage repo` GitHub Actions에서 manifest를 다시 생성하고, D1에는 자료 표시 설정(asset override)만 동기화한다.
- `posts/**`, `assets/**`, sync 스크립트, `package.json`, sync workflow가 `main`에 push되면 실행된다. 주기 sync는 매시간 17분에 실행된다.
- storage에만 있는 자료 파일은 D1 asset override에 link-only 행으로 추가한다. 자료 표시 설정은 관리자 화면에서도 관리한다.
- `YYYY-MM-DD` 형식의 날짜는 사이트에서 시간 없이 표시한다. 업로드 시각까지 고정하려면 ISO 날짜를 쓰고, 정밀한 `updatedAt`이 없으면 Git 커밋 시각으로 보강한다.
- 글은 기존과 같이 `updatedAt`, `publishedAt`, `createdAt` 순으로 날짜를 골라 최신순으로 정렬한다.

## 수동 sync 실행

GitHub 웹에서 실행한다.

```txt
1. https://github.com/cha-amu/storage 로 이동
2. Actions 탭 클릭
3. Sync storage repo 선택
4. Run workflow 클릭
5. Branch가 main인지 확인
6. Run workflow 실행
```

수동 실행 후 같은 Actions 화면에서 초록색 체크로 끝나면 성공이다. 실행 중 manifest나 자료 사이드카 변경이 생기면 `github-actions[bot]`이 `Sync storage manifests` 커밋을 자동으로 만든다. 바뀐 내용이 없으면 `generatedAt`도 그대로 두므로 커밋을 만들지 않는다.

## sync 확인 방법

Actions 실행 상태:

```txt
cha-amu/storage > Actions > Sync storage repo
```

사이트 반영 상태:

```txt
https://blog.chaamu.net/storage/manifests/assets.json
https://blog.chaamu.net/storage/manifests/posts.json
```

새 파일을 올렸다면 각 manifest의 `generatedAt`이 최근 시간으로 바뀌고, 새 파일 경로가 `assets` 또는 `posts` 배열에 들어 있으면 storage Pages 쪽 반영은 끝난 것이다. 메인 사이트 `/archive/`와 `/posts/`는 각 manifest를 읽는다.

로컬에서 D1을 건드리지 않고 manifest 생성만 확인하려면 storage repo에서 dry-run을 실행한다.

```sh
STORAGE_SYNC_DRY_RUN=1 npm run sync
```

D1 자료 표시 설정까지 쓰는 로컬 sync는 `API_URL`과 `STORAGE_SYNC_SECRET`이 필요하므로, 보통은 GitHub Actions 수동 실행을 쓴다. 관리자 비밀번호나 관리자 세션은 사용하지 않는다. `API_URL`은 게이트웨이 주소 `https://cha-amu-gateway.cha-amu.workers.dev/api`를 사용한다.

## 직접 편집하지 않는 파일

아래 파일은 자동 생성물이다.

```txt
manifests/posts.json
manifests/assets.json
manifest.json
```

필요하면 GitHub Actions의 `Sync storage repo` workflow를 수동 실행한다.
