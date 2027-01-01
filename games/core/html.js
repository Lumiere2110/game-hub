// 名前など、人が入力した文字を HTML に入れるときに必ず通す
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = text => String(text).replace(/[&<>"']/g, ch => ENTITIES[ch]);
