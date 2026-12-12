// plan number or a link from harmonogramy.ideis.pl -> numeric id (same rules as the backend)
const MAX_ID = 2 ** 31 - 1;

export function parsePlanId(text) {
  const value = (text || "").trim();
  let id = null;
  if (/^\d{1,10}$/.test(value)) id = Number(value);
  else {
    const match = /^(?:https?:\/\/)?harmonogramy\.ideis\.pl\/\S*?(\d+)\/?(?:[?#]\S*)?$/i.exec(value);
    if (match && match[1].length <= 10) id = Number(match[1]);
  }
  return id !== null && id >= 1 && id <= MAX_ID ? id : null;
}
