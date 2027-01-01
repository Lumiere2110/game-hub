// あいうえバトルで使う文字と、言葉をゲーム用の文字にそろえる処理
export const SLOTS = 7;                 // 1人のマスの数（言葉の長さの上限）
// 五十音表（縦書きの並び：あ行から順に列）。空白は文字のないところ
export const COLUMNS = ['あいうえお', 'かきくけこ', 'さしすせそ', 'たちつてと', 'なにぬねの', 'はひふへほ', 'まみむめも', 'や ゆ よ', 'らりるれろ', 'わ を ん'];
export const KANA = [...COLUMNS.join('').replace(/ /g, '')];

const VOWEL = {};                       // かな → 母音（「ー」をそろえるときに使う）
for (const column of COLUMNS) [...column].forEach((ch, i) => { if (ch !== ' ') VOWEL[ch] = 'あいうえお'[i]; });
VOWEL['ん'] = 'ん';
VOWEL['を'] = 'お';
const LARGE = { 'ぁ': 'あ', 'ぃ': 'い', 'ぅ': 'う', 'ぇ': 'え', 'ぉ': 'お', 'っ': 'つ', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'ゎ': 'わ', 'ゕ': 'か', 'ゖ': 'け', 'ゔ': 'う' };

// カタカナ→ひらがな、濁点・半濁点をとる、小さい字は大きく、「ー」は前の字の母音に。
// 使えない言葉なら { err: 理由 }、使えるなら { word }
export function normalizeWord(raw) {
  let text = String(raw || '').trim().replace(/[\s　]+/g, '');
  text = text.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  text = text.normalize('NFD').replace(/[\u3099\u309A]/g, '').normalize('NFC');
  let word = '';
  for (const small of text) {
    const ch = LARGE[small] || small;
    if (ch === 'ー' || ch === '〜' || ch === '～') {
      const before = word.at(-1);
      if (!before || before === 'ん') return { err: '「ー」の前に母音がありません' };
      word += VOWEL[before];
    } else if (KANA.includes(ch)) word += ch;
    else return { err: 'ひらがな（カタカナ）だけで書いてください' };
  }
  if (word.length < 2) return { err: '2文字以上にしてください' };
  if (word.length > SLOTS) return { err: `${SLOTS}文字以内にしてください（そろえた後：${word.length}文字）` };
  return { word };
}
