import { t, h, fill, row, layout, panel, btn, hint, field, check } from './_studio.js';
import { frameHtml } from './_cv-print.js';
import { lib } from '../core/libs.js';
import { download } from '../core/files.js';
const styles = ['Journal', 'Column', 'Gallery', 'Gazette', 'Notebook'];
const palettes = [
  ['Graphite', '#24252a', '#f7f7f5', '#525061'],
  ['Botanical', '#233934', '#f1f4ed', '#366957'],
  ['Clay', '#432e2b', '#fff9f0', '#9d4127'],
  ['Midnight', '#f3efea', '#181a1e', '#ecc887'],
];
const fonts = ['system-ui, sans-serif', 'Georgia, serif', 'ui-monospace, monospace'];
export function generate({ style, ink, paper, accent, font }) {
  if (
    ![ink, paper, accent].every((c) => /^#[a-f0-9]{6}$/i.test(c)) ||
    !fonts.includes(font) ||
    !styles.includes(style)
  )
    throw Error('Theme');
  const css =
    '*{box-sizing:border-box}body{margin:auto;padding:5vw;max-width:' +
    (style === 'Journal' ? 820 : 1180) +
    'px;color:' +
    ink +
    ';background:' +
    paper +
    ';font:17px/1.7 ' +
    font +
    '}a{color:' +
    accent +
    '}img{max-width:100%;height:auto}h1,h2,h3{line-height:1.16;letter-spacing:-.025em}header{padding-bottom:24px;margin-bottom:32px;border-bottom:2px solid}header a{text-decoration:none}header h1{font-size:clamp(32px,6vw,78px);margin:16px 0}header small{letter-spacing:.18em;text-transform:uppercase}.post{margin:0 0 32px;overflow-wrap:anywhere}.post-title{font-size:30px}footer{margin-top:42px;border-top:1px solid;padding:20px 0}' +
    {
      Journal: '.post{padding-bottom:14px;border-bottom:1px solid}header{text-align:center}',
      Column:
        '@media(min-width:800px){.frame{display:grid;grid-template-columns:2fr 1fr;gap:48px}aside{border-left:1px solid;padding-left:20px}}',
      Gallery:
        '.blog-posts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:22px}.post{border:1px solid;padding:24px;border-radius:18px}',
      Gazette:
        'header{border-bottom:6px double;text-align:center}header h1{text-transform:uppercase}.post-title{font-size:clamp(30px,5vw,48px)}.post{border-top:1px solid;padding:12px 0}',
      Notebook:
        '.post{border-left:4px solid ' +
        accent +
        ';padding:0 0 12px 24px}.post-title{font-weight:500}header{border:0}',
    }[style];
  const header = '<header><small>' + style + '</small><h1>';
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:b="http://www.google.com/2005/gml/b" xmlns:data="http://www.google.com/2005/gml/data" xmlns:expr="http://www.google.com/2005/gml/expr" b:version="2" b:responsive="true"><head><meta content="width=device-width, initial-scale=1" name="viewport"/><b:include data="blog" name="all-head-content"/><title><data:blog.pageTitle/></title><b:skin><![CDATA[' +
    css +
    ']]></b:skin></head><body>' +
    header +
    '<a expr:href="data:blog.homepageUrl"><data:blog.title/></a></h1><data:blog.description/></header><div class="frame"><main><b:section id="main" class="main" maxwidgets="1" showaddelement="no"><b:widget id="Blog1" type="Blog" locked="yes"/></b:section></main><aside><b:section id="sidebar" class="sidebar" showaddelement="yes"/></aside></div><footer><b:section id="footer" class="footer"><b:widget id="Attribution1" type="Attribution"/></b:section></footer></body></html>';
  const posts = [
    t('교실에 남은 질문', 'Questions from the classroom'),
    t('관찰 일지', 'Field notes'),
    t('이번 주 읽을거리', 'On the reading list'),
  ];
  const preview = frameHtml({
    title: style,
    css,
    body:
      header +
      t('수업의 기록', 'Course notes') +
      '</h1></header><div class="frame"><main class="blog-posts">' +
      posts
        .map(
          (s, i) =>
            '<article class="post"><small>0' +
            (i + 1) +
            '</small><h2 class="post-title">' +
            s +
            '</h2><p>' +
            t(
              '하루 동안 궁금했던 것들을 노트에 모았습니다.',
              'A short collection of questions that came up during the day.',
            ) +
            '</p><a href="#">' +
            t('계속 읽기', 'Read more') +
            '</a></article>',
        )
        .join('') +
      '</main><aside>' +
      t('글 목록', 'Archive') +
      '</aside></div>',
  });
  return { xml, preview };
}
export default {
  help: [
    t('레이아웃과 색상 조합을 고르고 글꼴을 조정하세요.', 'Select a layout and palette, then tune the font.'),
  ],
  mount(root) {
    const select = (items) =>
      h(
        'select',
        { class: 'inp' },
        items.map((s) => h('option', { value: s }, s)),
      );
    const style = select(styles),
      palette = select(palettes.map((p) => p[0])),
      font = select(fonts);
    const colors = Array.from({ length: 3 }, () => h('input', { type: 'color', style: { width: '100%' } }));
    const mobile = check('모바일 미리 보기', 'Phone preview');
    const frame = h('iframe', {
      sandbox: '',
      title: 'Blogger',
      style: { width: '100%', height: '610px', border: 0, borderRadius: '10px', margin: 'auto', display: 'block' },
    });
    const refresh = () => {
      const [ink, paper, accent] = colors.map((c) => c.value);
      const data = generate({ style: style.value, ink, paper, accent, font: font.value });
      frame.srcdoc = data.preview;
      frame.style.maxWidth = mobile.input.checked ? '360px' : '100%';
      return data;
    };
    palette.onchange = () => {
      colors.forEach((c, i) => (c.value = palettes[palette.selectedIndex][i + 1]));
      refresh();
    };
    for (const e of [font, style, mobile.input, ...colors]) e.oninput = refresh;
    const save = btn(
      t('테마 ZIP 받기', 'Download theme ZIP'),
      async () => {
        const { xml, preview } = refresh(),
          Z = await lib.jszip(),
          z = new Z();
        z.file('theme.xml', xml);
        z.file('preview.html', preview);
        z.file(
          'README.txt',
          t(
            '기존 Blogger 테마를 백업한 뒤 테스트 블로그의 테마 메뉴에서 복원을 선택하고 theme.xml을 업로드하세요. 실제 위젯 배치를 확인하세요.',
            'Back up the current Blogger theme. Use Theme → Restore on a test blog to upload theme.xml. Verify your widgets.',
          ),
        );
        download(await z.generateAsync({ type: 'blob' }), 'blog-' + style.value + '.zip');
      },
      true,
    );
    fill(
      root,
      layout(
        panel(frame),
        panel(
          field(t('레이아웃', 'Layout'), style),
          field(t('색 조합', 'Palette'), palette),
          field(t('글꼴', 'Typeface'), font),
          ...colors.map((c, i) => field([t('글자', 'Text'), t('배경', 'Paper'), t('강조', 'Accent')][i], c)),
          mobile.label,
          save,
          hint(
            t(
              '샘플 화면입니다. Blogger의 실제 위젯과 다를 수 있습니다. 적용 전 테마를 백업하세요.',
              'Sample preview. Live widgets may differ. Back up your theme before importing.',
            ),
          ),
        ),
      ),
    );
    palette.onchange();
  },
};
