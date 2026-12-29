// Mixed example: the printed worksheet is one image. Only the final field starts
// as a PDF widget, so OCR editing and blank-field detection can be tried together.
import { newPdf, savePdf, embedCanvas } from '../core/pdf.js';
import { english } from '../lang.js';
import { t } from './_ed-frame.js';

export async function scanSample() {
  const pdf = await newPdf();
  const width = 545, height = 638;
  const page = pdf.addPage([width,height]);
  const sheet = document.createElement('canvas');
  sheet.width = width*4;
  sheet.height = height*4;
  const g = sheet.getContext('2d');
  g.scale(4,4);
  g.fillStyle = '#fffcf6';
  g.fillRect(0,0,width,height);
  const line = (text,x,y,size=13,bold=false,color='#222d37')=>{
    g.fillStyle = color;
    g.font = (bold?'bold ':'')+size+'px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
    g.fillText(text,x,y,width-42-x);
  };
  line(t('과학 탐구 활동 참가 신청서','Science workshop sign-up'),42,85,27,true,'#102f45');
  line(t('방과 후 과학 실험실에서 진행하는 탐구 활동입니다.',
    'Join our after-school workshop in the science lab.'),42,128,14);
  line(t('참가를 희망하는 학생은 아래 내용을 작성해 주세요.',
    'Complete the form below to take part.'),42,152,14);
  line(t('신청 기간','Deadline'),42,209,15,true);
  line(t('2026년 12월 31일까지','December 31, 2026'),162,209,15);
  line(t('활동 장소','Location'),42,242,15,true);
  line(t('본관 2층 과학 실험실','Science lab, second floor'),162,242,15);
  g.fillStyle = '#668797';
  g.fillRect(42,273,461,.75);
  line(t('참가자 정보','Student information'),42,318,18,true,'#102f45');
  g.strokeStyle = '#455c69';
  line(t('학생 이름','Name'),42,368);
  g.strokeRect(144,347,207,28);
  line(t('학년 및 반','Class'),42,419);
  g.strokeRect(144,398,207,28);
  line(t('학부모 동의','Consent'),42,470);
  g.strokeRect(144,457,14,14);
  line(t('보호자 확인','Parent name'),42,525);
  line(t('신청서를 작성한 뒤 담당 선생님께 제출하세요.',
    'Return your completed form to your teacher.'),42,597,12,false,'#34495a');
  const img = await embedCanvas(pdf,sheet,{format:'jpeg',quality:.94});
  sheet.width = sheet.height = 0;
  page.drawImage(img,{x:0,y:0,width,height});
  const existing = pdf.getForm().createTextField(english?'Parent':'보호자');
  existing.addToPage(page,{x:144,y:106,width:207,height:28,borderWidth:1});
  existing.setFontSize(13);
  const filename = t('과학 탐구 활동 신청서.pdf','Science workshop.pdf');
  return new File([await savePdf(pdf)],filename,{type:'application/pdf'});
}
