// Output profiles for Korean online applications. Limits in decimal KB.
// null leaves the size target to the user. DPI only labels the encoded pixels.
export const profiles = [
  { id: 'passport', ko: '여권 온라인 재발급', en: 'Korean passport renewal',
    sheet: '3.5x4.5', width: 413, height: 531, kb: 500, dpi: 300,
    url: 'https://www.passport.go.kr/home/kor/contents.do?menuPos=12' },
  { id: 'license', ko: '운전면허 온라인 신청', en: 'Korean driving licence',
    sheet: '3.5x4.5', width: 413, height: 531, kb: 500, dpi: 300,
    url: 'https://www.safedriving.or.kr/commonManage/selectCommonPhotoNotePop.do' },
  { id: 'qnet', ko: '큐넷 원서접수', en: 'Q-Net application',
    sheet: '3x4', width: 300, height: 400, kb: 200, dpi: 300,
    url: 'https://www.q-net.or.kr/cst002.do?artlSeq=5070803&gId=42&gSite=L&id=cst00202' },
  { id: 'kuksiwon', ko: '국시원 보건의료인 시험', en: 'KHPLEI health licensing exam',
    sheet: '3.5x4.5', width: 276, height: 354, kb: null, dpi: 200,
    url: 'https://www.kuksiwon.or.kr/cnt/c_3011/view.do?seq=14' },
  { id: 'history', ko: '한국사능력검정시험', en: 'Korean History exam',
    sheet: '3x4', width: 120, height: 160, kb: null, dpi: null,
    url: 'https://www.historyexam.go.kr/pst/view.do?bbs=faq&pst_sno=1000015355' },
  { id: 'korcham', ko: '대한상공회의소 자격평가', en: 'KCCI qualifications',
    sheet: '4x5', width: 400, height: 500, kb: null, dpi: null,
    url: 'https://license.korcham.net/customer/guideDetail.do?cd=10&no=194&pg=1' },
];

// Layout suggestions based on the crop ratio. The user can change the print size.
// Keep the association in this tab only, including when the result is renamed.
export const sheetHints = new WeakMap();

export function selectedProfile(opts) {
  return opts.mode === 'photo' && profiles.find(p => p.id === opts.destination);
}

// Work only on freshly encoded canvas JPEGs, never on the original file.
export async function density(blob, dpi) {
  if (!dpi) return blob;
  const bytes = new Uint8Array(await blob.slice(0, 20).arrayBuffer());
  if (bytes[0] !== 255 || bytes[1] !== 216 || !Number.isInteger(dpi) || dpi < 1 || dpi > 65535)
    throw new TypeError('Invalid JPEG or density');
  const marker = [74,70,73,70,0]; // JFIF
  const value = [1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255];
  if (bytes.length >= 20 && bytes[2] === 255 && bytes[3] === 224 &&
      (bytes[4] * 256 + bytes[5]) >= 16 && marker.every((byte,i) => bytes[6+i] === byte)) {
    bytes.set(value, 13);
    return new Blob([bytes, blob.slice(bytes.length)], { type: 'image/jpeg' });
  }
  const header = Uint8Array.of(255,216,255,224,0,16,...marker,1,2,...value,0,0);
  return new Blob([header, blob.slice(2)], { type: 'image/jpeg' });
}
