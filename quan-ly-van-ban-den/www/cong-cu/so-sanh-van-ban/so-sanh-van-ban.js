const o = [$('#a'), $('#b')];
let hen = 0;

function so() {
  if (!o.every(x => x.value.trim())) return boKetQua();
  try { soSanh(...o.map(x => x.value.split('\n'))); } catch (e) { boKetQua(); baoLoi(e.message); }
}
o.forEach(x => x.oninput = () => { clearTimeout(hen); hen = setTimeout(so, 400); });
async function docTep(f) {
  if (/\.txt$/i.test(f.name)) return giaiMa(await f.arrayBuffer());
  try {
    const d = new DOMParser().parseFromString(await (await JSZip.loadAsync(f)).file('word/document.xml').async('string'), 'application/xml'), the = (e, t) => [...e.getElementsByTagNameNS('*', t)];
    // chữ đã xóa ở chế độ theo dõi sửa đổi nằm trong thẻ delText nên không lấy
    return the(d, 'p').map(p => the(p, '*').map(e => e.localName === 't' ? e.textContent : e.localName === 'tab' && e.parentNode.localName === 'r' ? '\t' : e.localName === 'br' ? '\n' : '').join('')).join('\n');
  } catch (e) { console.warn(e); throw new Error(f.name + ': tệp hỏng hoặc không phải Word .docx'); }
}
vungTha(/\.(docx|txt)$/i, async (tep, i) => {
  if (i < 0) i = o[0].value.trim() && !o[1].value.trim() ? 1 : 0;
  for (const [j, f] of tep.entries()) try { o[(i + j) % 2].value = await docTep(f); } catch (e) { baoLoi(e.message); }
  so();
});
