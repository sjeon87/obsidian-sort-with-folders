# Sort with Folders

[English](README.md) | **한국어**

<a href="https://www.buymeacoffee.com/lungo" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="41" width="174"></a>

Obsidian 파일 탐색기(File Explorer)에서 **생성일** 또는 **수정일** 기준으로 정렬할 때 **폴더도 날짜 정렬 범위에 포함**해 주는 플러그인입니다. 데스크톱(macOS, Windows, Linux)과 모바일(iOS, Android) 모두에서 동작합니다.

👉 **[Obsidian 커뮤니티 플러그인에서 설치하기](https://community.obsidian.md/plugins/sort-with-folders)**

기본 Obsidian 파일 탐색기는 정렬 기준을 **수정 시간**이나 **생성 시간**으로 바꿔도 폴더를 항상 상단에 고정한 채 이름순(A→Z)으로만 정렬합니다. **Sort with Folders**는 파일 탐색기의 기본 정렬 메뉴를 그대로 사용하면서 폴더에도 생성일·수정일 정렬을 적용합니다.

## 주요 기능

- **기본 정렬 메뉴 그대로 연동**: 파일 탐색기 헤더의 정렬 옵션을 그대로 사용합니다.
  - 수정 시간 (최신순 / 오래된순)
  - 생성 시간 (최신순 / 오래된순)
  - 선택 옵션: 파일 이름 역순(Z→A) 정렬 시 폴더도 역순 정렬
- **폴더 배치 방식 선택**:
  - **폴더와 파일을 날짜순으로 통합 정렬** (기본값): 폴더와 파일을 구분하지 않고 날짜 기준으로 함께 정렬합니다.
  - **폴더 상단 유지**: 폴더는 파일 위에 유지하되, 폴더끼리 날짜순으로 정렬합니다.
- **폴더별 정렬**: 폴더 컨텍스트 메뉴 또는 **설정 → Sort with Folders**에서 폴더마다 파일 이름·수정 시간·생성 시간 기준 정렬 순서를 지정할 수 있습니다. 규칙은 해당 폴더와 하위 폴더에 적용되며, 더 가까운 폴더의 규칙이 우선합니다.
- **일관되고 정확한 폴더 날짜 산출 방식**:
  - **하위 파일 재귀 기준 (기본값)**: 폴더 안의 모든 하위 파일 중 가장 최근 `mtime`을 수정일로, 가장 오래된(또는 가장 최근) `ctime`을 생성일로 계산합니다. 빈 폴더는 `vault.adapter.stat()`을 통해 OS 파일시스템 메타데이터로 자동 폴백합니다.
  - **하이브리드**: 수정일은 하위 파일 최신 `mtime`을 사용해 노트 수정 시 폴더가 위로 올라오게 하고, 생성일은 OS 폴더의 `adapter.stat().ctime`을 우선 사용합니다(미지원/0일 때 하위 파일로 폴백).
  - **OS 파일시스템 메타데이터 우선**: `vault.adapter.stat()`의 폴더 `ctime`/`mtime`을 우선 사용하고, 모바일·Linux·동기화 환경 등에서 값이 없거나 `0`이면 하위 파일 기준으로 자동 폴백합니다.
- **빠르고 가벼운 성능**: 정렬 1회당 하위 파일 계산은 메모리에서 메모이제이션되며, 디스크 I/O가 필요한 `adapter.stat()` 조회는 동시성 제한 큐와 캐시, 디바운스 재정렬로 UI 끊김 없이 처리합니다.
- **데스크톱 & 모바일 지원**: Node.js나 Electron 전용 API 없이 순수 Obsidian API만 사용합니다.
- **명령어 팔레트 지원**:
  - `Toggle sorting` (폴더 날짜 정렬 켜기/끄기)
  - `Toggle mixing folders with files` (폴더·파일 통합 정렬 / 폴더 상단 고정 전환)
  - `Refresh cached folder timestamps` (캐시된 폴더 타임스탬프 새로고침)

## 개인정보 및 고지 사항

- **100% 로컬 동작**: 외부 네트워크 통신, 계정 연동, 유료 결제, 광고, 볼트 외부 파일 접근 및 텔레메트리가 전혀 없습니다.

## 설치 방법

### 커뮤니티 플러그인에서 설치 (권장)

1. Obsidian **설정 → 커뮤니티 플러그인 → 탐색(Browse)**을 엽니다.
2. **Sort with Folders**를 검색하거나 [플러그인 페이지](https://community.obsidian.md/plugins/sort-with-folders)에서 엽니다.
3. **설치(Install)** 후 **활성화(Enable)**합니다.

### BRAT으로 설치

1. Obsidian에서 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 플러그인을 설치하고 활성화합니다.
2. BRAT 설정 → **Add Beta plugin**을 클릭합니다.
3. `sjeon87/obsidian-sort-with-folders`를 입력하고 **Add Plugin**을 누릅니다.
4. **설정 → 커뮤니티 플러그인**에서 **Sort with Folders**를 활성화합니다.

### 수동 설치

1. 최신 GitHub Release에서 `main.js`와 `manifest.json`을 다운로드합니다.
2. `<YOUR_VAULT>/.obsidian/plugins/sort-with-folders/` 폴더에 두 파일을 복사합니다.
3. Obsidian을 새로고침한 뒤 **설정 → 커뮤니티 플러그인**에서 **Sort with Folders**를 활성화합니다.

## 개발 및 빌드

```bash
npm install
npm run lint
npm run build
npm test
```

## 라이선스

[MIT](LICENSE)
