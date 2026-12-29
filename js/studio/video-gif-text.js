import {locale} from '../lang.js';

const strings={
  pick:['동영상 선택','Choose a video','動画を選択','选择视频','選擇影片'],
  replace:['다른 영상','Replace video','動画を変更','更换视频','更換影片'],
  loading:['동영상을 여는 중…','Opening video…','動画を開いています…','正在打开视频…','正在開啟影片…'],
  invalid:['동영상을 열 수 없어요. 이 브라우저에서 재생할 수 있는 MP4 또는 WebM을 선택해 주세요.','Could not open this video. Choose an MP4 or WebM that plays in your browser.','このブラウザで再生できる MP4 または WebM を選択してください。','请选择浏览器可播放的 MP4 或 WebM。','請選擇瀏覽器可播放的 MP4 或 WebM。'],
  range:['시작과 끝을 영상 안에서 0.04초 이상 간격으로 정해 주세요.','Choose a range of at least 0.04 seconds within the video.','動画内で0.04秒以上の範囲を選択してください。','请选择至少 0.04 秒的片段。','請選擇至少 0.04 秒的片段。'],
  limit:['이 설정에서 최대 @초까지 가능해요. 구간을 줄이거나 크기 또는 프레임 수를 낮춰 보세요.','Up to @ s at these settings. Shorten the clip or reduce the size or frame rate.','現在の設定では最大@秒です。範囲を短くするか、サイズやフレームレートを下げてください。','当前设置最多 @ 秒。请缩短片段或降低尺寸或帧率。','目前設定最多 @ 秒。請縮短片段或降低尺寸或影格率。'],
  tip:['양쪽 손잡이를 끌거나 시작과 끝을 초 단위로 입력하세요.','Drag the two handles or enter the start and end in seconds.','両端をドラッグするか、開始と終了を秒で入力します。','拖动两端或输入起止秒数。','拖曳兩端或輸入起迄秒數。'],
  help:['영상을 멈춘 뒤 현재 위치를 시작이나 끝으로 지정할 수도 있어요.','You can also pause the video and set either endpoint to the current position.','動画を一時停止し、現在位置を開始または終了に設定できます。','也可以暂停后将当前位置设为起点或终点。','也可暫停後將目前位置設為起點或終點。'],
  note:['선택한 구간만 소리 없이 반복됩니다.','Only the selection loops, without sound.','選択範囲を無音で繰り返します。','仅静音循环选中片段。','僅靜音循環選取片段。'],
  start:['시작 (초)','Start (s)','開始（秒）','开始（秒）','開始（秒）'],
  end:['끝 (초)','End (s)','終了（秒）','结束（秒）','結束（秒）'],
  from:['여기서 시작','Set start','ここから','设为起点','設為起點'],
  to:['여기서 끝','Set end','ここまで','设为终点','設為終點'],
  full:['전체 구간','Full video','全範囲','整段视频','完整影片'],
  loop:['구간 반복 재생','Loop selection','選択範囲を再生','循环播放选段','循環播放片段'],
  pause:['반복 정지','Stop loop','停止','停止循环','停止循環'],
  length:['선택 구간','Selection','選択範囲','选中片段','選取片段'],
  unit:['초',' s','秒','秒','秒'],
  frames:['프레임','frames','フレーム','帧','影格'],
  size:['긴 변','Long edge','長辺','长边','長邊'],
  fps:['초당 프레임','Frame rate','フレームレート','帧率','影格率'],
  cancel:['저장 취소','Cancel export','書き出しを中止','取消导出','取消匯出'],
  save:['GIF 저장','Save GIF','GIF を保存','保存 GIF','儲存 GIF'],
  saved:['저장 완료','Saved','保存しました','已保存','已儲存'],
  failed:['구간을 읽지 못했어요. 다른 구간이나 브라우저에서 다시 시도하세요.','Could not read this clip. Try another range or browser.','選択範囲を読み込めません。範囲またはブラウザを変更してください。','无法读取片段，请尝试其他范围或浏览器。','無法讀取片段，請嘗試其他範圍或瀏覽器。'],
};
const index=['ko','en','ja','zh-CN','zh-TW'].indexOf(locale);
export const text=Object.fromEntries(Object.entries(strings).map(([key,row])=>[key,row[index]??row[1]]));
