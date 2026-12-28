# cramfull notes

개인 노트 사이트입니다. → https://cramfull.github.io

## 새 글 추가하기

1. `content/` 아래 맞는 폴더에 `.md` 파일을 만듭니다.

   | 폴더 | 내용 |
   |---|---|
   | `Develop` | 개발하면서 알게 된 것 |
   | `Work` | 업무 방식과 기록 |
   | `Study` | 공부한 내용 |

   양식을 복사해서 시작하면 편합니다.

   ```bash
   cp content/templates/new-note.md content/Develop/db-index.md
   ```

2. 맨 위의 제목, 날짜, 태그를 고치고 본문을 씁니다.

   ```markdown
   ---
   title: DB 인덱스 정리
   date: 2026-12-29
   tags:
     - database
   ---

   본문. 다른 글은 [[파일이름]]으로 연결합니다.
   ```

3. GitHub에 올리면 잠시 뒤 사이트에 자동으로 반영됩니다.

   ```bash
   git add .
   git commit -m "DB 인덱스 정리 추가"
   git push
   ```

   배포 상태는 저장소의 **Actions** 탭에서 볼 수 있습니다.

## 공개 범위

이 저장소와 사이트는 누구나 볼 수 있습니다.

- 비공개 글은 `content/private/`에 둡니다. GitHub에 올라가지 않으므로 백업은 따로 해야 합니다.
- `draft: true`를 붙이면 사이트에서만 숨겨지고, 저장소에서는 그대로 보입니다.
- 한 번 올린 내용은 지워도 수정 이력에 남습니다.
