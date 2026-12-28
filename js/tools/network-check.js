import { h, fill, panel, row, hint, btn } from './_studio.js';
import { english, locale, localize } from '../lang.js';

const t = (ko, en) => english ? localize(en) : ko;
const host = 'https://speed.cloudflare.com/';
export async function measure(signal, onStep, request = fetch) {
  async function time(path, body) {
    const start = performance.now();
    const r = await request(host + path, {
      method: body ? 'POST' : 'GET',
      body,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (!r.ok) throw Error('HTTP ' + r.status);
    const bytes = (await r.arrayBuffer()).byteLength;
    return { elapsed: Math.max(0.1, performance.now() - start), bytes };
  }
  const samples = [];
  await time('__down?bytes=0');
  for (let i = 0; i < 6; i++) samples.push((await time('__down?bytes=0')).elapsed);
  const avg = (xs) => xs.reduce((n, x) => n + x, 0) / xs.length;
  const jitter = avg(samples.slice(1).map((v, i) => Math.abs(v - samples[i])));
  onStep('↓ 5 MB');
  const down = await time('__down?bytes=5000000');
  if (down.bytes !== 5000000) throw Error(t('수신량이 다릅니다.', 'Unexpected download size.'));
  onStep('↑ 2 MB');
  const up = await time('__up', new Uint8Array(2000000));
  return [(down.bytes * 0.008) / down.elapsed, 16000 / up.elapsed, avg(samples), jitter];
}

function transferTime(mbps) {
  // A decimal 100 MB file contains 800 megabits.
  const seconds = 800 / mbps;
  const duration = (n, unit) => new Intl.NumberFormat(locale, { style: 'unit', unit }).format(n);
  if (seconds < 1) return '100 MB < ' + duration(1, 'second');
  const total = Math.round(seconds);
  return '100 MB ≈ ' + [total >= 60 && duration(Math.floor(total / 60), 'minute'),
    total % 60 && duration(total % 60, 'second')].filter(Boolean).join(' ');
}

function report(values) {
  // Compare at the same precision shown on screen, including exact thresholds.
  const [down, up, latency, jitter] = values.map(v => Number(v.toFixed(1)));
  const slowDown = down < 4, slowUp = up < 2.5;
  const delayed = latency > 150, uneven = jitter > 30;
  const caution = slowDown || slowUp || delayed || uneven;
  const [title, advice] = slowDown && slowUp ? [
    t('받기와 보내기가 모두 느린 편이에요', 'Both downloads and uploads look slow'),
    t('영상 화질을 낮추고 큰 파일 전송은 잠시 미뤄 보세요.', 'Lower video quality and pause large file transfers.'),
  ] : slowUp ? [
    t('파일을 보내는 속도가 느린 편이에요', 'Uploads look slow'),
    t('화상 회의 중 내 영상이 끊기면 클라우드 백업을 잠시 멈춰 보세요.', 'If others see your video freeze, pause cloud backups.'),
  ] : slowDown ? [
    t('파일을 받는 속도가 느린 편이에요', 'Downloads look slow'),
    t('영상이 자주 멈추면 화질을 낮추거나 다른 다운로드를 멈춰 보세요.', 'If video buffers, lower the quality or pause other downloads.'),
  ] : uneven || delayed ? [
    uneven ? t('응답 시간이 들쭉날쭉해요', 'Response times vary') : t('응답이 늦는 편이에요', 'Responses look slow'),
    t('대화가 늦게 들릴 수 있어요. 공유기 가까이에서 다시 측정해 보세요.', 'Calls may lag. Try testing closer to your router.'),
  ] : down >= 15 ? [
    t('인터넷이 빠른 편이에요', 'Your connection looks fast'),
    t('4K 영상 시청과 화상 회의에 각각 충분한 속도예요.', 'You have enough speed for a 4K stream or a video meeting.'),
  ] : [
    t('일상적인 사용에 무난해요', 'Good for everyday use'),
    t('화상 회의에 충분한 속도예요. 4K 영상은 중간에 멈출 수 있어요.', 'Video meetings have enough bandwidth. A 4K stream may buffer.'),
  ];
  const video = down >= 15 ? '4K' : down >= 5 ? 'Full HD' : down >= 3 ? 'HD' : '';
  const meeting = slowDown || slowUp ? t('권장 속도 미만', 'Below recommended speed')
    : delayed || uneven ? t('속도는 충분하지만 지연 가능', 'Enough bandwidth, possible lag')
    : t('권장 속도 충족', 'Meets recommended speed');
  const metric = (label, value, unit, caption, warn) => h('div', { class: warn ? 'net-warn' : '' },
    h('dt', null, label),
    h('dd', null, h('strong', null, value.toFixed(1)), ' ', unit),
    h('dd', { class: 'net-caption' }, caption));
  const source = (title, href) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, title);
  return h('section', { class: 'net-results' },
    h('div', { class: 'net-summary' + (caution ? ' net-caution' : '') },
      h('h2', null, title), h('p', null, advice)),
    h('dl', { class: 'net-metrics' },
      metric(t('내려받기', 'Download'), down, 'Mbps', transferTime(values[0]), slowDown),
      metric(t('올리기', 'Upload'), up, 'Mbps', transferTime(values[1]), slowUp),
      metric(t('HTTP 왕복', 'HTTP latency'), latency, 'ms',
        t('낮을수록 응답이 빨라요', 'Lower means faster responses'), delayed),
      metric(t('지터', 'Jitter'), jitter, 'ms',
        t('낮을수록 응답이 일정해요', 'Lower means steadier responses'), uneven)),
    h('dl', { class: 'net-uses' },
      h('div', null, h('dt', null, t('영상 시청', 'Streaming')),
        h('dd', null, video ? t('@1 권장 속도 충족', 'Meets @1 speed').replace('@1', video)
          : t('HD 권장 속도 미만', 'Below HD speed'))),
      h('div', null, h('dt', null, t('화상 회의', 'Video meetings')), h('dd', null, meeting))),
    hint(t('기기 한 대 기준의 예상치예요. 실제 속도는 접속한 서비스와 동시 사용량에 따라 달라져요.',
      'Estimates for one device. Actual speeds vary by service and concurrent use.')),
    h('details', null,
      h('summary', null, t('측정값 해석 기준', 'How to read these results')),
      h('p', null, source('Netflix', 'https://help.netflix.com/' + (english ? 'en' : 'ko') + '/node/306'),
        ' · ', t('내려받기 기준 HD 3, Full HD 5, 4K 15 Mbps 이상', 'Minimum download speeds of 3 Mbps for HD, 5 for Full HD and 15 for 4K.')),
      h('p', null, source('Microsoft Teams', 'https://learn.microsoft.com/' + (english ? 'en-us' : 'ko-kr') + '/microsoftteams/prepare-network'),
        ' · ', t('화상 회의 권장 속도는 내려받기 4 Mbps, 올리기 2.5 Mbps 이상입니다.',
          'Recommended meeting speeds are at least 4 Mbps down and 2.5 Mbps up.')),
      h('p', null, t('짧은 HTTP 요청 6회의 평균 왕복 시간과 연속한 응답 시간의 차이로 지터를 추정합니다. Fileply는 왕복 150 ms 또는 지터 30 ms를 넘으면 지연 가능성을 안내합니다. 패킷 손실은 측정하지 않습니다.',
        'Six short HTTP requests estimate average latency and jitter between consecutive responses. Fileply flags possible lag above 150 ms latency or 30 ms jitter. Packet loss is not measured.'))));
}

export default {
  help: [
    t(
      '측정을 누르면 Cloudflare에 시험 데이터만 주고받습니다.',
      'Start to exchange synthetic test data with Cloudflare.',
    ),
  ],
  mount(root, ctx) {
    let active;
    const out = h('div', { class: 'net-output', 'aria-live': 'polite' });
    const stop = btn(t('중지', 'Stop'), () => active?.abort());
    stop.disabled = true;
    const start = btn(
      t('측정 시작', 'Start test'),
      async () => {
        active = new AbortController();
        start.disabled = true;
        stop.disabled = false;
        const timer = setTimeout(() => active.abort(), 60000);
        try {
          fill(out, t('응답 시간 측정 중…', 'Measuring response time…'));
          const values = await measure(active.signal, (s) => fill(out, s));
          active.signal.throwIfAborted();
          fill(out, report(values));
        } catch {
          fill(out, t('중단됐거나 측정 서버에 연결하지 못했습니다.', 'Stopped or test endpoint unavailable.'));
        } finally {
          clearTimeout(timer);
          active = null;
          start.disabled = false;
          stop.disabled = true;
        }
      },
      true,
    );
    ctx.onCleanup(() => active?.abort());
    fill(
      root,
      panel(
        h('strong', null, 'Cloudflare · 5 MB ↓  2 MB ↑'),
        hint(
          t(
            '시작하면 speed.cloudflare.com에 접속해 IP 주소가 노출되며 약 7MB의 데이터를 씁니다. 개인 파일은 사용하지 않습니다. 짧은 HTTP 요청 기준의 추정값입니다.',
            'Starting contacts speed.cloudflare.com, revealing your IP and using about 7 MB. Estimates use short HTTP requests and no personal files.',
          ),
        ),
        row(start, stop),
        out,
      ),
    );
  },
};
