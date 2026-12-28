# Fileply · Microsoft Store 등록 초안

무료 · 생산성 · Windows 데스크톱 · 앱 계정이나 로그인 불필요

## 한국어

**짧은 설명**

탐색기에서 파일을 선택하고 / 키를 누르세요. PDF 병합, 사진 크기 조정, 영상 변환을 한 창에서 시작할 수 있습니다.

**설명**

Microsoft Edge WebView2 런타임 131.0.2903.40 이상과 .NET Framework 4.8이 필요합니다. 일부 도구는 처음 사용할 때 변환 모듈이나 AI 모델을 다운로드합니다.

Fileply를 실행하고 탐색기나 바탕 화면에서 파일을 선택한 뒤 / 키를 누르세요. 작업창에 파일을 직접 끌어 놓아도 됩니다.

- 여러 PDF의 순서를 바꾸고 하나로 합치세요.
- 사진 크기와 형식을 바꾸고 결과를 새 파일로 저장하세요.
- 동영상이나 오디오 파일을 변환하세요.

일반 파일 변환은 사용자의 기기에서 처리합니다. 기기 간 전송이나 공유를 선택하면 지정한 상대나 앱에 자료가 전달됩니다. 작업창을 닫아도 단축키는 유지됩니다. 작업 표시줄 알림 영역의 Fileply 아이콘을 우클릭해 단축키를 끄거나 앱을 종료할 수 있습니다.

[개인정보 안내](https://fileply.kr/about/ko.html#privacy) · [지원](https://github.com/WEB-0/fileply/issues)

## English

**Short description**

Select files in Explorer and press / to merge PDFs, resize photos or convert media in one workspace.

**Description**

Requires Microsoft Edge WebView2 Runtime 131.0.2903.40 or later and .NET Framework 4.8. Some tools download converters or AI models on first use.

Start Fileply, select files in File Explorer or on your desktop and press /. You can also drag files into the workspace.

- Reorder and combine PDFs.
- Resize photos and export them in a new format.
- Convert video or audio files.

Standard conversions run on your device. Choosing transfer or sharing sends data to the recipient or app you select. The shortcut stays available when you close the workspace. Right-click Fileply in the notification area to pause the shortcut or quit. The native tray menu is in Korean.

[Privacy](https://fileply.kr/about/#privacy) · [Support](https://github.com/WEB-0/fileply/issues)

## Certification notes

**runFullTrust**

Fileply is a WinForms desktop application that runs at the current user's privilege level. It needs Explorer COM access to identify the active selection, RegisterHotKey for the selection shortcut, a notification area icon and WebView2 to present the local workspace. It checks the active file list and selection before registering the shortcut and rechecks focus before opening files. It passes read-only handles for those files to the workspace. It does not log keystrokes or request elevation.

Microsoft Store controls native package updates. Fileply checks fileply.kr for signed web workspace assets at launch and periodically. Update requests exclude selected files, names and paths. The app includes a built-in workspace.

**Test steps**

1. Quit any portable Fileply instance. Launch the Store app from Start. No sign-in is required.
2. Select two local PDFs in Explorer. Press the main keyboard / key on a US English or Korean layout. Check that both files open. Try PDF merge and save the result.
3. Type / in a text editor. The app should leave text input alone.
4. Close the window. Right-click the notification area icon to toggle 단축키 사용 (shortcut) or choose 종료 (quit).
