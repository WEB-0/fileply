// Original, silent motion illustrations. The timeline uses only fictitious
// data, with no access to the real editors, local files or keyboard events.
const ko = document.documentElement.lang === 'ko';
const t = (kr, en) => ko ? kr : en;
const graphite = 'url(#tour-graphite)', ink = '#1b2636', muted = '#52667b', blue = '#1766cf';
const group = (id,body) => `<g data-part="${id}">${body}</g>`;
const box = (x,y,w,h,r,fill,stroke='none') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
const label = (x,y,copy,size=18,weight=570,fill=ink,align='start') =>
  `<text x="${x}" y="${y}" text-anchor="${align}" font-size="${size}" font-weight="${weight}" fill="${fill}">${copy}</text>`;
const path = (d,stroke,width=2,fill='none') => `<path d="${d}" stroke="${stroke}" stroke-width="${width}" fill="${fill}"/>`;
const check = (x,y) => `<circle cx="${x}" cy="${y}" r="10" fill="#17805b"/>${path(`M${x-4.5} ${y}l3.1 3.1 6-6.4`,'white',2.3)}`;
function button(x,y,width,caption) {
  return box(x,y,width,36,11,graphite)+label(x+width/2,y+24,caption,16,620,'white','middle');
}
function title(name) {
  return `<g transform="translate(40 34)">
    ${path('M0 3Q0 0 3 0H15L23 8V26Q23 29 20 29H3Q0 29 0 26Z','#c0cbda',1,'white')}
    ${path('M15 0V8H23','none',0,'#d4dce7')}${box(-3,12,27,14,3,'#c94345')}
    ${label(10.5,22.5,'PDF',10,740,'white','middle')}</g>${label(77,56,name,19,630)}`;
}
function player(markup) {
  return `<div class="sc-scene tour-scene" aria-hidden="true">
    <svg class="tour-film" viewBox="0 0 540 306" xmlns="http://www.w3.org/2000/svg" focusable="false">
      <defs>
        <linearGradient id="tour-graphite" x2=".15" y2="1">
          <stop stop-color="#394657"/><stop offset="1" stop-color="#151b23"/>
        </linearGradient>
        <linearGradient id="tour-surface" x2=".18" y2="1">
          <stop stop-color="#fff"/><stop offset="1" stop-color="#edf2f9"/>
        </linearGradient>
      </defs>
      <g class="tour-surface">${box(21,18,498,271,19,'url(#tour-surface)','#fff')}</g>
      ${path('M22 79H518','#dce4ef',1)}
      ${markup}
      <g data-part="pointer" class="tour-pointer">
        ${group('pulse','<circle r="19" stroke="#3789ed" stroke-width="2.5" fill="#3085ed22"/>')}
        ${path('M0 0L2 24L8.2 17.5L14 29L19.5 26.4L13.5 15L23 14.5Z','#fff',1.7,'#151d2a')}
      </g>
    </svg>
  </div>`;
}

// Coordinates stay in the drawing's own space even when a phone resizes.
function timeline(root) {
  const parts = Object.fromEntries([...root.querySelectorAll('[data-part]')].map(n=>[n.dataset.part,n]));
  const progress = (ms,a,b) => Math.max(0,Math.min(1,(ms-a)/(b-a)));
  const ease = x => x*x*(3-2*x);
  const move = (node,x,y,scale=1) => node.setAttribute('transform',`translate(${x} ${y}) scale(${scale})`);
  const set = (node,copy) => { if (node.textContent !== copy) node.textContent = copy; };
  function point(ms,keys,clicks,hideAt) {
    const i = keys.findIndex(([at])=>at>ms);
    const [a,x,y] = keys[i<0 ? keys.length-1 : Math.max(0,i-1)];
    const [b,u,v] = i>0 ? keys[i] : [a+1,x,y];
    const p = ease(progress(ms,a,b));
    const tap = clicks.find(time=>ms>=time-120 && ms<time+480);
    const ring = progress(ms,tap ?? ms,(tap ?? ms)+480);
    const press = tap ? Math.max(0,1-Math.abs(ms-tap)/120) : 0;
    // Keep the pointer anchored while holding a click between identical keys.
    const arc = u===x && v===y ? 0 : 8*Math.sin(Math.PI*p);
    move(parts.pointer,x+(u-x)*p,y+(v-y)*p-arc,1-.17*press);
    parts.pointer.style.opacity = 1-progress(ms,hideAt,hideAt+250);
    parts.pulse.style.opacity = ring>0 ? 1-ring : 0;
    move(parts.pulse,0,0,.3+ring);
  }
  return {n:parts,progress,ease,point,move,set};
}

function edit() {
  return player(
    group('file',title(t('일정.pdf','Schedule.pdf')))+
    group('save',button(378,31,121,t('수정본 저장','Save copy')))+
    group('saved',check(405,49)+label(423,55,t('저장 완료','Saved'),16,640,'#147050'))+
    box(37,94,261,179,11,'white','#dce3ec')+
    box(56,113,24,4,2,blue)+label(56,148,t('현장체험학습','Field trip'),24,720)+
    path('M56 161H277','#d9e1ec',1)+
    label(56,194,t('장소','Venue'),17,520,muted)+label(139,194,t('과학관','Museum'),19,610)+
    label(56,239,t('출발','Time'),17,520,muted)+
    group('selection',box(128,211,103,39,6,'#e9f3ff',blue))+
    group('value',label(139,239,'14:00',25,670))+
    box(313,94,190,179,11,'white','#dce3ec')+
    label(329,126,t('바꿀 글자','Replacement text'),ko?18:16,610)+
    box(329,140,158,44,9,'#f8fafd','#c8d3df')+
    group('field',box(329,140,158,44,9,'none',blue))+
    group('highlight',box(339,148,65,28,4,'#c8dfff'))+
    group('entry',label(342,169,'14:00',21,590))+
    group('caret',path('M0 150V174',blue,2))+
    group('apply',button(329,216,158,t('적용','Apply')))
  );
}
function animateEdit(root) {
  const {n,point,set,move} = timeline(root);
  return ms=>{
    const chosen=ms>=1250, applied=ms>=5500, saved=ms>=7700;
    point(ms,[[0,255,258],[330,255,258],[1250,195,236],[1920,195,236],[2810,381,159],
      [3240,381,159],[3660,454,192],[4780,454,192],[5500,421,235],[6410,421,235],[7700,454,47]],[1250,2810,5500,7700],7860);
    n.selection.style.opacity=applied ? 0 : chosen ? 1 : .64;
    n.apply.style.opacity=chosen && !applied ? 1 : .45;
    n.save.style.opacity=saved ? 0 : applied ? 1 : .45;
    n.saved.style.opacity=Number(saved);
    n.highlight.style.opacity=Number(ms>=2810 && ms<3500);
    n.field.style.opacity=Number(ms>=2810 && !applied);
    const count=Math.max(0,Math.min(5,Math.floor((ms-3500)/194)+1));
    set(n.entry.firstChild,!chosen?'':count?'15:00'.slice(0,count):'14:00');
    n.caret.style.opacity=Number(count>0 && ms<5000);
    move(n.caret,344+count*13-(count>=3?6:0),0);
    set(n.value.firstChild,applied?'15:00':'14:00');
    n.value.firstChild.setAttribute('fill',applied?blue:ink);
    set(n.file.lastChild,saved?t('일정_수정.pdf','Schedule_edited.pdf'):t('일정.pdf','Schedule.pdf'));
  };
}

const phone = '010-0000-0000';
function redact() {
  const compare = (x, name, masked) =>
    box(x,107,224,106,12,'white','#dce3ec')+
    label(x+112,140,name,17,620,muted,'middle')+
    (masked ? box(x+17,157,190,35,0,'#000') : label(x+112,183,phone,23,640,ink,'middle'));
  return player(
    group('before',title(t('신청서.pdf','Form.pdf'))+button(ko?351:312,31,ko?148:187,t('가려서 저장하기','Save redacted PDF'))+
      box(48,95,444,176,13,'#fff','#dce3ec')+
      label(74,134,t('참가 신청서','Registration'),23,710)+
      group('color',box(385,110,84,34,10,'#f1f4f8')+box(395,119,16,16,3,'#000')+label(418,133,t('검정','Black'),16,600))+
      path('M74 151H466','#dce4ed',1)+
      label(74,187,t('활동','Activity'),18,540,muted)+label(211,187,t('과학 교실','Science club'),20,600)+
      label(74,240,t('연락처','Phone'),18,540,muted)+label(211,240,phone,24,650)+
      group('cover',box(0,0,218,42,0,'black'))+
      group('handles',box(199,209,222,46,1,'none',blue)+
        [[196,206],[418,206],[196,252],[418,252]].map(([x,y])=>box(x,y,6,6,1,'white',blue)).join(''))
    )+
    group('after',title(t('신청서_가림.pdf','Form_redacted.pdf'))+
      check(405,49)+label(423,55,t('저장 완료','Saved'),16,640,'#147050')+
      compare(39,t('원본','Original'),false)+compare(277,t('저장본','Saved copy'),true)+
      check(ko?122:91,248)+label(ko?142:110,254,t('가린 쪽에서 추출된 글자 0자','No text extracted on this page'),19,600,'#235046'))
  );
}
function animateRedact(root) {
  const {n,point,progress,ease,move} = timeline(root);
  return ms=>{
    const x=ease(progress(ms,1250,2760)), done=ease(progress(ms,6120,6590));
    point(ms,[[0,122,180],[430,122,180],[1250,201,211],[2760,419,253],[3390,419,253],
      [4200,453,199],[4780,453,199],[5880,442,48]],[5880],6010);
    // The pointer and rectangle share the same endpoints. Dragging uses a straight line.
    if(ms>=1250 && ms<=2760) move(n.pointer,201+218*x,211+42*x);
    n.cover.setAttribute('transform',`translate(201 211) scale(${x} ${x})`);
    n.handles.style.opacity=Number(ms>=2760 && ms<5880);
    n.before.style.opacity=1-done;
    n.after.style.opacity=done;
    move(n.after,0,(1-done)*14);
  };
}

const photos = [
  [t('산책길.jpg','Trail.jpg'),3600,480,'#beddf0','#6a91af','#355675'],
  [t('노을.jpg','Sunset.jpg'),3000,450,'#ffdfb5','#db9075','#805975'],
  [t('호수.jpg','Lake.jpg'),2400,420,'#c2e8df','#60a699','#296264'],
];
function compress() {
  const rows=photos.map(([name,size,,sky,mid,dark],i)=> group('row'+i,
    `<g transform="translate(38 ${93+i*60})">
      ${box(0,0,464,53,11,'white','#dde5ef')}
      <g transform="translate(10 8)">
        ${box(0,0,51,37,6,sky)}
        <circle cx="${[36,16,27][i]}" cy="${[9,14,10][i]}" r="${i===1?8:5}" fill="#fffbee"/>
        ${path('M0 27L14 12L26 22L35 16L51 26V31H0Z','none',0,mid)}
        ${path(i===1?'M0 27L25 30L51 19V31Q51 37 45 37H6Q0 37 0 31Z':'M0 20L23 29L40 23L51 27V31Q51 37 45 37H6Q0 37 0 31Z','none',0,dark)}
      </g>${label(74,33,name,18,610)}
      ${box(174,22,153,10,5,'#e3eaf2')}
      ${group('bar'+i,box(174,22,153*size/3600,10,5,'#6a94cb'))}
      ${group('size'+i,label(421,33,(size/1000).toFixed(1)+' MB',17,620,ink,'end'))}
      ${group('check'+i,check(441,27))}
    </g>`
  )).join('');
  return player(
    group('count',label(42,56,t('사진 3장','3 photos'),20,680))+
    group('total',label(ko?130:136,56,'9.0 MB',18,550,muted))+
    group('limit',box(38,30,292,39,10,'#fff','#c5d0df')+label(51,56,t('목표 용량으로','Target size'),17,600)+
      group('cap',label(ko?166:164,56,t('500 KB 이하','500 KB each'),17,650,blue))+
      path('M303 47l5 5 5-5',muted,1.8))+
    group('run',button(354,31,148,t('용량 줄이기','Compress')))+
    group('zip',button(310,31,192,t('모두 받기 (ZIP, 3개)','Download all (ZIP, 3)')))+rows
  );
}
function animateCompress(root) {
  const {n,point,progress,ease,move,set} = timeline(root);
  return ms=>{
    const target=ms>=2320 && ms<6630, final=ms>=6630;
    point(ms,[[0,363,250],[630,363,250],[1920,156,125],[2320,156,125],[3190,306,49],
      [3750,306,49],[4460,442,49],[4740,442,49],[5320,475,82],[7130,475,82],[8110,460,52]],[3190,4460,8110],8300);
    n.limit.style.opacity=Number(target);
    n.cap.style.opacity=Number(ms>=3190);
    n.run.style.opacity=final ? 0 : ms<3190 || ms>=4460 ? .45 : 1;
    n.zip.style.opacity=Number(final);
    n.count.style.opacity=Number(!target && !final);
    n.total.style.opacity=Number(!target);
    set(n.total.firstChild,final?'9.0 MB → 1.35 MB':'9.0 MB');
    move(n.total,final?(ko?-88:-94):0,0);
    for(const [i,[,from,to]] of photos.entries()){
      const enter=ease(progress(ms,i*180,i*180+780));
      const p=ease(progress(ms,4670+i*370,5780+i*370));
      const kb=Math.round(from+(to-from)*p);
      n['row'+i].style.opacity=.24+.76*enter;
      move(n['row'+i],-32*(1-enter),5*(1-enter));
      const bar=n['bar'+i].firstChild;
      bar.setAttribute('width',153*kb/3600);
      bar.setAttribute('fill',p===1?'#238467':'#6a94cb');
      set(n['size'+i].firstChild,kb>=1000?(kb/1000).toFixed(1)+' MB':kb+' KB');
      n['check'+i].style.opacity=Number(p===1);
    }
  };
}

// Five columns, two visible rows. Each stop is a row offset; derive both
// the pointer and the saved strip from the same page numbers as the grid.
const columns=5, rowHeight=95, pageCount=60;
const pageX=i=>82+92*(i%columns);
const pageRow=i=>Math.floor(i/columns);
const stops=[
  {from:640, to:1460, row:2, picks:[[12,2300],[15,3260]]},
  {from:3650,to:4510, row:5, picks:[[28,5060]]},
  {from:5400,to:6200, row:7, picks:[[43,6740]]},
  {from:7120,to:7980, row:10,picks:[[57,8500]]},
];
const picks=stops.flatMap(stop=>stop.picks);
const saveAt=9740;

function thumbnail(page) {
  const [accent,tint]=[
    ['#3976bb','#c5ddf5'],['#258578','#c0e4dc'],['#936bb7','#e2d6ed'],
    ['#cf793c','#f7d8b9'],['#4e66ab','#d2dcf8'],
  ][(page+pageRow(page-1))%5];
  const lines=path('M-18 46H18M-18 51H18M-18 56H5','#c4cfde',2.2);
  const layouts=[
    box(-19,18,38,22,2,tint)+'<circle cx="8" cy="24" r="4" fill="white"/>'+
      path('M-19 37L-8 25 2 34 8 29 19 38V40H-19Z','none',0,accent),
    box(-19,18,38,22,2,tint)+path('M-15 34l9-7 8 4 12-10',accent,2.4),
    path('M-18 19H15M-18 24H6M-18 34H18M-18 39H13','#b1bfd0',2.2),
    box(-18,27,7,13,1,tint)+box(-8,22,7,18,1,accent)+box(2,30,7,10,1,tint)+box(12,17,7,23,1,accent),
    box(-19,17,38,6,1,accent)+box(-19,25,38,6,1,tint)+box(-19,33,38,6,1,tint)+path('M-6 17V39','white',1.6),
  ];
  return box(-26,1.5,52,65,4,'#223e6014')+box(-26,0,52,65,4,'white','#ccd7e4')+
    box(-19,8,20+page%3*4,4,2,accent)+layouts[(2*page+Math.floor((page-1)/20))%layouts.length]+lines;
}

function split() {
  const pages=Array.from({length:pageCount},(_,i)=>{
    const page=i+1, chosen=picks.some(([n])=>n===page);
    const mark=chosen ? group('pick'+page,
      box(-29,-3,58,71,7,'#368cfa10',blue)+
      '<circle cx="24" cy="6" r="10" fill="#1766cf" stroke="white"/>'+
      path('M20 6l3 3 5.6-6','white',2.1)+
      box(-19,69,38,19,9.5,blue)+label(0,84,page,16,690,'white','middle')) : '';
    return `<g transform="translate(${pageX(i)} ${90+pageRow(i)*rowHeight})">
      <g id="split-page-${page}">${thumbnail(page)}</g>
      ${label(0,84,page,16,610,muted,'middle')}${mark}</g>`;
  }).join('');
  const strip=picks.map(([page],i)=>group('savedPage'+i,
    `<use href="#split-page-${page}"/>`+label(0,86,page,17,660,blue,'middle')
  )).join('');
  return player(
    '<defs><clipPath id="split-viewport"><rect x="32" y="81" width="465" height="197"/></clipPath></defs>'+
    group('splitGrid',title(t('자료집.pdf','Guide.pdf'))+
      group('counter',label(238,55,'',16,610,blue,'middle'))+
      group('save',button(316,31,188,''))+
      '<g clip-path="url(#split-viewport)">'+group('pages',pages)+'</g>'+
      box(502,92,4,180,2,'#dbe3ed')+group('thumb',box(502,92,4,30,2,'#8596ab')))+
    group('splitResult',title(t('자료집_추출.pdf','Guide_Extract.pdf'))+
      check(405,49)+label(423,55,t('저장 완료','Saved'),16,640,'#147050')+
      label(252,126,t('60쪽','60 pages'),22,580,muted,'end')+
      path('M265 118h19m-6-6 6 6-6 6',muted,2.2)+
      label(298,126,t('5쪽','5 pages'),24,730,blue)+strip)
  );
}

function animateSplit(root) {
  const {n,progress,ease,point,move,set}=timeline(root);
  const keys=[[0,391,230],[1420,352,201]];
  for (const {row,picks} of stops) {
    for (const [page,at] of picks) {
      const x=pageX(page-1), y=123+(pageRow(page-1)-row)*rowHeight;
      keys.push([at-110,x,y],[at+355,x,y]);
    }
  }
  keys.push([saveAt-90,425,50]);
  const clicks=[...picks.map(([,at])=>at),saveAt];
  return ms=>{
    let scroll=0, count=0;
    for (const {from,to,row} of stops) scroll+=(row-scroll)*ease(progress(ms,from,to));
    move(n.pages,0,-scroll*rowHeight);
    move(n.thumb,0,scroll*15);
    for(const [page,at] of picks) {
      n['pick'+page].style.opacity=Number(ms>=at);
      if(ms>=at) count++;
    }
    set(n.counter.firstChild,t(`선택 ${count} / 전체 ${pageCount}쪽`,`${count} of ${pageCount} selected`));
    set(n.save.lastChild,count ? t(`선택한 ${count}쪽만 저장`,`Save ${count} selected page${count===1?'':'s'}`)
      : t('선택한 쪽만 저장','Save selected pages'));
    n.save.style.opacity=count ? 1 : .42;
    point(ms,keys,clicks,saveAt+60);
    n.splitGrid.style.opacity=1-progress(ms,9950,10150);
    n.splitResult.style.opacity=progress(ms,10150,10380);
    for(let i=0;i<picks.length;i++) {
      const p=ease(progress(ms,10150+i*65,10500+i*65));
      n['savedPage'+i].style.opacity=p;
      move(n['savedPage'+i],pageX(i)+4,153+14*(1-p),1.1);
    }
  };
}

export const tours = {
  'pdf-split': {
    title:t('60쪽 중 5쪽만 뽑기','Pick 5 of 60 pages'),
    intro:t('‘페이지 추출’로 필요한 쪽만 골라 PDF 한 개로 저장해 보세요.','Use Extract pages to save just the pages you need in one PDF.'),
    steps:[
      t('아래로 스크롤해 원하는 쪽을 찾으세요.','Scroll down to find the pages you need.'),
      t('12, 15, 28, 43, 57쪽을 차례로 선택하세요.','Select pages 12, 15, 28, 43 and 57.'),
      t('‘선택한 5쪽만 저장’을 누르세요.','Click Save 5 selected pages.'),
    ],
    link:t('페이지 추출하기','Extract pages'), tool:'extract-pages',
    film:split, animate:animateSplit, cuts:[1870,8980], frames:[1760,8930,12000],
  },
  'pdf-edit': {
    title:t('PDF 원문 수정','Edit PDF text'),
    intro:t('안내문에서 출발 시간을 바꿔 볼게요.','Change the departure time on a field trip notice.'),
    steps:[
      t('파란 테두리의 14:00을 선택하세요.','Select 14:00 inside the blue outline.'),
      t('15:00을 입력하고 ‘적용’을 누르세요.','Type 15:00 and click Apply.'),
      t('시간을 확인하고 ‘수정본 저장’을 누르세요.','Check the new time and click Save copy.'),
    ],
    link:t('PDF 원문 수정하기','Edit a PDF'), tool:'pdf-text-edit',
    film:edit, animate:animateEdit, cuts:[2310,6260], frames:[1770,5960,9000],
  },
  redact: {
    title:t('개인정보 가리기','Redact PDF'),
    intro:t('가린 쪽은 이미지로 저장돼 글자를 검색하거나 복사할 수 없습니다.','Redacted pages become images. Their text can no longer be searched or copied.'),
    steps:[
      t('연락처 전체를 드래그하세요.','Drag across the entire phone number.'),
      t('검은 상자를 확인하고 ‘가려서 저장하기’를 누르세요.','Check the black box and click Save redacted PDF.'),
      t('원본과 저장본을 비교해 빠진 곳이 없는지 살펴보세요.','Compare both copies for missed details.'),
    ],
    link:t('PDF에서 가리기','Redact a PDF'), tool:'redact',
    film:redact, animate:animateRedact, cuts:[3180,6250], frames:[1250,5270,9000],
  },
  compress: {
    title:t('여러 사진 용량 줄이기','Compress photos'),
    intro:t('사진 3장을 한 장당 500KB 이하로 줄이는 예시입니다.','Aim for 500 KB or less per photo in this example.'),
    steps:[
      t('줄일 사진을 한꺼번에 선택하세요.','Select your photos together.'),
      t('‘목표 용량으로’에서 500KB를 지정하고 ‘용량 줄이기’를 누르세요.','Choose Target size, enter 500 KB and click Compress.'),
      t('각 파일의 용량을 확인하고 ZIP으로 받으세요.','Check each size and download the ZIP.'),
    ],
    link:t('이미지 용량 줄이기','Compress images'), tool:'image-compress',
    film:compress, animate:animateCompress, cuts:[2320,6630], frames:[1850,4170,9000],
  },
};
