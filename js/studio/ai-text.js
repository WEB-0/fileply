import {locale} from '../lang.js';

const strings = {
  title:['GIF · 애니메이션','GIF & animation','GIF・アニメーション','GIF 与动画','GIF 與動畫'],
  size:['크기','Size','サイズ','尺寸','尺寸'],
  background:['배경','Background','背景','背景','背景'],
  white:['흰색','White','白','白色','白色'],
  gray:['연한 회색','Light gray','薄いグレー','浅灰色','淺灰色'],
  dark:['어두운 회색','Dark gray','濃いグレー','深灰色','深灰色'],
  gifTip:['드래그로 각도를, 휠이나 두 손가락으로 크기를 조절하세요. 이 구도로 GIF가 반복됩니다.','Drag to rotate and scroll or pinch to zoom. The GIF loops with this framing.','ドラッグで回転、スクロールやピンチで拡大できます。この構図でループ GIF を保存します。','拖动旋转，滚动或双指缩放。按当前构图保存循环 GIF。','拖曳旋轉，滾動或雙指縮放。按目前構圖儲存循環 GIF。'],
  open:['다른 파일 열기','Open another file','別のファイルを開く','打开其他文件','開啟其他檔案'],
  viewsTip:['그림을 누르면 해당 방향의 PNG만 저장합니다. 네 장을 모두 저장하려면 ZIP 저장을 선택하세요.','Select a view to save one PNG or save all four in a ZIP.','画像を押すと個別に PNG を保存します。ZIP で 4 枚すべてを保存できます。','点按图片可单独保存 PNG，也可将四张图片保存为 ZIP。','點選圖片可單獨儲存 PNG，也可將四張圖片儲存為 ZIP。'],
  model:['모델 준비','Prepare model','モデル準備','准备模型','準備模型'],
  views:['참고 이미지','Reference images','参考画像','参考图','參考圖'],
  motion:['애니메이션','Animation','アニメーション','动画','動畫'],
  spin:['360° 회전','360° spin','360° 回転','360° 旋转','360° 旋轉'],
  float:['위아래로 떠오르기','Float up and down','上下に浮かぶ','上下浮动','上下浮動'],
  rock:['좌우로 기울기','Rock side to side','左右に傾く','左右倾斜','左右傾斜'],
  duration:['반복 시간','Loop duration','ループ時間','循环时长','循環時間'],
  effect:['동작','Motion','動き','动作','動作'],
  seconds:['초','s','秒','秒','秒'],
  modelTip:['뼈대와 기존 동작을 빼고 기본 자세의 메시를 하나로 합칩니다.','Merges the meshes in the rest pose and removes the rig and existing animations.','ボーンと既存のアニメーションを除き、基本姿勢のメッシュを一つにまとめます。','移除骨骼和现有动画，将默认姿势下的网格合并为一个。','移除骨架和現有動畫，將預設姿勢下的網格合併為一個。'],
  motionTip:['기본 자세의 모델 전체에 새 동작 하나를 적용합니다. 원본은 그대로 유지됩니다.','Applies one new motion to the entire model from its rest pose. The original stays unchanged.','基本姿勢のモデル全体に新しい動きを一つ付けます。元のファイルは変更されません。','从默认姿势开始，给整个模型添加一个新动作。原文件保持不变。','從預設姿勢開始，為整個模型加入一個新動作。原始檔案保持不變。'],
  front:['정면','Front','正面','正面','正面'],
  right:['오른쪽','Right','右側','右侧','右側'],
  back:['뒷면','Back','背面','背面','背面'],
  left:['왼쪽','Left','左側','左侧','左側'],
  success:['저장했습니다.','Saved.','保存しました。','已保存。','已儲存。'],
  noMesh:['표면이 있는 3D 파일을 열어 주세요.','Open a 3D file with mesh surfaces.','面のある 3D ファイルを開いてください。','请打开包含网格面的 3D 文件。','請開啟包含網格面的 3D 檔案。'],
};
const i = ['ko','en','ja','zh-CN','zh-TW'].indexOf(locale);
export const aiText = Object.fromEntries(Object.entries(strings).map(([k,row]) => [k,row[i] ?? row[1]]));
