// Parses the text items of an Israeli credit-card statement PDF (pdf.js) into rows.
function parseStatement(pages) {
  // pages: array of arrays of {s, x, y}
  const rows = [], usd = [];
  let card = '', account = '', bill = '', printed = null;
  const DATE = /^\d\d\/\d\d\/\d{4}$/, AMT = /^-?[\d,]+\.\d\d$/, INST = /^\d+ ?\/ ?\d+$/;
  pages.forEach((items) => {
    items = items.filter((i) => i.s && i.s.trim()).map((i) => ({s: i.s.trim(), x: i.x, y: i.y}));
    const sameY = (y) => items.filter((i) => Math.abs(i.y - y) < 2.5);
    // header
    for (const i of items) {
      const m = /04-311-(\d{6})/.exec(i.s); if (m && !account) account = m[1];
      if (/מס' כרטיס/.test(i.s) && !card) { const c = sameY(i.y).find((k) => /^\d{4}$/.test(k.s)); if (c) card = c.s; }
      if (/תאריך (החיוב הבא|חיוב אחרון)/.test(i.s) && !bill) { const d = sameY(i.y).find((k) => DATE.test(k.s)); if (d) bill = d.s; }
    }
    const headY = new Set(items.filter((i) => /מועד הפקת הדוח|תאריך (החיוב הבא|חיוב אחרון)/.test(i.s)).map((i) => Math.round(i.y)));
    const usdItem = items.find((i) => /רכישה בדולר/.test(i.s)); const usdY = usdItem ? usdItem.y : null;
    for (const i of items) if (/^סה"כ/.test(i.s) && !/לפני הנחה|USD/.test(i.s) && printed === null && (usdY === null || i.y > usdY)) {
      const a = sameY(i.y).find((k) => AMT.test(k.s)); 
      if (a) printed = parseFloat(a.s.replace(/,/g, ''));
      else { const m = /([\d,]+\.\d\d)/.exec(i.s); if (m) printed = parseFloat(m[1].replace(/,/g, '')); }
    }
    const dateItems = items.filter((i) => DATE.test(i.s) && ![...headY].some((h) => Math.abs(h - i.y) < 2.5));
    const rowYs = dateItems.map((d) => d.y);
    for (const d of dateItems) {
      const line = sameY(d.y);
      const am = line.find((k) => AMT.test(k.s)); if (!am) continue;
      const amount = parseFloat(am.s.replace(/,/g, ''));
      const inst = (line.find((k) => INST.test(k.s)) || {}).s || '';
      let parts = line.filter((k) => k !== d && k !== am && !/^(null|כן|לא)$/.test(k.s) && !INST.test(k.s) && !/^\d{3,}$/.test(k.s)).sort((a, b) => a.x - b.x);
      let merchant = parts.map((k) => k.s).join(' ');
      // continuation lines (second line of a merchant name, or foreign rows) that belong to no dated row
      const near = items.filter((k) => Math.abs(k.y - d.y) >= 2.5 && Math.abs(k.y - d.y) <= 13 && !rowYs.some((r) => Math.abs(r - k.y) < 2.5) && !DATE.test(k.s) && !AMT.test(k.s) && !/^(null|כן|לא)$/.test(k.s) && !/^\d{3,}$/.test(k.s) && !/^(עמוד|רכישה|שם |תאריך |מספר |סכום|הצגת)/.test(k.s));
      if (!merchant || /^[A-Z ]{3,}$/.test(merchant)) merchant = (merchant + ' ' + near.sort((a, b) => b.y - a.y || a.x - b.x).map((k) => k.s).join(' ')).trim();
      merchant = merchant.replace(/\s+/g, ' ').replace(/\s*-\s*$/, '').trim();
      if (amount === 0) continue;
      if (usdY !== null && d.y < usdY) {
        const um = parts.concat(near).map((k) => k.s).filter((t) => !/דולר|^[\d.,]+$/.test(t)).join(' ').replace(/\s+/g, ' ').trim();
        usd.push({date: d.s, amount, merchant: um || merchant}); continue;
      }
      rows.push({date: d.s, amount, merchant, inst, y: d.y});
    }
  });
  return {card, account, bill, printed, rows, usd};
}
if (typeof module !== 'undefined') module.exports = {parseStatement};
