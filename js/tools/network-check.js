import { t, h, fill, panel, row, hint, btn } from './_studio.js';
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
export default {
  help: [
    t(
      '측정을 누르면 Cloudflare에 시험 데이터만 주고받습니다.',
      'Start to exchange synthetic test data with Cloudflare.',
    ),
  ],
  mount(root, ctx) {
    let active;
    const out = h('div', { class: 'form', 'aria-live': 'polite' });
    const labels = [
      t('내려받기', 'Download'),
      t('올리기', 'Upload'),
      t('HTTP 왕복', 'HTTP latency'),
      t('지터', 'Jitter'),
    ];
    const start = btn(
      t('측정 시작', 'Start test'),
      async () => {
        active = new AbortController();
        start.disabled = true;
        const timer = setTimeout(() => active.abort(), 60000);
        try {
          fill(out, '…');
          const values = await measure(active.signal, (s) => fill(out, s));
          fill(
            out,
            values.map((v, i) => row(h('strong', null, labels[i]), v.toFixed(1) + (i < 2 ? ' Mbps' : ' ms'))),
          );
        } catch {
          fill(out, t('중단됐거나 측정 서버에 연결하지 못했습니다.', 'Stopped or test endpoint unavailable.'));
        } finally {
          clearTimeout(timer);
          start.disabled = false;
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
        row(
          start,
          btn(t('중지', 'Stop'), () => active?.abort()),
        ),
        out,
      ),
    );
  },
};
