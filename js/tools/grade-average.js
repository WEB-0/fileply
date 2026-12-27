import { t, h, fill, row, panel, layout, hint, btn, field } from './_studio.js';
import { download } from '../core/files.js';
export const rules = {
  2021: { O: 10, 'A+': 9, A: 8, 'B+': 7, B: 6, C: 5 },
  2023: { S: 10, O: 10, 'A+': 9, A: 8, 'B+': 7, B: 6, C: 5 },
  2025: { S: 10, 'A+': 9, A: 8, 'B+': 7, B: 6.5, 'C+': 6, C: 5 },
};
const links = {
  2021: 'https://cac.annauniv.edu/aidetails/reg/Approved%20R2021/Undergraduate%20Programme%20-%20Academic%20Regulations%202021.pdf',
  2023: 'https://www.annauniv.edu/pdf/B.E%20-%20B.Tech%20Academic%20Regulations%202023%20%28Revision%201%2C%202024%29.pdf',
  2025: 'https://cac.annauniv.edu/aidetails/reg/R2025/ACADEMIC%20REGULATIONS%202025%29.pdf',
};
export function calculate(rows, year) {
  const credits = new Map(),
    terms = new Map();
  rows.forEach(({ term, course, weight, grade }, i) => {
    const code = course.trim().toUpperCase(),
      key = code ? 'c' + code : 'r' + i;
    if (['U', 'SA', 'WC', 'W', 'RA'].includes(grade)) return;
    const score = rules[year][grade] ?? Number(grade);
    if (
      !Number.isFinite(score) ||
      score < 0 ||
      score > 10 ||
      !(weight > 0) ||
      !Number.isFinite(weight) ||
      !grade.trim()
    )
      throw Error(t('학점과 등급을 확인하세요.', 'Check credits and grade.'));
    credits.set(key, { term, weight, score });
  });
  let points = 0,
    total = 0;
  for (const { term, weight, score } of credits.values()) {
    const x = terms.get(term) || { weight: 0, points: 0 };
    x.weight += weight;
    x.points += weight * score;
    terms.set(term, x);
    total += weight;
    points += weight * score;
  }
  return { terms, total, avg: total ? points / total : 0 };
}
export default {
  help: [
    t(
      '과목별 학점과 등급을 넣거나 학기 평점과 총학점을 한 줄로 입력합니다.',
      'Enter subject credits and grades or one GPA and total credits per semester.',
    ),
  ],
  mount(root) {
    const year = h(
      'select',
      { class: 'inp' },
      Object.keys(rules).map((y) => h('option', { value: y }, 'Anna University · R' + y)),
    );
    const list = h('div', { class: 'form' }),
      result = h('div', { class: 'form', 'aria-live': 'polite' }),
      ref = h('a', { target: '_blank', rel: 'noreferrer' }, t('적용 규정 원문', 'Read the regulation'));
    const rows = [];
    function update() {
      ref.href = links[year.value];
      try {
        const data = rows.map((r) => ({
          term: r.term.value,
          course: r.course.value,
          weight: Number(r.weight.value),
          grade: r.grade.value.trim().toUpperCase(),
        }));
        const { terms, total, avg } = calculate(data, year.value);
        const summary = [
          'CGPA ' + avg.toFixed(2),
          (avg * 10).toFixed(2) + '%',
          String(total) + t(' 학점', ' credits'),
        ];
        const lines = [...terms]
          .sort(([a], [b]) => +a - +b)
          .map(
            ([n, x]) =>
              'S' + n + ' · GPA ' + (x.points / x.weight).toFixed(2) + ' · ' + x.weight + t(' 학점', ' credits'),
          );
        fill(
          result,
          h('strong', { style: { fontSize: '28px' } }, summary[0]),
          summary.slice(1).join(' · '),
          lines.map((line) => h('p', null, line)),
          btn(t('보고서 받기', 'Save report'), () =>
            download(new Blob([[...summary, ...lines].join('\n')]), 'gpa.txt'),
          ),
        );
      } catch (e) {
        fill(result, hint(e.message));
      }
    }
    const choices = h('datalist', { id: 'grade-choices' }),
      legend = hint('');
    function changed() {
      fill(choices, ...Object.keys(rules[year.value]).map((g) => h('option', { value: g })));
      legend.textContent = Object.entries(rules[year.value])
        .map(([g, n]) => g + ' ' + n)
        .join(' · ');
      update();
    }
    function add() {
      const term = h(
        'select',
        { class: 'inp', 'aria-label': t('학기', 'Semester') },
        Array.from({ length: 10 }, (_, i) => h('option', { value: i + 1 }, 'S' + (i + 1))),
      );
      term.value = rows.at(-1)?.term.value || '1';
      const course = h('input', { class: 'inp', 'aria-label':t('과목 코드', 'Course code'), placeholder: t('과목 코드', 'Course code') }),
        weight = h('input', {
          class: 'inp',
          type: 'number',
          step: 0.5,
          min: 0.5,
          value: 3,
          'aria-label': t('학점', 'Credits'),
        }),
        grade = h('input', { class: 'inp', list: 'grade-choices', 'aria-label':t('등급·평점','Grade/GPA'), placeholder: t('등급·평점', 'Grade/GPA') });
      const item = { term, course, weight, grade };
      rows.push(item);
      const line = h(
        'div',
        { style: { display: 'grid', gap: '6px', gridTemplateColumns: 'repeat(auto-fit,minmax(88px,1fr))' } },
        term,
        course,
        weight,
        grade,
        btn(t('빼기', 'Remove'), () => {
          line.remove();
          rows.splice(rows.indexOf(item), 1);
          update();
        }),
      );
      list.append(line);
      update();
    }
    year.onchange = changed;
    list.oninput = update;
    fill(
      root,
      layout(
        panel(
          field(t('성적 기준', 'Grade system'), year),
          legend,
          hint(t('학기 · 과목 코드 · 학점 · 등급 또는 평점', 'Semester · course code · credits · grade or GPA')),
          choices,
          list,
          row(btn(t('행 추가', 'Add row'), add, true), ref),
        ),
        panel(
          result,
          hint(
            t(
              'U·SA·WC·W·RA는 제외합니다. 같은 코드의 마지막 통과 성적만 반영합니다. 동일 학기의 평점과 과목을 중복 입력하지 마세요. 공식 성적표와 대조하세요.',
              'U, SA, WC, W and RA are excluded. Repeated codes use the last passing grade. Avoid double counting semester totals and courses. Check against your transcript.',
            ),
          ),
        ),
      ),
    );
    changed();
    add();
  },
};
