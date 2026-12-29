# Fileply Microsoft Store 패키지

Windows 10 버전 2004 이상과 Windows 11에서는 [Microsoft Store](https://apps.microsoft.com/detail/9P96N0CDM12D)에서 Fileply를 설치하고 시작 메뉴에서 한 번 실행하세요. 별도 EXE를 받을 필요가 없습니다. 앱이 실행 중일 때 파일 탐색기에서 파일을 선택하고 `/`를 누르면 작업창이 열립니다.

- GitHub Pages 배포 검사는 Windows에서 **시험용 식별자**로 MSIX를 만들고 다시 풀어 파일과 아이콘을 비교합니다. 압축을 푼 앱에서 단축키 등록, 탐색기 연동과 WebView2 파일 열기를 검사합니다. 이 시험용 파일은 제출하거나 배포하지 않습니다.
- 홈페이지 변경은 서명된 작업 화면에 반영됩니다. 앱 본체를 바꾸려면 버전을 올려 Store에 다시 제출해야 합니다. 심사와 게시가 끝나면 사용자의 Store 업데이트 설정에 따라 적용됩니다. 스토어판에는 EXE 교체 기능이 없습니다.
- 탐색기에서 HOX·ODT 파일을 `/`로 열려면 스토어판 **2.2.2.0 이상**이 필요합니다. 지원하지 않는 버전에서는 작업창에서 **파일 선택**을 누르거나 파일을 끌어 놓으세요.

## 스토어 업데이트 제출과 확인

1. [Partner Center](https://partner.microsoft.com/dashboard)의 Fileply 제품 ID 정보에서 Package/Identity/Name, Package/Identity/Publisher, Package/Properties/PublisherDisplayName을 그대로 사용합니다. 제품 페이지의 Store ID와 패키지 이름은 별개입니다.
2. Windows에서 저장소 루트로 이동해 PowerShell 7, Visual Studio Build Tools의 C# 컴파일러, Windows SDK, Python 3을 준비합니다. 아래 변수에 실제 등록 정보를 사용하고 출력은 새 파일로 지정합니다. 마지막 버전 자리는 0으로 둡니다.

```powershell
pwsh ./desktop/store/package.ps1 -IdentityName $identityName -Publisher $publisher -PublisherDisplayName $publisherDisplayName -DisplayName Fileply -Version 2.2.2.0 -WindowsTest -Output "$env:TEMP\Fileply-2.2.2.0.msix"
```

3. 체크섬과 검사 결과를 확인합니다. [등록 문안](listing.md), 실제 앱 화면, 개인정보 안내와 권한 사유를 준비하고 등급과 배포 지역을 확인합니다. 스토어 서명은 [Microsoft에서 처리](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)합니다. 저장소에 계정 정보, 인증서나 키를 추가하지 마세요.
4. 스토어 테스트 배포에서 설치, 시작 메뉴 실행, 탐색기 파일 선택과 단축키, 텍스트 입력, 종료, 제거를 확인합니다. 이전 패키지에서 재설치 없이 업데이트한 뒤 탐색기에서 HOX와 ODT 예시 파일을 함께 선택하고 `/`를 눌러 두 파일이 작업창에 열리는지 확인합니다.
5. 게시 후 [Windows 설치 화면](https://fileply.kr/?lang=ko&install=windows)의 Microsoft Store 버튼으로 Fileply 제품 페이지를 열어 게시자와 설치 여부를 확인합니다. 홈페이지에 배포한 커밋에서 `python3 scripts/store-watch/verify-live.py`로 설치 링크와 서명된 작업 화면을 검증합니다.
