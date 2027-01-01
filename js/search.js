// Keep spaced Korean queries working while allowing terms in any order.
export function searchWords(value) {
  return value.normalize('NFKC').toLowerCase().trim().split(/[\s-]+/u).filter(Boolean);
}

/** “PDF를 한글로” as “PDF 한글”, for searches that find nothing as they were typed */
export function withoutParticles(query) {
  return query.normalize('NFKC').trim().split(/\s+/u)
    .map(word => word.replace(/^(.{2,}?)(?:으로|에서|까지|부터|[을를로에의은는이가과와도])$/u, '$1')).join(' ');
}

export function catalogMatcher(query) {
  const words = searchWords(query);
  // NFKC turns keyboard consonants such as ㅎㅊㄱ into leading jamo.
  const isInitials = word => /^[\u1100-\u1112]{2,}$/u.test(word);
  const initials = words.filter(isInitials);
  const terms = words.filter(word => !isInitials(word));
  return index => {
    if (!terms.every(term => index.includes(term))) return false;
    if (!initials.length) return true;
    // Each of the 19 initials spans 21 vowels × 28 endings.
    const keys = index.replace(/[가-힣]/gu, ch =>
      String.fromCharCode(0x1100 + Math.floor((ch.charCodeAt(0) - 0xac00) / (21 * 28))));
    return initials.every(term => keys.includes(term));
  };
}
